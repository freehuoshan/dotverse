import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { test as base, createDeviceTestHostFixture } from '../device-test.mjs';
import { createClient, Enum } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';
import { createDevSigner, submitAndWatch } from '@parity/product-sdk-tx';
import { ss58ToH160 } from '@parity/product-sdk-address';
import { createPublicClient, http } from 'viem';
import artifact from '../../../contracts/space-registry/artifacts/SpaceRegistry.json' with { type: 'json' };

const registry = process.env.DOTVERSE_PPN_REGISTRY;
if (!registry) {
  base.skip('PPN circle UI integration (set DOTVERSE_PPN_REGISTRY to opt in)', () => {});
} else {
  await run(registry);
}

async function run(localRegistry) {
  assert.match(localRegistry, /^0x[0-9a-f]{40}$/i);
  const res = await fetch('http://127.0.0.1:8090/.well-known/trinity-stack.json', { signal: AbortSignal.timeout(5000) });
  assert(res.ok, 'Expected the PPN stack descriptor');
  const stack = await res.json();
  assert.equal(stack.id, 'previewnet');
  assert.equal(stack.tld, 'testnet');
  const endpoints = [['AssetHub', 'asset-hub', 'Asset Hub Local', 10020], ['People', 'people', 'Individuality Local', 10010], ['Bulletin', 'bulletin', 'Bulletin Local', 10030]];
  const networks = await Promise.all(endpoints.map(async ([role, slug, chainName, port]) => {
    const genesisHash = stack.chains.find((chain) => chain.role === role)?.genesisHash;
    assert.match(genesisHash, /^0x[0-9a-f]{64}$/i);
    const check = await fetch(`http://127.0.0.1:${port}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(4000),
      body: JSON.stringify([{ id: 1, jsonrpc: '2.0', method: 'system_chain' }, { id: 2, jsonrpc: '2.0', method: 'chain_getBlockHash', params: [0] }]),
    });
    const answers = await check.json();
    assert.equal(answers.find(({ id }) => id === 1)?.result, chainName);
    assert.equal(answers.find(({ id }) => id === 2)?.result, genesisHash);
    return { id: `previewnet-${slug}`, genesisHash, rpcUrl: `ws://127.0.0.1:${port}` };
  }));
  const query = new URLSearchParams({ registry: localRegistry, genesis: networks[0].genesisHash });
  const test = base.extend(createDeviceTestHostFixture({
    productUrl: `http://127.0.0.1:5178/scratch/host-e2e/ppn-fixture.html?${query}`,
    productId: 'dotversehub30.testnet', networks, runtimeConfig: { networkSuffix: 'testnet' },
  }));

  test('DotVerse circle directory reads the deployed contract through TrUAPI and PPN', async ({ testHost }) => {
    const product = testHost.productFrame();
    await product.getByRole('tab', { name: /^社群/ }).click();
    const seeded = product.locator('.circle-item').filter({ hasText: 'PPN QA circle' });
    await expect(seeded).toBeInViewport();
    await expect(seeded.getByText('PoP', { exact: true })).toBeVisible();
    await seeded.click();
    await expect(product.getByRole('heading', { name: 'PPN QA circle' })).toBeInViewport();
    expect((await testHost.getSentRpc()).map(JSON.parse).some(({ method, params }) =>
      method === 'chainHead_v1_call' && params.includes('ReviveApi_call'))).toBe(true);
  });

  test('creating a circle in DotVerse signs in the WASM host and finalizes on local Asset Hub', async ({ testHost }) => {
    test.setTimeout(120_000);
    testHost.page.on('console', (message) => { if (message.text().startsWith('[PPN QA]')) console.log(message.text()); });
    const address = await testHost.getProductAccountAddress();
    assert(address, 'Expected a signed-in product account');
    await fundProductAccount(networks[0].rpcUrl, address);
    const product = testHost.productFrame();
    await product.getByRole('tab', { name: /^社群/ }).click();
    await product.getByRole('button', { name: /新建社群/ }).click();
    const name = `Host PPN ${Date.now().toString(36)}`;
    await product.locator('.create-circle-box input').first().fill(name);
    await product.locator('.create-circle-box input[type=checkbox]').uncheck();
    await product.locator('.create-circle-box button[type=submit]').click();
    const outcome = product.locator('.alert-ok').filter({ hasText: name })
      .or(product.locator('.alert-warn').filter({ hasText: /创建失败/ }));
    await expect(outcome).toBeInViewport({ timeout: 55_000 });
    await expect(outcome).toHaveText(new RegExp(name));
    const signed = await testHost.getSigningLog();
    expect(signed.some(({ type }) => type === 'createTransaction')).toBe(true);

    // Independently verify the resulting record without the browser or its Host bridge.
    const evm = createPublicClient({ transport: http('http://127.0.0.1:8545', { timeout: 5000 }) });
    const list = await evm.readContract({ address: localRegistry, abi: artifact.abi, functionName: 'listCircles', args: [0n, 100n] });
    const record = list.find((entry) => entry.name === name);
    expect(record?.creator.toLowerCase()).toBe(ss58ToH160(address).toLowerCase());
    expect(record?.requirePoP).toBe(false);
    console.log(`PPN final readback: ${record.circleId} created by ${record.creator}`);
  });
}

async function fundProductAccount(rpcUrl, address) {
  const client = createClient(getWsProvider(rpcUrl));
  try {
    const api = client.getUnsafeApi();
    const account = await api.query.System.Account.getValue(address);
    if (account.data.free >= 10_000_000_000n) return;
    const tx = api.tx.Balances.transfer_keep_alive({ dest: Enum('Id', address), value: 100_000_000_000n });
    const result = await submitAndWatch(tx, createDevSigner('Alice'), { waitFor: 'finalized', timeoutMs: 45_000 });
    assert(result.ok, result.ok ? '' : result.error.message);
  } finally { client.destroy(); }
}
