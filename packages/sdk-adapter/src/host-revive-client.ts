import { appErr, ok, type AppError, type Result } from '@research/shared-types';
import { createChainClient } from '@parity/product-sdk-chain-client';
import { devnet_asset_hub } from '@parity/product-sdk-descriptors/devnet-asset-hub';
import { QUERY_FALLBACK_ORIGIN } from '@parity/product-sdk-contracts';
import { isInsideContainerSync, requestPermission } from '@parity/product-sdk-host';
import { ss58ToH160 } from '@parity/product-sdk-address';
import { submitAndWatch, type TxResult } from '@parity/product-sdk-tx';
import type { CommonSignerTxCreator } from '@polkadot-api/signers-common';
import type { PolkadotClient, TypedApi } from 'polkadot-api';
import { decodeFunctionResult, encodeFunctionData, type Abi } from 'viem';
import { ensureDevnetAccountFunded } from './devnet-faucet.js';
import { bytesToHex, hexToBytes } from './dotns-utils.js';
import { clearLastHostSigningError, getLastHostSigningError, getLastHostSigningTrace } from './truapi-v1-compat.js';

export type AssetHubTypedApi = TypedApi<typeof devnet_asset_hub>;

export interface PreparedReviveCallSpec {
  readonly contractAddress: `0x${string}`;
  readonly abi: Abi;
  readonly functionName: string;
  readonly args: readonly unknown[];
  readonly value?: bigint;
  readonly independentEstimate?: boolean;
}

/**
 * Shared Polkadot Asset Hub (`pallet-revive`) client routed exclusively through
 * `@parity/product-sdk-chain-client` (`TrUAPI` Host provider) inside Host containers,
 * or an injected `PolkadotClient` in automated E2E verification scripts.
 */
export class HostReviveClient {
  private readonly injectedClient: PolkadotClient | undefined;
  private rawClient: PolkadotClient | null = null;
  private apiPromise: Promise<AssetHubTypedApi> | null = null;
  private readonly mappedCache = new Set<string>();

  constructor(injectedClient?: PolkadotClient) {
    this.injectedClient = injectedClient;
  }

  async getApi(): Promise<Result<AssetHubTypedApi, AppError>> {
    try {
      if (!this.apiPromise) {
        this.apiPromise = (async () => {
          if (this.injectedClient) {
            this.rawClient = this.injectedClient;
            return this.injectedClient.getTypedApi(devnet_asset_hub);
          }
          const chainClient = await createChainClient({ chains: { assetHub: devnet_asset_hub } });
          this.rawClient = chainClient.raw.assetHub;
          return chainClient.assetHub;
        })();
      }
      return ok(await this.apiPromise);
    } catch (cause) {
      this.apiPromise = null;
      return appErr('HOST_UNAVAILABLE', `Unable to connect to Polkadot Asset Hub via Host provider: ${cause instanceof Error ? cause.message : String(cause)}`, cause);
    }
  }

  async queryContract<T>(
    contractAddress: `0x${string}`,
    abi: Abi,
    functionName: string,
    args: readonly unknown[] = [],
    originSs58?: string
  ): Promise<Result<T, AppError>> {
    const apiRes = await this.getApi();
    if (!apiRes.ok) return apiRes;
    try {
      const dataHex = encodeFunctionData({ abi, functionName, args });
      const caller = originSs58 ?? QUERY_FALLBACK_ORIGIN;
      const dry = await apiRes.value.apis.ReviveApi.call(
        caller,
        contractAddress,
        0n,
        undefined,
        undefined,
        hexToBytes(dataHex.slice(2)),
        { at: 'best' }
      );
      if (!dry.result.success) return appErr('CONTRACT_CALL_FAILED', `Contract view ${functionName} failed on dry-run`, dry.result.value);
      if ((dry.result.value.flags & 1) !== 0) return appErr('CONTRACT_CALL_FAILED', `Contract view ${functionName} reverted`);
      if (dry.result.value.data.length === 0) return appErr('CONTRACT_CALL_FAILED', `Contract view ${functionName} returned empty data (0x)`);
      const decoded = decodeFunctionResult({
        abi,
        functionName,
        data: `0x${bytesToHex(dry.result.value.data)}`,
      });
      return ok(decoded as T);
    } catch (cause) {
      return appErr(
        'CONTRACT_CALL_FAILED',
        `Contract query ${functionName} threw: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
        cause
      );
    }
  }

  private async prepareAccountForRevive(
    ss58: string
  ): Promise<Result<boolean, AppError>> {
    const apiRes = await this.getApi();
    if (!apiRes.ok) return apiRes;
    try {
      await ensureDevnetAccountFunded(apiRes.value, ss58);
      if (this.mappedCache.has(ss58)) return ok(false);
      const h160 = ss58ToH160(ss58);
      const existing = await apiRes.value.query.Revive.OriginalAccount.getValue(h160, {
        at: 'best',
      });
      if (existing) {
        this.mappedCache.add(ss58);
        return ok(false);
      }
      return ok(true);
    } catch (cause) {
      return appErr(
        'CONTRACT_CALL_FAILED',
        `Account mapping check failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        cause
      );
    }
  }

