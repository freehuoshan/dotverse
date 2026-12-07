import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import solc from 'solc';
import { createPublicClient, createWalletClient, defineChain, encodeFunctionData, http, namehash, parseAbi, zeroAddress } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { createClient } from 'polkadot-api';
import { createDevSigner } from '@parity/product-sdk-tx';
import { getWsProvider } from 'polkadot-api/ws';
import spaceRegistry from '../contracts/space-registry/artifacts/SpaceRegistry.json' with { type: 'json' };

const [action, label = 'androidqa'] = process.argv.slice(2);
assert(['--read-local', '--deploy-local', '--wire-pocket-local'].includes(action) && /^[a-z0-9]{3,32}$/.test(label));
const parent = 'dotversehub30.testnet';
const genesis = '0x3a929268dc116d0c804f834a44e6e7aa6f332af55bcd80be2a81fbc1c9eea291';
async function rpc(method, params) {
  const response = await fetch('http://127.0.0.1:10020', {
    method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  assert(response.ok);
  const reply = await response.json();
  assert(!reply.error);
  return reply.result;
}
assert.equal(await rpc('chain_getBlockHash', [0]), genesis);
const stack = await (await fetch('http://127.0.0.1:8090/.well-known/trinity-stack.json', {
  redirect: 'error', signal: AbortSignal.timeout(5000),
})).json();
assert.equal(stack.tld, 'testnet');
assert.equal(stack.chains.find(({ role }) => role === 'AssetHub')?.genesisHash, genesis);
const chain = defineChain({ id: 420420417, name: 'PPN Asset Hub Local', nativeCurrency: { name: 'PAS', symbol: 'PAS', decimals: 18 },
  rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } } });
const transport = () => http(undefined, { timeout: 5000, retryCount: 0 });
const client = createPublicClient({ chain, transport: transport() });
assert.equal(await client.getChainId(), chain.id);
const parentNode = namehash(parent);
const registry = { address: stack.dotns.registry, abi: parseAbi(['function owner(bytes32) view returns (address)',
  'function resolver(bytes32) view returns (address)', 'function isAuthorised(bytes32,address) view returns (bool)']) };
if (action === '--deploy-local') {
  assert.notEqual(await client.readContract({ ...registry, functionName: 'owner', args: [parentNode] }), zeroAddress);
  const name = 'LocalSubnameRegistrar';
  const source = await readFile(new URL(`../scratch/qa-ppn-subnames/${name}.sol`, import.meta.url), 'utf8');
  const output = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { [name]: { content: source } },
    settings: { evmVersion: 'cancun', optimizer: { enabled: true }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  })));
  assert(!output.errors?.some(({ severity }) => severity === 'error'), JSON.stringify(output.errors));
  const compiled = output.contracts[name][name];
  // Public fixture, funded by this PPN genesis. Do not use outside this chain.
  const account = mnemonicToAccount('test test test test test test test test test test test junk');
  const wallet = createWalletClient({ account, chain, transport: transport() });
  const tx = await wallet.deployContract({ abi: compiled.abi, bytecode: `0x${compiled.evm.bytecode.object}`,
    args: [stack.dotns.registry, parentNode, stack.dotns.contentResolver] });
  const receipt = await client.waitForTransactionReceipt({ hash: tx, timeout: 45_000 });
  assert(receipt.status === 'success' && receipt.contractAddress);
  console.log(JSON.stringify({ registrar: receipt.contractAddress, tx, block: Number(receipt.blockNumber), parent }));
} else if (action === '--wire-pocket-local') {
  const p = createClient(getWsProvider('ws://127.0.0.1:10020'));
  try {
    const abi = parseAbi(['function setResolver(bytes32 node,address newResolver)']);
    const api = p.getUnsafeApi();
    const calls = [];
    for (const name of [parent, `app.${parent}`, `worker.${parent}`]) {
      const node = namehash(name);
      const owner = await client.readContract({ ...registry, functionName: 'owner', args: [node] });
      assert.equal(owner.toLowerCase(), '0x9621dde636de098b43efb0fa9b61facfe328f99d');
      const current = await client.readContract({ ...registry, functionName: 'resolver', args: [node] });
      if (current.toLowerCase() === stack.dotns.contentResolver.toLowerCase()) continue;
      const data = encodeFunctionData({ abi, functionName: 'setResolver', args: [node, stack.dotns.contentResolver] });
      calls.push(api.tx.Revive.call({ dest: stack.dotns.registry, value: 0n,
        weight_limit: { ref_time: 25_000_000_000n, proof_size: 500_000n }, storage_deposit_limit: 5_000_000_000n,
        data: Buffer.from(data.slice(2), 'hex') }).decodedCall);
    }
    if (calls.length) {
      const signer = createDevSigner('Alice');
      const result = await api.tx.Utility.batch_all({ calls }).createAndSubmit(signer, { mortality: { mortal: true, period: 64 } });
      assert(result.ok, JSON.stringify(result.dispatchError));
      console.log(JSON.stringify({ block: result.block.number, tx: result.txHash, resolversUpdated: calls.length }));
    }
  } finally { p.destroy(); }
} else {
  const node = namehash(`${label}.${parent}`);
  const hash = await rpc('chain_getFinalizedHead', []);
  const blockNumber = BigInt((await rpc('chain_getHeader', [hash])).number);
  const read = (functionName, args) => client.readContract({ ...registry, functionName, args, blockNumber });
  const [parentOwner, owner, resolver, space] = await Promise.all([
    read('owner', [parentNode]), read('owner', [node]), read('resolver', [node]),
    client.readContract({ address: '0xdc64a140aa3e981100a9beca4e685f962f0cf6c9', abi: spaceRegistry.abi,
      functionName: 'getSpaceRecord', args: [node], blockNumber }),
  ]);
  const contenthash = resolver === zeroAddress ? '0x' : await client.readContract({ address: resolver,
    abi: parseAbi(['function contenthash(bytes32) view returns (bytes)']), functionName: 'contenthash', args: [node], blockNumber });
  console.log(JSON.stringify({ block: Number(blockNumber), hash, name: `${label}.${parent}`, node,
    parentOwner, owner, resolver, contenthash, spaceName: space.dotName, manifestUri: space.manifestUri }));
}
