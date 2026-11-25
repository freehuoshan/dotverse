import { describe, expect, it } from 'vitest';
import { MockHostAdapter, deriveAccountX25519Keypair } from '@research/sdk-adapter';
import {
  LocalFirstSyncEngine,
  createArweaveDriver,
  decryptFromCircle,
  encryptForCircle,
  stampRedirectTargetOnManifest,
} from '../src/index.js';

describe('Round 2 Full-Feature Edge Cases: Redirects, E2EE Circle Crypto, Pending Sync & Account Isolation', () => {
  it('EC-12: rejects malformed redirect targets and self-redirect loops (a.dot -> a.dot)', async () => {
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
      dotName: 'alice.dotversehub30.dot',
      profile: { displayName: 'Alice', bio: 'Reader', theme: 'serif-light', interests: ['books'] },
      storageConfig: { primaryDriver: 'arweave', publicGatewayPrefix: 'https://arweave.net/' },
    });

    const badFormat = await stampRedirectTargetOnManifest(engine, 'https://evil.com/phish');
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) expect(badFormat.error.code).toBe('INVALID_SCHEMA');

    const selfLoop = await stampRedirectTargetOnManifest(engine, 'ALICE.dotversehub30.dot');
    expect(selfLoop.ok).toBe(false);
    if (!selfLoop.ok) expect(selfLoop.error.code).toBe('INVALID_SCHEMA');

    const validUpgrade = await stampRedirectTargetOnManifest(engine, 'alice-sovereign.dot');
    expect(validUpgrade.ok).toBe(true);
    if (validUpgrade.ok) {
      expect(validUpgrade.value.manifest.redirectTo).toBe('alice-sovereign.dot');
    }
  });

  it('EC-14: tolerates malformed/duplicate circle member pubkeys, supports X25519 pubkey fallback decrypt, and blocks non-members', async () => {
    const senderKeys = await deriveAccountX25519Keypair('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', false);
    const memberKeys = await deriveAccountX25519Keypair('5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty', false);
    const outsiderKeys = await deriveAccountX25519Keypair('5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y', false);

    // Mix valid members, duplicate member, and corrupted/malformed pubkey
    const encRes = await encryptForCircle({
      plaintext: JSON.stringify({ secret: 'Circle E2EE Payload', chapter: 42 }),
      circleId: '0xcircle_hardened',
      recipients: [
        { address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', x25519PubKeyHex: senderKeys.publicKeyHex },
        { address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty', x25519PubKeyHex: memberKeys.publicKeyHex },
        { address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty', x25519PubKeyHex: memberKeys.publicKeyHex },
        { address: '5CorruptedMemberAddress', x25519PubKeyHex: 'not-a-valid-hex-pubkey' },
      ],
      senderPrivateKeyHex: senderKeys.privateKeyHex,
    });
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) return;

    // Duplicate deduplicated + corrupted skipped => exactly 2 valid keyBoxes
    expect(encRes.value.recipientKeyBoxes.length).toBe(2);

    // Decrypt works even when recipient address format differs (matched via derived X25519 pubkey fallback)
    const memberDec = await decryptFromCircle({
      envelope: encRes.value,
      recipientAddress: '0xDIFFERENT_ADDRESS_FORMAT',
      recipientPrivateKeyHex: memberKeys.privateKeyHex,
    });
    expect(memberDec.ok).toBe(true);
    if (memberDec.ok) expect(JSON.parse(memberDec.value).secret).toBe('Circle E2EE Payload');

    // Outsider gets clean DECRYPTION_FAILED (never throws)
    const outsiderDec = await decryptFromCircle({
      envelope: encRes.value,
      recipientAddress: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
      recipientPrivateKeyHex: outsiderKeys.privateKeyHex,
    });
    expect(outsiderDec.ok).toBe(false);
    if (!outsiderDec.ok) expect(outsiderDec.error.code).toBe('DECRYPTION_FAILED');

    // All corrupted members returns clean DECRYPTION_FAILED
    const allBad = await encryptForCircle({
      plaintext: JSON.stringify({ nope: true }),
      circleId: '0xcircle_empty',
      recipients: [{ address: '5Bad', x25519PubKeyHex: '1234' }],
      senderPrivateKeyHex: senderKeys.privateKeyHex,
    });
    expect(allBad.ok).toBe(false);
    if (!allBad.ok) expect(allBad.error.code).toBe('DECRYPTION_FAILED');
  });

  it('F-14: isolates manifests/drafts/pendingSync across accounts and preserves pending state when chain sync fails', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const driver = createArweaveDriver('https://arweave.net/', {
      onChainMirror: {
        put: (uri, json) => adapter.chain.putContentBlob(uri, json),
        get: (uri) => adapter.chain.getContentBlob(uri),
      },
    });
    const engine = new LocalFirstSyncEngine(adapter, driver);

    // Account A initializes, publishes 3 articles, deletes 1, saves a draft, and marks pending sync
    await engine.initOrUpdateSpaceManifest({
      dotName: 'acct-a.dotversehub30.dot',
      profile: { displayName: 'Account A', bio: 'A', theme: 'serif-light', interests: ['a'] },
      storageConfig: { primaryDriver: 'arweave', publicGatewayPrefix: 'https://arweave.net/' },
    });
    await engine.saveEditorDraft('article', { title: 'Draft A', body: 'Secret A', updatedAt: Date.now() });

    let lastManifestUri = '';
    for (const n of [1, 2, 3]) {
      const pub = await engine.publishArticle({
        article: {
          schemaVersion: 1,
          id: `art_a_${n}`,
          authorDotName: 'acct-a.dotversehub30.dot',
          authorAddress: adapter.getCurrentAccount()!.address,
          title: `Article ${n}`,
          tags: ['sync'],
          markdownBody: `Body ${n}`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        summary: `Summary ${n}`,
        visibility: 'public',
      });
      expect(pub.ok).toBe(true);
      if (pub.ok) lastManifestUri = pub.value.manifestUri;
    }
    const delRes = await engine.deleteContentItem('art_a_2');
    expect(delRes.ok).toBe(true);
    if (delRes.ok) lastManifestUri = delRes.value.manifestUri;

    await engine.getLocalRepo().savePendingSyncState({
      pendingManifestUri: lastManifestUri,
      pendingCount: 4,
      lastSyncedManifestUri: 'https://arweave.net/prev-synced',
      lastSyncedAt: Date.now() - 5000,
      pendingTags: ['sync'],
    });

    const pendingBeforeSwitch = await engine.getLocalRepo().loadPendingSyncState();
    expect(pendingBeforeSwitch.ok && pendingBeforeSwitch.value?.pendingCount).toBe(4);

    // Switch to Account B (different address) -> completely isolated local state!
    const acctB = await adapter.connectAccount('5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty');
    expect(acctB.ok).toBe(true);
    const manifestB = await engine.getLocalManifest();
    expect(manifestB.ok && manifestB.value).toBeNull();
    const draftB = await engine.loadEditorDraft('article');
    expect(draftB.ok && draftB.value).toBeNull();
    const pendingB = await engine.getLocalRepo().loadPendingSyncState();
    expect(pendingB.ok && pendingB.value).toBeNull();

    // Switch back to Account A -> all manifest items, draft, and pendingSync intact!
    await adapter.connectAccount('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY');
    const manifestA = await engine.getLocalManifest();
    expect(manifestA.ok && manifestA.value?.items.length).toBe(2);
    const draftA = await engine.loadEditorDraft('article');
    expect(draftA.ok && draftA.value?.title).toBe('Draft A');
    const pendingA = await engine.getLocalRepo().loadPendingSyncState();
    expect(pendingA.ok && pendingA.value?.pendingCount).toBe(4);
    expect(pendingA.ok && pendingA.value?.lastSyncedManifestUri).toBe('https://arweave.net/prev-synced');
  });
});