  async submitBatchedCalls(
    specs: readonly PreparedReviveCallSpec[],
    callerSs58: string,
    signer: CommonSignerTxCreator
  ): Promise<Result<TxResult, AppError>> {
    if (specs.length === 0) {
      return appErr('CONTRACT_CALL_FAILED', 'Empty contract call batch');
    }
    const apiRes = await this.getApi();
    if (!apiRes.ok) return apiRes;
    const prepRes = await this.prepareAccountForRevive(callerSs58);
    if (!prepRes.ok) return prepRes;
    const needsInlineMap = prepRes.value;

    const api = apiRes.value;
    try {
      const encodedSpecs = specs.map((s) => ({
        ...s,
        value: s.value ?? 0n,
        dataBytes: hexToBytes(
          encodeFunctionData({
            abi: s.abi,
            functionName: s.functionName,
            args: s.args,
          }).slice(2)
        ),
      }));

      const perCallLimits: {
        refTime: bigint;
        proofSize: bigint;
        storageDeposit: bigint;
      }[] = [];

      for (let i = 0; i < encodedSpecs.length; i++) {
        const spec = encodedSpecs[i];
        if (!spec) continue;
        if (i > 0 && spec.independentEstimate === false) {
          perCallLimits.push({
            refTime: 20_000_000_000n,
            proofSize: 420_000n,
            storageDeposit: 5_000_000_000n,
          });
          continue;
        }

        const est = await api.apis.ReviveApi.call(
          callerSs58,
          spec.contractAddress,
          spec.value,
          undefined,
          undefined,
          spec.dataBytes,
          { at: 'best' }
        );
        if (!est.result.success || (est.result.value.flags & 1) !== 0) {
          const detail = !est.result.success
            ? JSON.stringify(est.result.value, (_, v) =>
                typeof v === 'bigint' ? v.toString() : v
              )
            : `flags=${est.result.value.flags}`;
          return appErr(
            'CONTRACT_CALL_FAILED',
            `Pre-flight dry-run reverted on ${spec.functionName}: ${detail}`,
            est.result
          );
        }
        const bufferedRef = (est.weight_required.ref_time * 140n) / 100n + 2_000_000_000n;
        const bufferedProof = (est.weight_required.proof_size * 135n) / 100n + 25_000n;
        const dep = est.storage_deposit.type === 'Charge' ? est.storage_deposit.value : 0n;
        const bufferedDep = (dep * 150n) / 100n + 5_000_000_000n;
        perCallLimits.push({
          refTime: bufferedRef,
          proofSize: bufferedProof,
          storageDeposit: bufferedDep,
        });
      }

      const innerTxs = encodedSpecs.map((s, idx) => {
        const lim = perCallLimits[idx] ?? {
          refTime: 25_000_000_000n,
          proofSize: 420_000n,
          storageDeposit: 5_000_000_000n,
        };
        return api.tx.Revive.call({
          dest: s.contractAddress,
          value: s.value,
          weight_limit: { ref_time: lim.refTime, proof_size: lim.proofSize },
          storage_deposit_limit: lim.storageDeposit,
          data: s.dataBytes,
        });
      });

      const batchCalls = needsInlineMap
        ? [api.tx.Revive.map_account().decodedCall, ...innerTxs.map((t) => t.decodedCall)]
        : innerTxs.map((t) => t.decodedCall);

      const outerTx =
        !needsInlineMap && innerTxs.length === 1 && innerTxs[0]
          ? innerTxs[0]
          : api.tx.Utility.batch_all({ calls: batchCalls });

      if (isInsideContainerSync()) {
        await requestPermission({ tag: 'ChainSubmit', value: undefined }).catch(() => null);
      }
      clearLastHostSigningError();
      const preAcc = await api.query.System.Account.getValue(callerSs58, { at: 'best' }).catch(() => null);
      const preNonce = preAcc?.nonce ?? null;
      let txStage: 'awaiting-signature' | 'signed-validating' | 'broadcasting' | 'in-block' = 'awaiting-signature';
      let directKickSent = false;
      let stopPoll = false;

      const nonceWatcher: Promise<Result<TxResult, AppError>> = new Promise((resolve) => {
        const tick = async () => {
          if (stopPoll) return;
          const tr = getLastHostSigningTrace();
          const signed = txStage !== 'awaiting-signature' || tr.resolvedAt !== null;
          if (!directKickSent && tr.txHex && tr.resolvedAt && txStage !== 'broadcasting' && txStage !== 'in-block' && Date.now() - tr.resolvedAt > 10_000) {
            directKickSent = true;
            void this.rawClient?._request('transaction_v1_broadcast', [tr.txHex]).catch(() => null);
          }
          if (signed && preNonce !== null) {
            const cur = await api.query.System.Account.getValue(callerSs58, { at: 'best' }).catch(() => null);
            if (cur && cur.nonce > preNonce) {
              stopPoll = true;
              resolve(ok({ txHash: `nonce:${cur.nonce}`, ok: true, block: { hash: '0x', number: 0, index: 0 }, events: [] }));
              return;
            }
          }
          if (!stopPoll) setTimeout(() => void tick(), 2500);
        };
        setTimeout(() => void tick(), 3500);
      });

      const watchPromise: Promise<Result<TxResult, AppError>> = submitAndWatch(outerTx, signer, {
        waitFor: 'best-block',
        timeoutMs: 150_000,
        onStatus: (st) => {
          if (st === 'signing') txStage = 'signed-validating';
          else if (st === 'broadcasting') txStage = 'broadcasting';
          else if (st === 'in-block') txStage = 'in-block';
        },
      }).then((r) => {
        stopPoll = true;
        if (r.ok) return ok(r.value);
        const hostDetail = getLastHostSigningError();
        const trace = getLastHostSigningTrace();
        const stageTag = `[stage=${txStage}, mode=${trace.mode}, signed=${trace.resolvedAt !== null}]`;
        const detailMsg = `${r.error.message} ${stageTag}${hostDetail ? ` [${hostDetail}]` : ''}`;
        if (/noAllowance|SSO statement submit failed/i.test(detailMsg)) {
          return appErr('HOST_UNAVAILABLE', `Polkadot Desktop 与手机 App 的 SSO 签名通道配额已失效 (noAllowance)。请退出登录并重新扫码配对。原始错误：${detailMsg}`, r.error);
        }
        const isReject = /reject|cancel|denied/i.test(detailMsg);
        return appErr(isReject ? 'SIGNATURE_REJECTED' : 'CONTRACT_CALL_FAILED', detailMsg, r.error);
      });

      const txRes = await Promise.race([watchPromise, nonceWatcher]);
      stopPoll = true;
      if (!txRes.ok) return txRes;
      this.mappedCache.add(callerSs58);
      return ok(txRes.value);
    } catch (cause) {
      return appErr(
        'CONTRACT_CALL_FAILED',
        `Contract transaction failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        cause
      );
    }
  }
}
