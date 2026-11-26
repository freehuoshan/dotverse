// Opt-in: vite-node --script scratch/host-e2e/devnet-conflict.mts --write-devnet
// Uses a fresh QA subdomain and the project's built-in test signer, never a user space.
import assert from 'node:assert/strict';
import { createClient } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';
import { computeNamehash, DEVNET_TEST_ACCOUNTS, HostSdkAdapter, verifyManifestV2 } from '@research/sdk-adapter';
import type { Result, SpaceManifestV1 } from '@research/shared-types';
import { SocialHubController } from '../../apps/social-hub/src/services/hub-controller.js';
import { markManifestSyncedOnChain } from '../../apps/social-hub/src/services/pending-chain-sync.js';

function unwrap<T>(result: Result<T>, step: string): T {
  if (!result.ok) throw new Error(`${step}: ${result.error.code}: ${result.error.message}`);
  return result.value;
}

assert(process.argv.includes('--write-devnet'), 'Explicit --write-devnet is required');
const rpc = 'wss://sys.turboflakes.io/asset-hub-paseo';
const clients = [createClient(getWsProvider(rpc)), createClient(getWsProvider(rpc))] as const;
const [a, b] = clients.map((client) => new SocialHubController(new HostSdkAdapter(null, client))) as [SocialHubController, SocialHubController];
const label = `qa-sync-${Date.now().toString(36)}`;
const dotName = `${label}.dotversehub30.dot`;
const dotNode = unwrap(computeNamehash(dotName), 'namehash');

async function readPointer(controller: SocialHubController) {
  return unwrap(await controller.adapter.chain.getSpaceRecord(dotNode), 'read chain pointer')?.manifestUri;
}

async function verifyPublished(controller: SocialHubController, uri: string, expected: SpaceManifestV1) {
  assert.equal(await readPointer(controller), uri);
  const remote = unwrap(await controller.syncEngine.getStorageDriver().getJson<SpaceManifestV1>(uri, undefined, { fresh: true }), 'read published manifest');
  assert.equal(unwrap(verifyManifestV2(remote), 'verify published manifest').level, 'verified-v2');
  assert.equal(remote.manifestSeq, expected.manifestSeq);
  assert.deepEqual(remote.items.map(({ id }) => id), expected.items.map(({ id }) => id));
}

async function post(controller: SocialHubController, bodyMarkdown: string) {
  return unwrap(await controller.publishShortPostAndBroadcast({ bodyMarkdown, mediaItems: [], tags: [], visibility: 'public' }), 'save local QA short post');
}

try {
  const account = DEVNET_TEST_ACCOUNTS[3].address;
  for (const controller of [a, b]) {
    const signer = unwrap(await (controller.adapter as HostSdkAdapter).connectDevTestAccount(account), 'connect test signer');
    assert.equal(signer.address, account);
  }
  assert.equal(await readPointer(a), undefined, 'QA subdomain must be unused');
  console.log(`Isolated Devnet fixture: ${dotName}`);
  const baseline = unwrap(await a.bindSubnameAndActivateSpace({ subLabel: label, driverType: 'r2', profile: { displayName: 'DotVerse QA', bio: 'Synthetic Devnet test', theme: 'serif-light', interests: [] } }), 'bind QA space');
  await verifyPublished(b, baseline.snapshot.manifestUri, baseline.snapshot.manifest);

  for (const strategy of ['merge', 'force-local'] as const) {
    const tip = strategy === 'merge' ? baseline.snapshot.manifestUri : await readPointer(a);
    assert(tip);
    const shared = unwrap(await b.syncEngine.getStorageDriver().getJson<SpaceManifestV1>(tip, undefined, { fresh: true }), 'hydrate device B from Devnet');
    unwrap(await b.syncEngine.hydrateLocalManifest(shared), 'hydrate independent local state');
    await markManifestSyncedOnChain(b.syncEngine, tip);
    const local = await post(a, `${strategy} QA from A`);
    const remote = await post(b, `${strategy} QA from B`);
    assert.equal(local.manifest.manifestSeq, remote.manifest.manifestSeq);
    const syncedB = unwrap(await b.syncPendingChangesToChain(), 'device B changes chain pointer');
    await verifyPublished(a, syncedB.manifestUri, syncedB.manifest);
    assert.notEqual(syncedB.manifestUri, tip);

    const pendingA = await a.getPendingChainSync();
    const blocked = await a.syncPendingChangesToChain();
    assert(!blocked.ok && blocked.error.code === 'VERSION_CONFLICT', blocked.ok ? 'unexpected overwrite' : blocked.error.message);
    assert.deepEqual(await a.getPendingChainSync(), pendingA);
    assert.equal(await readPointer(a), syncedB.manifestUri);
    const conflict = await a.checkRemoteManifestConflict();
    assert(conflict);
    assert.equal(conflict.remoteManifestUri, syncedB.manifestUri);
    const resolved = unwrap(await a.resolveRemoteManifestConflict(strategy, conflict), 'resolve conflict');
    const localIds = local.manifest.items.map(({ id }) => id);
    const remoteIds = remote.manifest.items.map(({ id }) => id);
    assert.deepEqual(new Set(resolved.manifest.items.map(({ id }) => id)), new Set(strategy === 'merge' ? [...localIds, ...remoteIds] : localIds));
    assert.equal(resolved.manifest.manifestSeq, (remote.manifest.manifestSeq ?? 0) + 1);
    const syncedA = unwrap(await a.syncPendingChangesToChain(), 'device A publishes resolution');
    await verifyPublished(b, syncedA.manifestUri, syncedA.manifest);
    console.log(`${strategy}: verified same-seq conflict, preserved pending work, signed resolution and independent on-chain readback (seq ${syncedA.manifest.manifestSeq})`);
  }
} finally {
  for (const client of clients) client.destroy();
}
