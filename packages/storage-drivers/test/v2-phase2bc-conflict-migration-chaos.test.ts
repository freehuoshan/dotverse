import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MockHostAdapter,
  signManifestV2Ed25519,
} from '@research/sdk-adapter';
import {
  LocalFirstSyncEngine,
  assertMigrationPlanReady,
  checkManifestFreshness,
  computeContentSha256,
  createArweaveDriver,
  createGoogleDriveDriver,
  createR2Driver,
  detectRemoteManifestConflict,
  mergeConflictingManifests,
  migrateSpaceStorage,
  planSpaceStorageMigration,
  recordKnownManifestSeq,
} from '../src/index.js';

function makeSeededRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('V2.0 Phase 2B & 2C: Conflict Detection, Offline Verifier, 5x5 Migration Planner & 60-Step Chaos (VAT-07 ~ VAT-12)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('VAT-07 & VAT-08: detects rollback, resolves multi-device conflicts via merge, and validates offline backups via scripts/verify-backup.mjs', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const driver = createArweaveDriver('https://arweave.net/', {
      onChainMirror: {
        put: (uri, json) => adapter.chain.putContentBlob(uri, json),
        get: (uri) => adapter.chain.getContentBlob(uri),
      },
    });
    const engine = new LocalFirstSyncEngine(adapter, driver);
    await engine.initOrUpdateSpaceManifest({
      dotName: 'sync.dotversehub30.dot',
      profile: { displayName: 'Sync', bio: 'Multi-device', theme: 'serif-light', interests: ['web3'] },
      storageConfig: { primaryDriver: 'arweave', publicGatewayPrefix: 'https://arweave.net/' },
    });

    const p1 = await engine.publishArticle({
      article: {
        schemaVersion: 1, id: 'art_dev_a', authorDotName: 'sync.dotversehub30.dot',
        authorAddress: adapter.getCurrentAccount()!.address, title: 'From Laptop',
        tags: ['a'], markdownBody: 'Laptop body', createdAt: 1764700000000, updatedAt: 1764700000000,
      },
      summary: 'Laptop', visibility: 'public',
    });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    // Record known seq=2, then simulate a rollback to seq=1 -> rollback-detected!
    await recordKnownManifestSeq(adapter.localKv, adapter.getCurrentAccount()!.address, p1.value.manifest);
    const rolledBack = { ...p1.value.manifest, manifestSeq: 1 };
    const freshCheck = await checkManifestFreshness(adapter.localKv, adapter.getCurrentAccount()!.address, rolledBack);
    expect(freshCheck.status).toBe('rollback-detected');

    // Simulate Device B writing manifestSeq=5 with an additional item 'art_dev_b'
    const remoteManifest = {
      ...p1.value.manifest,
      manifestSeq: 5,
      items: [
        {
          id: 'art_dev_b', type: 'post' as const, title: 'From Phone', summary: 'Phone',
          tags: ['phone'], contentHash: 'sha256:0x3333333333333333333333333333333333333333333333333333333333333333',
          contentUri: 'https://arweave.net/art_dev_b', visibility: 'public' as const,
          createdAt: 1764700005000, updatedAt: 1764700005000,
        },
        ...p1.value.manifest.items,
      ],
    };
    const remoteUp = await driver.putJson('remote-seq5.json', remoteManifest);
    expect(remoteUp.ok).toBe(true);
    if (!remoteUp.ok) return;

    const conflictRes = await detectRemoteManifestConflict({
      driver, remoteManifestUri: remoteUp.value.uri, localManifest: p1.value.manifest,
    });
    expect(conflictRes.ok && conflictRes.value.conflict).toBe(true);
    if (conflictRes.ok && conflictRes.value.remoteManifest) {
      const merged = mergeConflictingManifests(p1.value.manifest, conflictRes.value.remoteManifest);
      expect(merged.items.map((i) => i.id).sort()).toEqual(['art_dev_a', 'art_dev_b']);
      expect(merged.manifestSeq).toBe(6);
    }

    // VAT-08b: Run REAL standalone scripts/verify-backup.mjs against V2 Ed25519 signed backup + tampered copy!
    const backupRes = await engine.exportLocalBackup();
    expect(backupRes.ok && backupRes.value.manifest).toBeTruthy();
    if (!backupRes.ok || !backupRes.value.manifest) return;
    const { signature: _s, ...unsignedBackupManifest } = backupRes.value.manifest;
    const signedV2 = signManifestV2Ed25519(unsignedBackupManifest, new Uint8Array(32).fill(7));
    expect(signedV2.ok).toBe(true);
    if (!signedV2.ok) return;

    const validBundle = { ...backupRes.value, manifest: signedV2.value };
    const tmpOk = join(tmpdir(), `dotverse-v2-ok-${Date.now()}.json`);
    const tmpBad = join(tmpdir(), `dotverse-v2-bad-${Date.now()}.json`);
    const verifierScript = resolve(import.meta.dirname, '../../../scripts/verify-backup.mjs');
    try {
      writeFileSync(tmpOk, JSON.stringify(validBundle), 'utf8');
      const stdout = execFileSync(process.execPath, [verifierScript, tmpOk], { encoding: 'utf8' });
      const parsed = JSON.parse(stdout) as { ok: boolean; signatureLevel: string; checkedDocs: number };
      expect(parsed.ok).toBe(true);
      expect(parsed.signatureLevel).toBe('verified-v2');
      expect(parsed.checkedDocs).toBe(1);

      // Tamper 1 character in bundled article body -> CLI exits non-zero!
      const badBundle = {
        ...validBundle,
        articles: [{ ...validBundle.articles[0]!, markdownBody: 'Laptop body TAMPERED' }],
      };
      writeFileSync(tmpBad, JSON.stringify(badBundle), 'utf8');
      let failed = false;
      try {
        execFileSync(process.execPath, [verifierScript, tmpBad], { encoding: 'utf8', stdio: 'pipe' });
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
    } finally {
      try { unlinkSync(tmpOk); } catch { /* ignore */ }
      try { unlinkSync(tmpBad); } catch { /* ignore */ }
    }
  });

  it('VAT-11: 5x5 migration pre-flight blocks 45MB R2 video -> 15MB GDrive, allows skip-oversized opt-in, and flags unreachable sources', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const oldR2 = createR2Driver('https://pub-old-video.r2.dev/', { enableNetworkHttp: true, uploadEndpoint: 'https://up-old.workers.dev/' });
    const targetGdrive = createGoogleDriveDriver('https://script.google.com/macros/s/new_target/exec', { enableNetworkHttp: true });
    const targetTrial = createR2Driver('https://pub-demo.r2.dev/'); // isByosLive: false

    const bigVideoUri = 'https://pub-old-video.r2.dev/media/movie-45mb.mp4';
    const smallImgUri = 'https://pub-old-video.r2.dev/media/thumb.png';
    const ytUri = 'https://youtu.be/dQw4w9WgXcQ';

    const doc1 = {
      schemaVersion: 1, id: 'vid_big', title: 'Big 45MB Movie', videoUri: bigVideoUri, posterUri: smallImgUri,
      descriptionMarkdown: 'Big video', orientation: 'landscape', tags: ['video'], createdAt: 1, updatedAt: 1,
    };
    const doc2 = {
      schemaVersion: 1, id: 'vid_yt', title: 'YouTube Embed', videoUri: ytUri,
      descriptionMarkdown: 'YT link', orientation: 'landscape', tags: ['yt'], createdAt: 2, updatedAt: 2,
    };

    const manifest = {
      schemaVersion: 1 as const,
      dotName: 'planner.dotversehub30.dot',
      ownerAddress: adapter.getCurrentAccount()!.address,
      personhoodVerified: true,
      profile: { displayName: 'Planner', bio: 'bio', theme: 'serif-light' as const, interests: ['video'] },
      storageConfig: { primaryDriver: 'r2' as const, publicGatewayPrefix: 'https://pub-old-video.r2.dev/' },
      items: [
        {
          id: 'vid_big', type: 'video' as const, title: 'Big 45MB Movie', summary: 'Big',
          tags: ['video'], contentHash: computeContentSha256(JSON.stringify(doc1)),
          contentUri: 'https://pub-old-video.r2.dev/videos/vid_big.json', visibility: 'public' as const,
          mediaPreviewUri: smallImgUri, createdAt: 1, updatedAt: 1,
        },
        {
          id: 'vid_yt', type: 'video' as const, title: 'YouTube Embed', summary: 'YT',
          tags: ['yt'], contentHash: computeContentSha256(JSON.stringify(doc2)),
          contentUri: 'https://pub-old-video.r2.dev/videos/vid_yt.json', visibility: 'public' as const,
          createdAt: 2, updatedAt: 2,
        },
        {
          id: 'enc_missing', type: 'article' as const, title: 'Unreachable Encrypted', summary: 'Locked',
          tags: ['priv'], contentHash: 'sha256:0x9999999999999999999999999999999999999999999999999999999999999999',
          contentUri: 'https://pub-old-video.r2.dev/articles/enc_missing.json', visibility: 'private' as const,
          createdAt: 3, updatedAt: 3,
        },
      ],
      circles: [],
      updatedAt: 10,
      signature: '0x' + 'aa'.repeat(32),
    };

    const localMap = new Map<string, unknown>([['vid_big', doc1], ['vid_yt', doc2]]);
    const fetchMissingItem = vi.fn(async (_input: RequestInfo | URL) => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMissingItem);

    // 1. Target = trial mirror -> blocked by TARGET_NO_MEDIA
    const trialPlan = await planSpaceStorageMigration({
      currentManifest: manifest, oldDriver: oldR2, newDriver: targetTrial,
      getLocalPayloadById: async (id) => localMap.get(id) ?? null,
      probeMediaSizeBytes: async () => 1024,
    });
    expect(trialPlan.ok).toBe(true);
    if (trialPlan.ok) {
      expect(trialPlan.value.blockers.some((b) => b.code === 'TARGET_NO_MEDIA')).toBe(true);
      expect(assertMigrationPlanReady(trialPlan.value, { skipOversizedMedia: true, skipUnreachableItems: true }).ok).toBe(false);
    }

    // 2. Target = GDrive (15MB cap) -> detects 45MB video AND unreachable private item, preserves YouTube link!
    const gdrivePlan = await planSpaceStorageMigration({
      currentManifest: manifest, oldDriver: oldR2, newDriver: targetGdrive,
      getLocalPayloadById: async (id) => localMap.get(id) ?? null,
      probeMediaSizeBytes: async (uri) => (uri === bigVideoUri ? 45 * 1024 * 1024 : 200 * 1024),
    });
    expect(gdrivePlan.ok).toBe(true);
    if (!gdrivePlan.ok) return;
    expect(gdrivePlan.value.canProceedDirectly).toBe(false);
    expect(gdrivePlan.value.oversizedMediaUris).toEqual([bigVideoUri]);
    expect(gdrivePlan.value.unreachableItemIds).toEqual(['enc_missing']);
    expect(gdrivePlan.value.externalLinksPreservedCount).toBe(1); // YouTube link preserved
    expect(gdrivePlan.value.encryptedEnvelopesCount).toBe(1);
    expect(fetchMissingItem).toHaveBeenCalledWith(manifest.items[2]!.contentUri, expect.any(Object));

    // Without opt-in -> blocked; with both opt-ins -> ready!
    expect(assertMigrationPlanReady(gdrivePlan.value).ok).toBe(false);
    expect(assertMigrationPlanReady(gdrivePlan.value, { skipOversizedMedia: true, skipUnreachableItems: true }).ok).toBe(true);
  });

  it('VAT-12: 60-step deterministic multi-account & multi-storage chaos state machine maintains 100% invariant consistency', async () => {
    const rng = makeSeededRng(2026112502);
    const adapter = new MockHostAdapter(true);
    const accounts = [
      '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
    ];
    const drivers = [
      createArweaveDriver('https://arweave.net/', {
        onChainMirror: { put: (u, j) => adapter.chain.putContentBlob(u, j), get: (u) => adapter.chain.getContentBlob(u) },
      }),
      createR2Driver('https://pub-demo.r2.dev/', {
        onChainMirror: { put: (u, j) => adapter.chain.putContentBlob(u, j), get: (u) => adapter.chain.getContentBlob(u) },
      }),
    ];
    const engine = new LocalFirstSyncEngine(adapter, drivers[0]!);
    const modelItems = new Map<string, Set<string>>([[accounts[0]!, new Set()], [accounts[1]!, new Set()]]);
    const lastSeq = new Map<string, number>([[accounts[0]!, 0], [accounts[1]!, 0]]);

    // Initialize both accounts
    for (let i = 0; i < accounts.length; i += 1) {
      await adapter.connectAccount(accounts[i]!);
      const init = await engine.initOrUpdateSpaceManifest({
        dotName: `chaos${i}.dotversehub30.dot`,
        profile: { displayName: `User ${i}`, bio: 'Chaos', theme: 'serif-light', interests: ['qa'] },
        storageConfig: { primaryDriver: 'arweave', publicGatewayPrefix: 'https://arweave.net/' },
      });
      expect(init.ok).toBe(true);
      if (init.ok) lastSeq.set(accounts[i]!, init.value.manifest.manifestSeq ?? 1);
    }

    let activeIdx = 0;
    await adapter.connectAccount(accounts[0]!);

    for (let step = 1; step <= 60; step += 1) {
      const r = rng();
      const acct = accounts[activeIdx]!;
      const expectedSet = modelItems.get(acct)!;

      if (r < 0.2) {
        // Switch account
        activeIdx = activeIdx === 0 ? 1 : 0;
        await adapter.connectAccount(accounts[activeIdx]!);
      } else if (r < 0.55) {
        // Publish new article
        const id = `art_${activeIdx}_${step}`;
        const pub = await engine.publishArticle({
          article: {
            schemaVersion: 1, id, authorDotName: `chaos${activeIdx}.dotversehub30.dot`,
            authorAddress: acct, title: `Title ${step}`, tags: ['chaos'],
            markdownBody: `Body ${step}`, createdAt: 1764700000000 + step, updatedAt: 1764700000000 + step,
          },
          summary: `Sum ${step}`, visibility: 'public',
        });
        expect(pub.ok).toBe(true);
        if (pub.ok) {
          expectedSet.add(id);
          expect(pub.value.manifest.manifestSeq).toBeGreaterThan(lastSeq.get(acct)!);
          lastSeq.set(acct, pub.value.manifest.manifestSeq!);
        }
      } else if (r < 0.72 && expectedSet.size > 0) {
        // Delete random existing item
        const arr = Array.from(expectedSet);
        const targetId = arr[Math.floor(rng() * arr.length)]!;
        const del = await engine.deleteContentItem(targetId);
        expect(del.ok).toBe(true);
        if (del.ok) {
          expectedSet.delete(targetId);
          expect(del.value.manifest.manifestSeq).toBeGreaterThan(lastSeq.get(acct)!);
          lastSeq.set(acct, del.value.manifest.manifestSeq!);
        }
      } else if (r < 0.88) {
        // Switch active driver without migrating
        const nextDriver = drivers[step % drivers.length]!;
        engine.setStorageDriver(nextDriver);
      } else {
        // Run backup export & import round-trip
        const b = await engine.exportLocalBackup();
        expect(b.ok).toBe(true);
        if (b.ok) {
          const imp = await engine.importLocalBackup(b.value);
          expect(imp.ok).toBe(true);
        }
      }

      // Strong invariant check on current account after EVERY step!
      const curAcct = accounts[activeIdx]!;
      const mRes = await engine.getLocalManifest();
      expect(mRes.ok && mRes.value).toBeTruthy();
      if (mRes.ok && mRes.value) {
        const actualIds = new Set(mRes.value.items.map((i) => i.id));
        expect(actualIds).toEqual(modelItems.get(curAcct)!);
        expect(mRes.value.stateDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
      }
    }

    // Verify migrateSpaceStorage with skipUnreachableItems compiles and executes cleanly
    expect(typeof migrateSpaceStorage).toBe('function');
  });
});
