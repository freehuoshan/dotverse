import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Bytes, Option, decAnyMetadata, unifyMetadata } from '@polkadot-api/substrate-bindings';
import { createClient } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';

const [source, output, option] = process.argv.slice(2);
assert(source && output && [source, output].every((path) => resolve(path).startsWith('/tmp/opencode/')),
  'Usage: node scripts/qa-ppn-android-assets.mjs /tmp/opencode/<signed-stack> /tmp/opencode/<apk-assets> [--rpc-only-refresh]');
assert(option === undefined || option === '--rpc-only-refresh');
const [link, envelope, desktop] = await Promise.all(
  ['previewnet.link', 'previewnet.json', 'desktop-remote.json'].map((name) => readFile(join(source, name), 'utf8')),
);
const pointer = new URL(link.trim());
const signed = JSON.parse(envelope);
const key = pointer.searchParams.get('key');
assert.equal(pointer.protocol, 'polkadotapp:');
assert.equal(pointer.hostname, 'stack');
assert.equal(pointer.searchParams.get('url'), 'http://127.0.0.1:15180/descriptor.json');
assert.match(key ?? '', /^0x[0-9a-f]{64}$/);
assert.equal(signed.$v, 1);
assert.match(signed.signature, /^0x[0-9a-f]{128}$/);
const payload = Buffer.from(signed.payload, 'base64');
const publicKey = createPublicKey({
  key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(key.slice(2), 'hex').toString('base64url') }, format: 'jwk',
});
assert(verify(null, Buffer.concat([Buffer.from('trinity-stack/descriptor/v1'), payload]), publicKey,
  Buffer.from(signed.signature.slice(2), 'hex')), 'Invalid local stack signature');
const stack = JSON.parse(payload);
assert.equal(stack.id, 'previewnet');
assert.equal(stack.tld, 'testnet');
const response = await fetch('http://127.0.0.1:8090/.well-known/trinity-stack.json', { redirect: 'error', signal: AbortSignal.timeout(8000) });
assert(response.ok);
const current = await response.json();
const comparable = ({ sequence, chains, ...rest }) => ({
  ...rest,
  chains: chains.map(({ lightSpec, ...chain }) => chain),
});
if (option === '--rpc-only-refresh') {
  // The Android QA host uses RPC. Preserve its signing key across PPN restarts,
  // which may refresh the light-client bootnodes and the snapshot sequence.
  assert.deepEqual(comparable(stack), comparable(current), 'Signed stack RPC configuration differs from local PPN');
} else {
  assert.deepEqual(stack, current, 'Signed stack differs from the currently served local PPN descriptor');
}
const ids = { 'ppn-relay': 'preview-relay', 'ppn-asset-hub': 'preview-ah', 'ppn-people': 'preview-people',
  'ppn-bulletin': 'preview-bulletin', 'ppn-web3-storage': 'preview-web3-storage' };
const roles = { 'ppn-relay': ['Relay', 10000], 'ppn-asset-hub': ['AssetHub', 10020], 'ppn-people': ['People', 10010],
  'ppn-bulletin': ['Bulletin', 10030], 'ppn-web3-storage': ['Web3Storage', 10040] };
const catalog = JSON.parse(JSON.parse(desktop).chains_v2);
assert.equal(catalog.length, 5);
assert.equal(new Set(catalog.map(({ chainId }) => chainId)).size, 5);
const chains = await Promise.all(catalog.map(async (entry) => {
  assert(Object.hasOwn(roles, entry.chainId));
  const [role, port] = roles[entry.chainId];
  const hash = stack.chains.find((chain) => chain.role === role)?.genesisHash;
  assert.equal(hash, `0x${entry.genesisHash}`);
  const request = await fetch(`http://127.0.0.1:${port}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'chain_getBlockHash', params: [0] }),
  });
  assert.equal((await request.json()).result, hash, `Wrong RPC genesis for ${role}`);
  return {
    chainId: ids[entry.chainId], genesisHash: entry.genesisHash, name: entry.name, addressPrefix: entry.addressPrefix,
    assets: entry.assets, options: entry.options,
    ...(entry.parentId ? { parentId: ids['ppn-relay'] } : {}),
    nodes: [{ name: entry.name, url: `ws://127.0.0.1:${port}` }],
    ...(role === 'Bulletin' ? { externalApi: { hop: ['ws://127.0.0.1:8090/bulletin'] } } : {}),
  };
}));
const { registry, contentResolver, popController, popResolver } = stack.dotns;
for (const address of [registry, contentResolver, popController, popResolver]) assert.match(address, /^0x[0-9a-f]{40}$/i);
const idByRole = new Map(Object.entries(roles).map(([entry, [role]]) => [role, ids[entry]]));
const parachainIds = Object.fromEntries(stack.chains.filter((chain) => Number.isInteger(chain.paraId))
  .map((chain) => [idByRole.get(chain.role), chain.paraId]));
