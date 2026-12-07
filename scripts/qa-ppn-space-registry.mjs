#!/usr/bin/env node
import assert from 'node:assert/strict';
import { BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, defineChain, http, keccak256, toHex, zeroAddress } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import artifact from '../contracts/space-registry/artifacts/SpaceRegistry.json' with { type: 'json' };

assert(process.argv.includes('--write-local'), 'Pass --write-local to deploy a fixture on PPN');
const ethRpc = 'http://127.0.0.1:8545';
const res = await fetch('http://127.0.0.1:10020', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'system_chain', params: [] }),
});
assert.equal((await res.json()).result, 'Asset Hub Local');
const stack = await fetch('http://127.0.0.1:8090/.well-known/trinity-stack.json', { signal: AbortSignal.timeout(5000) });
const profile = await stack.json();
assert.equal(profile.id, 'previewnet');
assert.equal(profile.tld, 'testnet');
const chain = defineChain({
  id: 420420417, name: 'PPN Asset Hub Local', nativeCurrency: { name: 'Paseo', symbol: 'PAS', decimals: 18 },
  rpcUrls: { default: { http: [ethRpc] } },
});
// PPN funds this public Hardhat fixture address at genesis. Never use it outside PPN.
const fixtureMnemonic = 'test test test test test test test test test test test junk';
const account = mnemonicToAccount(fixtureMnemonic);
const publicClient = createPublicClient({ chain, transport: http(ethRpc, { timeout: 10_000, retryCount: 0 }) });
const wallet = createWalletClient({ chain, account, transport: http(ethRpc, { timeout: 10_000, retryCount: 0 }) });
assert.equal(await publicClient.getChainId(), chain.id);
assert((await publicClient.getBalance({ address: account.address })) > 0n, 'PPN genesis fixture account is unfunded');

async function receipt(hash) {
  const result = await publicClient.waitForTransactionReceipt({ hash, timeout: 75_000, pollingInterval: 1500 });
  assert.equal(result.status, 'success', `Transaction ${hash} reverted`);
  return result;
}

const { abi, bytecode } = artifact;
const deploy = await receipt(await wallet.deployContract({ abi, bytecode, args: [account.address, zeroAddress, zeroAddress, ''] }));
assert(deploy.contractAddress, 'Deployment receipt has no address');
const contract = { address: deploy.contractAddress, abi };
console.log('SpaceRegistry deployed', deploy.contractAddress, 'at block', String(deploy.blockNumber));
const name = 'qa.dotversehub30.testnet';
const node = keccak256(toHex(name));
const bloom = `0x${'00'.repeat(32)}`;
const manifestUri = 'https://pub-demo.r2.dev/ppn-qa/manifest.json';

await receipt(await wallet.writeContract({ ...contract, functionName: 'updateSpaceWithName', args: [node, name, manifestUri, bloom] }));
const record = await publicClient.readContract({ ...contract, functionName: 'getSpaceRecord', args: [node] });
assert.equal(record.dotName, name);
assert.equal(record.manifestUri, manifestUri);
assert.equal(record.owner.toLowerCase(), account.address.toLowerCase());
const nextUri = `${manifestUri}?version=2`;
await receipt(await wallet.writeContract({ ...contract, functionName: 'updateSpacePointer', args: [node, nextUri, bloom] }));
const [updated] = await publicClient.readContract({ ...contract, functionName: 'listSpaces', args: [0n, 1n] });
assert.equal(updated.manifestUri, nextUri);
assert.equal(updated.dotName, name);

await receipt(await wallet.writeContract({ ...contract, functionName: 'createCircle', args: ['PPN QA circle', 'testing', true, 10] }));
const [circle] = await publicClient.readContract({ ...contract, functionName: 'listCircles', args: [0n, 1n] });
assert.equal(circle.name, 'PPN QA circle');
assert.equal(circle.requirePoP, true);
assert.equal(circle.memberCount, 1);

const member = mnemonicToAccount(fixtureMnemonic, { addressIndex: 1 });
const outsider = mnemonicToAccount(fixtureMnemonic, { addressIndex: 2 });
const memberWallet = createWalletClient({ chain, account: member, transport: http(ethRpc, { timeout: 10_000, retryCount: 0 }) });
if ((await publicClient.getBalance({ address: member.address })) < 10n ** 18n) {
  await receipt(await wallet.sendTransaction({ to: member.address, value: 10n ** 19n }));
}

async function expectRevert(caller, functionName, args, reason) {
  await assert.rejects(publicClient.simulateContract({ ...contract, account: caller, functionName, args }), (error) => {
    const revert = error instanceof BaseError && error.walk((cause) => cause instanceof ContractFunctionRevertedError);
    assert(revert instanceof ContractFunctionRevertedError, String(error));
    assert.equal(revert.data?.errorName, reason);
    return true;
  });
}

await expectRevert(member, 'joinCircle', [circle.circleId], 'ProofOfPersonhoodRequired');
assert.equal(await publicClient.readContract({ ...contract, functionName: 'circleMembers', args: [circle.circleId, member.address] }), false);
await receipt(await wallet.writeContract({ ...contract, functionName: 'createCircle', args: ['PPN open seats', 'testing', false, 2] }));
const [openCircle] = await publicClient.readContract({ ...contract, functionName: 'listCircles', args: [1n, 1n] });
await receipt(await memberWallet.writeContract({ ...contract, functionName: 'joinCircle', args: [openCircle.circleId] }));
assert.equal(await publicClient.readContract({ ...contract, functionName: 'circleMembers', args: [openCircle.circleId, member.address] }), true);
const [joined] = await publicClient.readContract({ ...contract, functionName: 'listCircles', args: [1n, 1n] });
assert.equal(joined.memberCount, 2);
await expectRevert(member, 'joinCircle', [openCircle.circleId], 'AlreadyCircleMember');
await expectRevert(outsider, 'joinCircle', [openCircle.circleId], 'CircleFull');
console.log('SpaceRegistry fixture passed: pointer creation, replacement, pagination, circle creation/join, and PoP/duplicate/capacity rejections');
