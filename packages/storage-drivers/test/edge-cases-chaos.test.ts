import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockHostAdapter } from '@research/sdk-adapter';
import {
  LocalFirstSyncEngine,
  batchImportMarkdownNotesToSpace,
  createGoogleDriveDriver,
  createIpfsDriver,
  createR2Driver,
  inspectSpaceStorageConsistency,
  publishShortPostToSpace,
  publishVideoPostToSpace,
  syncCircleMembershipToManifest,
} from '../src/index.js';

function makeArticle(id: string, title: string, markdownBody: string, attachments?: { name: string; mimeType: string; sizeBytes: number; contentHash: string; uri: string }[]) {
  return {
    schemaVersion: 1 as const,
    id,
    authorDotName: 'chaos.dotversehub30.dot',
    authorAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
    title,
    tags: ['chaos', 'sovereignty'],
    markdownBody,
    ...(attachments ? { attachments } : {}),
    createdAt: 1764000000000,
    updatedAt: 1764000000000,
  };
}

describe('Product-Grade Chaos, Edge-Case & State-Machine Matrix (EC-01 ~ EC-08)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('EC-01: migrates JSON + binary images/covers/videos across R2 buckets, preserves YouTube embeds, and skips already-migrated items on resume', async () => {
    const bucketA = new Map<string, { body: Uint8Array | string; ct: string }>();
    const bucketB = new Map<string, { body: Uint8Array | string; ct: string }>();
    let bucketBPuts = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        const ct = ((init?.headers ?? {}) as Record<string, string>)['Content-Type'] ?? 'application/octet-stream';

        const handleStore = (
          store: Map<string, { body: Uint8Array | string; ct: string }>,
          pubPrefix: string,
          upPrefix: string,
          countPut: boolean
        ): Response | null => {
          if (method === 'PUT' && url.startsWith(upPrefix)) {
            const key = url.slice(upPrefix.length);
            const rawBody = init?.body instanceof Uint8Array ? new Uint8Array(init.body) : String(init?.body ?? '');
            store.set(key, { body: rawBody, ct });
            if (countPut) bucketBPuts += 1;
            return new Response(null, { status: 200 });
          }
          if (method === 'GET' && url.startsWith(pubPrefix)) {
            const key = url.slice(pubPrefix.length);
            const hit = store.get(key);
            if (!hit) return new Response('Not Found', { status: 404 });
            const respBody = hit.body instanceof Uint8Array ? new Uint8Array(hit.body) : hit.body;
            return new Response(respBody, { status: 200, headers: { 'Content-Type': hit.ct } });
          }
          return null;
        };

        const rA = handleStore(bucketA, 'https://pub-old-a.r2.dev/', 'https://upload-a.workers.dev/', false);
        if (rA) return rA;
        const rB = handleStore(bucketB, 'https://pub-new-b.r2.dev/', 'https://upload-b.workers.dev/', true);
        if (rB) return rB;
        return new Response('Not Found', { status: 404 });
      })
    );

    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const driverA = createR2Driver('https://pub-old-a.r2.dev/', {
      enableNetworkHttp: true,
      uploadEndpoint: 'https://upload-a.workers.dev/',
    });
    const engine = new LocalFirstSyncEngine(adapter, driverA);
    await engine.initOrUpdateSpaceManifest({
      dotName: 'chaos.dotversehub30.dot',
      profile: { displayName: 'Chaos', bio: 'Edge tester', theme: 'serif-light', interests: ['web3'] },
      storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://pub-old-a.r2.dev/' },
    });

    const imgRes = await engine.uploadAttachment('cover.png', 'image/png', new Uint8Array([137, 80, 78, 71, 1, 2]));
    const vidRes = await engine.uploadAttachment('clip.mp4', 'video/mp4', new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]));
    expect(imgRes.ok && vidRes.ok).toBe(true);
    if (!imgRes.ok || !vidRes.ok) return;

    await engine.publishArticle({
      article: makeArticle('art_media_1', 'With Image', `Hello ![cover](${imgRes.value.uri})`, [imgRes.value]),
      summary: 'Image essay',
      visibility: 'public',
    });
    await publishVideoPostToSpace(engine, {
      video: {
        schemaVersion: 1,
        id: 'vid_r2_1',
        authorDotName: 'chaos.dotversehub30.dot',
        authorAddress: adapter.getCurrentAccount()!.address,
        title: 'Self-Hosted Clip',
        descriptionMarkdown: 'Clip on R2',
        videoUri: vidRes.value.uri,
        posterUri: imgRes.value.uri, // shared cover image!
        orientation: 'portrait',
        tags: ['video'],
        createdAt: 1764000001000,
        updatedAt: 1764000001000,
      },
      visibility: 'public',
    });
    await publishVideoPostToSpace(engine, {
      video: {
        schemaVersion: 1,
        id: 'vid_yt_1',
        authorDotName: 'chaos.dotversehub30.dot',
        authorAddress: adapter.getCurrentAccount()!.address,
        title: 'YouTube Embed',
        descriptionMarkdown: 'External link',
        videoUri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        orientation: 'landscape',
        tags: ['yt'],
        createdAt: 1764000002000,
        updatedAt: 1764000002000,
      },
      visibility: 'public',
    });

    const driverB = createR2Driver('https://pub-new-b.r2.dev/', {
      enableNetworkHttp: true,
      uploadEndpoint: 'https://upload-b.workers.dev/',
    });
    const mig1 = await engine.migrateAllContentToDriver(driverB, {
      primaryDriver: 'r2',
      publicGatewayPrefix: 'https://pub-new-b.r2.dev/',
    });
    expect(mig1.ok).toBe(true);
    if (!mig1.ok) return;
    expect(mig1.value.migratedCount).toBe(3);
    // Deduplicated: shared cover.png uploaded ONCE + clip.mp4 uploaded ONCE = 2 binary blobs!
    expect(mig1.value.migratedMediaCount).toBe(2);
    expect(mig1.value.manifest.items.every((i) => i.contentUri.startsWith('https://pub-new-b.r2.dev/'))).toBe(true);
    const migratedVidEntry = mig1.value.manifest.items.find((i) => i.id === 'vid_r2_1');
    expect(migratedVidEntry?.mediaPreviewUri?.startsWith('https://pub-new-b.r2.dev/')).toBe(true);

    // Verify migrated video JSON points to pub-new-b.r2.dev for BOTH videoUri & posterUri
    const fetchedVid = await driverB.getJson<{ videoUri: string; posterUri: string }>(migratedVidEntry!.contentUri);
    expect(fetchedVid.ok).toBe(true);
    if (fetchedVid.ok) {
      expect(fetchedVid.value.videoUri.startsWith('https://pub-new-b.r2.dev/')).toBe(true);
      expect(fetchedVid.value.posterUri.startsWith('https://pub-new-b.r2.dev/')).toBe(true);
    }
    // Verify YouTube external link was preserved untouched
    const ytEntry = mig1.value.manifest.items.find((i) => i.id === 'vid_yt_1');
    const fetchedYt = await driverB.getJson<{ videoUri: string }>(ytEntry!.contentUri);
    expect(fetchedYt.ok && fetchedYt.value.videoUri).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    // Resumable idempotency: running migration a second time skips all 3 already-migrated items!
    const putsBeforeResume = bucketBPuts;
    const mig2 = await engine.migrateAllContentToDriver(driverB, {
      primaryDriver: 'r2',
      publicGatewayPrefix: 'https://pub-new-b.r2.dev/',
    });
    expect(mig2.ok).toBe(true);
    if (mig2.ok) {
      expect(mig2.value.skippedAlreadyMigratedCount).toBe(3);
      // Only manifest re-upload (1 PUT), 0 duplicate items/media!
      expect(bucketBPuts - putsBeforeResume).toBe(1);
    }
  });

  it('EC-02 & EC-03 & EC-04: switching storage without migrating handles edit, crash-safe delete, shared media protection, and atomic manifest rollback', async () => {
    const gdriveCalls: Array<{ url: string; payload: Record<string, unknown> }> = [];
    const r2Deletes: string[] = [];
    let failNextR2Manifest = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.startsWith('https://script.google.com/macros/s/')) {
          const payload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
          gdriveCalls.push({ url, payload });
          return new Response(JSON.stringify({ ok: true, id: `gd_${gdriveCalls.length}`, url: `${url}?id=gd_${gdriveCalls.length}` }), { status: 200 });
        }
        if (url.startsWith('https://upload-new.workers.dev/')) {
          if (method === 'PUT') {
            if (failNextR2Manifest && url.includes('space-manifest.json')) {
              return new Response('Internal Server Error', { status: 500 });
            }
            return new Response(null, { status: 200 });
          }
          if (method === 'DELETE') {
            r2Deletes.push(url);
            return new Response(null, { status: 200 });
          }
        }
        return new Response('Not Found', { status: 404 });
      })
    );

    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();

    // 1. Start on Google Drive Script OLD
    const gdOld = createGoogleDriveDriver('https://script.google.com/macros/s/OLD_SCRIPT/exec', { enableNetworkHttp: true });
    const engine = new LocalFirstSyncEngine(adapter, gdOld);
    await engine.initOrUpdateSpaceManifest({
      dotName: 'chaos.dotversehub30.dot',
      profile: { displayName: 'Chaos', bio: 'bio', theme: 'serif-light', interests: ['r2'] },
      storageConfig: { primaryDriver: 'gdrive', publicGatewayPrefix: 'https://script.google.com/macros/s/OLD_SCRIPT/exec' },
    });
    const pub1 = await engine.publishArticle({
      article: makeArticle('art_cross', 'Old GDrive Essay', 'Initial body'),
      summary: 'Old',
      visibility: 'public',
    });
    expect(pub1.ok).toBe(true);

    // 2. Switch to Google Drive Script NEW WITHOUT migrating -> Edit must NOT leak old script's fileId!
    const gdNew = createGoogleDriveDriver('https://script.google.com/macros/s/NEW_SCRIPT/exec', { enableNetworkHttp: true });
    engine.setStorageDriver(gdNew);
    const editRes = await engine.publishArticle({
      article: makeArticle('art_cross', 'Edited on New Script', 'Updated body'),
      summary: 'Edited',
      visibility: 'public',
    });
    expect(editRes.ok).toBe(true);
    const newScriptPut = gdriveCalls.find((c) => c.url.includes('NEW_SCRIPT') && c.payload['action'] === 'putJson');
    expect(newScriptPut).toBeDefined();
    expect(newScriptPut?.payload['id']).toBeUndefined(); // MUST NOT reuse OLD_SCRIPT's id!

    // 3. Switch to R2 NEW WITHOUT migrating -> inspectSpaceStorageConsistency detects legacy item
    const r2New = createR2Driver('https://pub-new.r2.dev/', {
      enableNetworkHttp: true,
      uploadEndpoint: 'https://upload-new.workers.dev/',
    });
    engine.setStorageDriver(r2New);
    const mNow = (await engine.getLocalManifest());
    expect(mNow.ok && mNow.value).toBeTruthy();
    const audit = inspectSpaceStorageConsistency(mNow.ok ? mNow.value : null, {
      driverType: 'r2',
      mode: 'byos',
      publicGatewayPrefix: 'https://pub-new.r2.dev/',
      uploadEndpoint: 'https://upload-new.workers.dev/',
      updatedAt: Date.now(),
    });
    expect(audit.needsMigration).toBe(true);
    expect(audit.itemsOnLegacyStorage).toBe(1);
    expect(audit.legacyOrigins).toContain('script.google.com');

    // 4. Crash-safe delete (EC-03 & EC-04): manifest upload fails with HTTP 500 -> item & local article MUST remain intact!
    failNextR2Manifest = true;
    const failedDel = await engine.deleteContentItem('art_cross');
    expect(failedDel.ok).toBe(false);
    const afterFailManifest = await engine.getLocalManifest();
    const afterFailArticles = await engine.listLocalArticles();
    expect(afterFailManifest.ok && afterFailManifest.value?.items.some((i) => i.id === 'art_cross')).toBe(true);
    expect(afterFailArticles.ok && afterFailArticles.value.some((a) => a.id === 'art_cross')).toBe(true);
    expect(r2Deletes).toHaveLength(0);

    // 5. Delete succeeds on R2 NEW for legacy Google Drive item -> skips foreign delete cleanly & returns clear note!
    failNextR2Manifest = false;
    const okDel = await engine.deleteContentItem('art_cross');
    expect(okDel.ok).toBe(true);
    if (okDel.ok) {
      expect(okDel.value.legacySkippedCount).toBe(1);
      expect(okDel.value.remoteCleanupNote).toContain('旧存储');
      expect(r2Deletes).toHaveLength(0);
    }

    // 6. Shared media protection across two video posts on active R2 bucket
    const sharedCover = await engine.uploadAttachment('shared.png', 'image/png', new Uint8Array([1, 2, 3, 4]));
    const vidA = await engine.uploadAttachment('a.mp4', 'video/mp4', new Uint8Array([5, 6, 7, 8]));
    const vidB = await engine.uploadAttachment('b.mp4', 'video/mp4', new Uint8Array([9, 10, 11, 12]));
    expect(sharedCover.ok && vidA.ok && vidB.ok).toBe(true);
    if (!sharedCover.ok || !vidA.ok || !vidB.ok) return;

    await publishVideoPostToSpace(engine, {
      video: {
        schemaVersion: 1, id: 'v_shared_1', authorDotName: 'chaos.dotversehub30.dot',
        authorAddress: adapter.getCurrentAccount()!.address, title: 'V1', descriptionMarkdown: '',
        videoUri: vidA.value.uri, posterUri: sharedCover.value.uri, orientation: 'landscape',
        tags: ['t'], createdAt: 1764000003000, updatedAt: 1764000003000,
      },
      visibility: 'public',
    });
    await publishVideoPostToSpace(engine, {
      video: {
        schemaVersion: 1, id: 'v_shared_2', authorDotName: 'chaos.dotversehub30.dot',
        authorAddress: adapter.getCurrentAccount()!.address, title: 'V2', descriptionMarkdown: '',
        videoUri: vidB.value.uri, posterUri: sharedCover.value.uri, orientation: 'landscape',
        tags: ['t'], createdAt: 1764000004000, updatedAt: 1764000004000,
      },
      visibility: 'public',
    });
    await engine.deleteContentItem('v_shared_1');
    expect(r2Deletes.some((u) => u.includes('a.mp4'))).toBe(true);
    expect(r2Deletes.some((u) => u.includes('shared.png'))).toBe(false); // Protected because v_shared_2 still uses it!
  });

  it('EC-05 & EC-06 & EC-08: blocks corrupt backups, serializes concurrent mutations, rejects 0-byte files, and rolls back failed batch import', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const driver = createIpfsDriver('https://gateway.pinata.cloud/ipfs/');
    const engine = new LocalFirstSyncEngine(adapter, driver);
    await engine.initOrUpdateSpaceManifest({
      dotName: 'chaos.dotversehub30.dot',
      profile: { displayName: 'Chaos', bio: 'bio', theme: 'serif-light', interests: ['concurrency'] },
      storageConfig: { primaryDriver: 'ipfs', publicGatewayPrefix: 'https://gateway.pinata.cloud/ipfs/' },
    });

    // EC-08: 0-byte attachment rejected cleanly
    const liveR2 = createR2Driver('https://pub-zero.r2.dev/', { enableNetworkHttp: true, uploadEndpoint: 'https://up.workers.dev/' });
    const zeroRes = await liveR2.putBlob('empty.png', 'image/png', new Uint8Array(0));
    expect(zeroRes.ok).toBe(false);
    if (!zeroRes.ok) expect(zeroRes.error.code).toBe('INVALID_SCHEMA');

    // EC-06: 5 concurrent mutations in parallel MUST NOT lose any updates!
    const [r1, r2, r3, r4, r5] = await Promise.all([
      engine.publishArticle({ article: makeArticle('conc_1', 'C1', 'body 1'), summary: 's1', visibility: 'public' }),
      engine.publishArticle({ article: makeArticle('conc_2', 'C2', 'body 2'), summary: 's2', visibility: 'public' }),
      publishShortPostToSpace(engine, {
        post: {
          schemaVersion: 1, id: 'conc_post_3', authorDotName: 'chaos.dotversehub30.dot',
          authorAddress: adapter.getCurrentAccount()!.address, bodyMarkdown: 'short 3',
          mediaItems: [], tags: ['p'], createdAt: 1764000010000, updatedAt: 1764000010000,
        },
        visibility: 'public',
      }),
      publishVideoPostToSpace(engine, {
        video: {
          schemaVersion: 1, id: 'conc_vid_4', authorDotName: 'chaos.dotversehub30.dot',
          authorAddress: adapter.getCurrentAccount()!.address, title: 'vid 4', descriptionMarkdown: 'd',
          videoUri: 'https://www.youtube.com/watch?v=abc', orientation: 'landscape',
          tags: ['v'], createdAt: 1764000011000, updatedAt: 1764000011000,
        },
        visibility: 'public',
      }),
      syncCircleMembershipToManifest(engine, {
        circleId: '0xcircle_conc', name: 'Conc Circle', role: 'owner', joinedAt: 1764000012000,
      }),
    ]);
    expect(r1.ok && r2.ok && r3.ok && r4.ok && r5.ok).toBe(true);
    const mAfterConc = await engine.getLocalManifest();
    expect(mAfterConc.ok && mAfterConc.value?.items.map((i) => i.id).sort()).toEqual([
      'conc_1', 'conc_2', 'conc_post_3', 'conc_vid_4',
    ]);
    expect(mAfterConc.ok && mAfterConc.value?.circles.some((c) => c.circleId === '0xcircle_conc')).toBe(true);

    // EC-05: Malformed backups ([], {}, { foo: 1 }) MUST be rejected and NEVER wipe local articles/extraDocs!
    for (const bad of [[], {}, { unrelated: true }, null, 'bad']) {
      const imp = await engine.importLocalBackup(bad);
      expect(imp.ok).toBe(false);
    }
    const artsStill = await engine.listLocalArticles();
    expect(artsStill.ok && artsStill.value.length).toBe(2);

    // EC-05: Full backup export/restore includes extraDocs (short post & video)!
    const exported = await engine.exportLocalBackup();
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.value.extraDocs?.['conc_post_3']).toBeDefined();
    expect(exported.value.extraDocs?.['conc_vid_4']).toBeDefined();

    // EC-08: Partial failure in batchImportMarkdownNotesToSpace leaves ZERO orphan local articles
    const origPut = driver.putJson.bind(driver);
    let importUploadCount = 0;
    vi.spyOn(driver, 'putJson').mockImplementation(async (pathHint, payload, opts) => {
      importUploadCount += 1;
      if (importUploadCount === 2) {
        return { ok: false, error: { code: 'STORAGE_UPLOAD_FAILED', message: 'Injected fault on note 2' } };
      }
      return origPut(pathHint, payload, opts);
    });
    const badBatch = await batchImportMarkdownNotesToSpace({
      engine,
      notes: [
        { fileName: 'ok1.md', rawMarkdown: '# OK 1\ncontent' },
        { fileName: 'fail2.md', rawMarkdown: '# Fail 2\ncontent' },
      ],
      authorDotName: 'chaos.dotversehub30.dot',
      authorAddress: adapter.getCurrentAccount()!.address,
    });
    expect(badBatch.ok).toBe(false);
    const artsAfterBadBatch = await engine.listLocalArticles();
    expect(artsAfterBadBatch.ok && artsAfterBadBatch.value.length).toBe(2); // Still 2, NO orphan ok1.md!
  });

  it('Seeded State-Machine Explorer: 40 randomized operations across storage switches, publishes, edits, deletes & backup restore preserve all invariants', async () => {
    let seed = 20261125;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const drivers = [
      createR2Driver('https://pub-sm-a.r2.dev/'),
      createR2Driver('https://pub-sm-b.r2.dev/'),
      createIpfsDriver('https://gateway.pinata.cloud/ipfs/'),
    ];
    const engine = new LocalFirstSyncEngine(adapter, drivers[0]!);
    await engine.initOrUpdateSpaceManifest({
      dotName: 'fuzzer.dotversehub30.dot',
      profile: { displayName: 'Fuzzer', bio: 'Model-based QA', theme: 'serif-light', interests: ['qa'] },
      storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://pub-sm-a.r2.dev/' },
    });

    const expectedIds = new Set<string>();
    let seq = 0;

    for (let step = 0; step < 40; step++) {
      const r = nextRand();
      if (r < 0.35) {
        const id = `fuzz_art_${++seq}`;
        const res = await engine.publishArticle({
          article: makeArticle(id, `Title ${seq}`, `Markdown ${seq}`),
          summary: `Sum ${seq}`,
          visibility: 'public',
        });
        expect(res.ok).toBe(true);
        expectedIds.add(id);
      } else if (r < 0.55 && expectedIds.size > 0) {
        const target = Array.from(expectedIds)[Math.floor(nextRand() * expectedIds.size)]!;
        const res = await engine.publishArticle({
          article: makeArticle(target, `Edited ${step}`, `Updated ${step}`),
          summary: `Ed ${step}`,
          visibility: 'public',
        });
        expect(res.ok).toBe(true);
      } else if (r < 0.72 && expectedIds.size > 0) {
        const target = Array.from(expectedIds)[Math.floor(nextRand() * expectedIds.size)]!;
        const res = await engine.deleteContentItem(target);
        expect(res.ok).toBe(true);
        expectedIds.delete(target);
      } else if (r < 0.88) {
        // Switch storage WITHOUT migrating
        const nextDrv = drivers[Math.floor(nextRand() * drivers.length)]!;
        engine.setStorageDriver(nextDrv);
      } else {
        // Export & re-import backup
        const exp = await engine.exportLocalBackup();
        expect(exp.ok).toBe(true);
        if (exp.ok) {
          const imp = await engine.importLocalBackup(exp.value);
          expect(imp.ok).toBe(true);
        }
      }

      // Invariant check after EVERY step: manifest items match expected model 100%
      const mRes = await engine.getLocalManifest();
      expect(mRes.ok && mRes.value).toBeTruthy();
      if (mRes.ok && mRes.value) {
        const actualIds = new Set(mRes.value.items.map((i) => i.id));
        expect(actualIds).toEqual(expectedIds);
      }
    }
  });
});