assert(Number.isInteger(stack.coinage?.instance));
// Android's catalog index 4 is not the runtime's Assets pallet ID.
const assetHub = createClient(getWsProvider('ws://127.0.0.1:10020'));
const pgasReadTimeout = setTimeout(() => assetHub.destroy(), 10_000);
let pgasAsset;
try {
  const api = assetHub.getUnsafeApi();
  const id = await api.constants.Pgas.PgasAssetId();
  assert(Number.isSafeInteger(id));
  const { hash } = await assetHub.getFinalizedBlock();
  const [asset, metadata] = await Promise.all([
    api.query.Assets.Asset.getValue(id, { at: hash }),
    api.query.Assets.Metadata.getValue(id, { at: hash }),
  ]);
  assert(asset, 'PGAS asset not present at finality; initialize it with Pgas.create_pgas_asset on the verified local Asset Hub');
  pgasAsset = {
    assetId: 4,
    symbol: Buffer.from(metadata.symbol).toString('utf8') || 'PGAS',
    precision: metadata.decimals,
    type: 'statemine',
    typeExtras: { assetId: String(id), palletName: 'Assets', isSufficient: asset.is_sufficient },
  };
} finally {
  clearTimeout(pgasReadTimeout);
  assetHub.destroy();
}
const hub = chains.find(({ chainId }) => chainId === 'preview-ah');
assert(!hub.assets.some(({ assetId }) => assetId === pgasAsset.assetId), 'Android PGAS catalog index collides with an existing asset');
hub.assets.push(pgasAsset);
const extensionVersions = {};
for (const [id, port, extension] of [['preview-people', 10010, 'AsResources'], ['preview-ah', 10020, 'AsPgas']]) {
  const response = await fetch(`http://127.0.0.1:${port}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'state_call', params: ['Metadata_metadata_at_version', '0x10000000'] }),
  });
  assert(response.ok);
  const { result } = await response.json();
  const metadata = Option(Bytes()).dec(result);
  assert(metadata, `No v16 metadata for ${id}`);
  const pipelines = unifyMetadata(decAnyMetadata(metadata)).extrinsic.signedExtensions;
  const matches = Object.entries(pipelines).filter(([, extensions]) => extensions.some((entry) => entry.identifier === extension));
  assert.equal(matches.length, 1, `Expected exactly one ${extension} pipeline for ${id}`);
  extensionVersions[id] = Number(matches[0][0]);
}
const config = {
  chains_v2: JSON.stringify(chains),
  dot_ns_config: JSON.stringify({ registryContractAddress: registry, resolverContractAddress: contentResolver,
    popControllerAddress: popController, popResolverAddress: popResolver }),
  identity_backend_url: 'http://127.0.0.1:8092',
  ipfs_gateway_url: 'http://127.0.0.1:8090/ipfs/',
  transaction_extension_versions: JSON.stringify(extensionVersions),
  coinage_instance_id: String(stack.coinage.instance),
  xcm_general_config: JSON.stringify({ chains: { parachainIds }, assets: {} }),
  cross_chain_transfers: JSON.stringify({ chains: [], customTeleports: [] }),
};
const assets = join(output, 'dotverse-ppn');
await mkdir(assets, { recursive: true });
await Promise.all([
  writeFile(join(assets, 'previewnet.link'), link),
  writeFile(join(assets, 'previewnet.json'), envelope),
  writeFile(join(assets, 'config.json'), `${JSON.stringify(config, null, 2)}\n`),
]);
console.log(`Verified signature and ${chains.length} live local genesis hashes; wrote ${assets}`, { extensionVersions, pgasAsset });
