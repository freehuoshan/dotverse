#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const [directory, mode] = process.argv.slice(2);
assert(directory && resolve(directory).startsWith('/tmp/opencode/'),
  'Usage: node scripts/qa-ppn-native-config.mjs /tmp/opencode/<output> [--serve]');
assert(!mode || mode === '--serve');
const dashboard = 'http://127.0.0.1:8090';
const endpoint = 'http://127.0.0.1:15180/descriptor.json';
const expected = [
  ['Relay', 'Paseo Local', 'ppn-relay', 10000],
  ['AssetHub', 'Asset Hub Local', 'ppn-asset-hub', 10020],
  ['People', 'Individuality Local', 'ppn-people', 10010],
  ['Bulletin', 'Bulletin Local', 'ppn-bulletin', 10030],
  ['Web3Storage', 'Web3 Storage Local', 'ppn-web3-storage', 10040],
];
const fetchLocal = async (url, init) => {
  const target = new URL(url);
  assert.equal(target.hostname, '127.0.0.1');
  const response = await fetch(target, { ...init, redirect: 'error', signal: AbortSignal.timeout(12_000) });
  assert(response.ok, `${target} returned HTTP ${response.status}`);
  return response;
};
const descriptor = await (await fetchLocal(`${dashboard}/.well-known/trinity-stack.json`)).json();
assert.equal(descriptor.$v, 1);
assert.equal(descriptor.id, 'previewnet');
assert.equal(descriptor.tld, 'testnet');
assert.equal(descriptor.chains.length, expected.length);
const relayHash = descriptor.chains.find(({ role }) => role === 'Relay')?.genesisHash;
const catalog = await Promise.all(expected.map(async ([role, name, chainId, port]) => {
  const chain = descriptor.chains.find((entry) => entry.role === role);
  assert.match(chain?.genesisHash ?? '', /^0x[0-9a-f]{64}$/);
  const batch = [
    { id: 1, jsonrpc: '2.0', method: 'system_chain', params: [] },
    { id: 2, jsonrpc: '2.0', method: 'chain_getBlockHash', params: [0] },
    { id: 3, jsonrpc: '2.0', method: 'system_properties', params: [] },
  ];
  const readings = await (await fetchLocal(`http://127.0.0.1:${port}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(batch),
  })).json();
  const result = (id) => readings.find((reading) => reading.id === id)?.result;
  assert.equal(result(1), name);
  assert.equal(result(2), chain.genesisHash);
  for (const spec of [chain.lightSpec, chain.fullSpec].filter(Boolean)) {
    const bytes = Buffer.from(await (await fetchLocal(spec.url)).arrayBuffer());
    assert.equal(`0x${createHash('sha256').update(bytes).digest('hex')}`, spec.sha256, `${name} spec digest`);
  }
  assert((chain.rpc ?? []).every((url) => new URL(url).hostname === '127.0.0.1'));
  const properties = result(3);
  return {
    chainId, name, genesisHash: chain.genesisHash.slice(2),
    addressPrefix: properties.ss58Format ?? 42,
    nodes: [{ url: `ws://127.0.0.1:${port}`, name }], options: ['testnet'],
    assets: [{ assetId: 0, symbol: properties.tokenSymbol ?? 'PAS', precision: properties.tokenDecimals ?? 10, type: 'native' }],
    ...(role === 'Relay' ? {} : { parentId: relayHash }),
    ...(role === 'Bulletin' ? { externalApi: { hop: [`ws://127.0.0.1:${port}`] } } : {}),
  };
}));
for (const { urls } of descriptor.services) {
  for (const url of urls) {
    if (/^stun:127\.0\.0\.1:\d+$/.test(url)) continue;
    const parsed = new URL(url);
    assert(['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol));
    assert.equal(parsed.hostname, '127.0.0.1', 'Expected a local PPN service');
    assert(!parsed.username && !parsed.password);
  }
}
const payload = Buffer.from(JSON.stringify(descriptor));
const key = generateKeyPairSync('ed25519');
const publicKey = key.publicKey.export({ format: 'jwk' }).x;
const message = Buffer.concat([Buffer.from('trinity-stack/descriptor/v1'), payload]);
const signature = sign(null, message, key.privateKey);
assert(verify(null, message, key.publicKey, signature));
const envelope = { $v: 1, payload: payload.toString('base64'), signature: `0x${signature.toString('hex')}` };
const link = `polkadotapp://stack?${new URLSearchParams({ key: `0x${Buffer.from(publicKey, 'base64url').toString('hex')}`, url: endpoint })}`;
const remoteConfig = {
  chains_v2: JSON.stringify(catalog),
  dot_ns_config: JSON.stringify({ registryContractAddress: descriptor.dotns.registry, resolverContractAddress: descriptor.dotns.contentResolver }),
  ipfs_gateway_url: `${dashboard}/ipfs/`,
  identity_backend_url: 'http://127.0.0.1:8092',
};
const environments = {
  default: 'ppn-local', channels: {
    'ppn-local': {
      name: 'DotVerse Local PPN', stack: 'previewnet', hostChatNetwork: 'paseo', iosBundleId: 'dev.dotverse.ppn',
      digitalDollarAsset: { assetId: 1, symbol: 'tUSD', precision: 6, palletName: 'Assets' },
      roles: { people: 'ppn-people', bulletin: 'ppn-bulletin', assetHub: 'ppn-asset-hub' },
    },
  },
};
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
await mkdir(directory, { recursive: true });
await Promise.all(Object.entries({
  'previewnet.json': json(envelope), 'previewnet.link': `${link}\n`,
  'desktop-remote.json': json(remoteConfig), 'desktop-environments.json': json(environments),
}).map(([name, contents]) => writeFile(resolve(directory, name), contents)));
console.log(JSON.stringify({ directory: resolve(directory), endpoint, chainCount: catalog.length, link }));
if (mode === '--serve') {
  createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/descriptor.json') return response.writeHead(404).end();
    return response.writeHead(200, { 'content-type': 'application/json' }).end(json(envelope));
  }).listen(15180, '127.0.0.1');
}
