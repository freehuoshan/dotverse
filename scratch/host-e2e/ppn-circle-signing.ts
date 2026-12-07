import { appErr, type AppError, type Result } from '@research/shared-types';
import { requestPermission } from '@parity/product-sdk-host';
import { SignerManager } from '@parity/product-sdk-signer';
import { submitAndWatch } from '@parity/product-sdk-tx';
import type { PolkadotClient } from 'polkadot-api';
import { encodeFunctionData, hexToBytes } from 'viem';
import { createDualVersionHostSigner } from '../../packages/sdk-adapter/src/truapi-v1-compat.js';
import artifact from '../../contracts/space-registry/artifacts/SpaceRegistry.json';

// The browser signs through the WASM host; localhost transport is configured by the spec.
export async function createPpnCircle(
  client: PolkadotClient, registry: `0x${string}`, name: string, topicTag: string, maxMembers: number,
): Promise<Result<void, AppError>> {
  const productId = 'dotversehub30.testnet';
  const signerManager = new SignerManager({ dappName: productId });
  try {
    console.info('[PPN QA] resolving product signer');
    const connected = await signerManager.connect('host');
    if (!connected.ok) return appErr('HOST_UNAVAILABLE', connected.error.message);
    const found = await signerManager.getProductAccount(productId, 0);
    if (!found.ok) return appErr('HOST_UNAVAILABLE', found.error.message);
    const account = found.value;
    console.info('[PPN QA] requesting ChainSubmit');
    const signer = createDualVersionHostSigner(account.publicKey, productId, (data) => account.getSigner().signBytes(data));
    const permission = await requestPermission({ tag: 'ChainSubmit', value: undefined });
    if (!permission.ok || !permission.value) return appErr('PERMISSION_DENIED_BY_USER', 'Chain submission permission was not granted');
    const api = client.getUnsafeApi();
    console.info('[PPN QA] estimating createCircle');
    const data = hexToBytes(encodeFunctionData({ abi: artifact.abi, functionName: 'createCircle', args: [name, topicTag, false, maxMembers] }));
    const estimate = await api.apis.ReviveApi.call(account.address, registry, 0n, undefined, undefined, data, { at: 'best' });
    if (!estimate.result.success || (estimate.result.value.flags & 1) !== 0) {
      return appErr('CONTRACT_CALL_FAILED', 'PPN createCircle dry run failed');
    }
    const charge = estimate.storage_deposit.type === 'Charge' ? estimate.storage_deposit.value : 0n;
    const tx = api.tx.Revive.call({
      dest: registry, value: 0n, data,
      weight_limit: { ref_time: estimate.weight_required.ref_time * 2n, proof_size: estimate.weight_required.proof_size * 2n },
      storage_deposit_limit: charge * 2n,
    });
    const result = await submitAndWatch(tx, signer, { waitFor: 'finalized', timeoutMs: 45_000, onStatus: (status) => console.info('[PPN QA]', status) });
    if (!result.ok) console.warn('[PPN QA]', result.error.message);
    return result.ok ? { ok: true, value: undefined } : appErr('CONTRACT_CALL_FAILED', result.error.message);
  } catch (cause) {
    return appErr('CONTRACT_CALL_FAILED', cause instanceof Error ? cause.message : String(cause), cause);
  } finally {
    signerManager.destroy();
  }
}
