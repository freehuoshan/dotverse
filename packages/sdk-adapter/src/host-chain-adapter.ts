import {
  appErr,
  ok,
  type AppError,
  type CircleMemberKeyRecordV1,
  type CircleRecordV1,
  type Result,
  type SpaceRecordV1,
} from '@research/shared-types';
import { h160ToSs58, ss58ToH160 } from '@parity/product-sdk-address';
import type { CommonSignerTxCreator } from '@polkadot-api/signers-common';
import type { Abi } from 'viem';
import {
  DOTNS_CONTENT_RESOLVER_ABI,
  DOTNS_REGISTRY_ABI,
  SPACE_REGISTRY_ABI,
} from './contract-abis.js';
import {
  DOTNS_ADDRESSES,
  SHARED_TEMPLATE_CID,
  computeNamehash,
  computeUriHashHex,
  encodeDotnsContenthash,
} from './dotns-utils.js';
import {
  createCircleOnChain,
  joinCircleOnChain,
  queryCircleMembersOnChain,
  queryCirclesList,
} from './host-circle-ops.js';
import type { HostReviveClient, PreparedReviveCallSpec } from './host-revive-client.js';
import { executeStandaloneDotSetup } from './host-standalone-dot.js';
import type {
  AccountSession,
  CreateCircleParams,
  DotnsChainAdapter,
  RegisterSubnameParams,
  StandaloneDotSetupParams,
  UpdateSpacePointerParams,
} from './types.js';

const ZERO_H160 = '0x0000000000000000000000000000000000000000';

interface RawSpaceTuple {
  readonly owner: `0x${string}`;
  readonly dotNode: `0x${string}`;
  readonly dotName: string;
  readonly manifestUri: string;
  readonly interestsBloom: `0x${string}`;
  readonly popVerified: boolean;
  readonly updatedAt: bigint;
}

export interface SignerContextResolver {
  getSession(): AccountSession | null;
  getTxSigner(): Promise<CommonSignerTxCreator | null>;
}

const mapRawSpace = (r: RawSpaceTuple): SpaceRecordV1 => ({
  owner: r.owner === ZERO_H160 ? r.owner : h160ToSs58(r.owner, 42),
  dotNode: r.dotNode,
  dotName: r.dotName,
  manifestUri: r.manifestUri,
  interestsBloom: r.interestsBloom,
  popVerified: r.popVerified,
  updatedAt: Number(r.updatedAt) * 1000,
});

export class HostChainAdapter implements DotnsChainAdapter {
  private readonly revive: HostReviveClient;
  private readonly ctx: SignerContextResolver;
  private readonly pendingBlobs = new Map<string, string>();

  constructor(revive: HostReviveClient, ctx: SignerContextResolver) {
    this.revive = revive;
    this.ctx = ctx;
  }

  private async requireSigner(): Promise<
    Result<{ session: AccountSession; signer: CommonSignerTxCreator }, AppError>
  > {
    const session = this.ctx.getSession();
    if (!session) {
      return appErr(
        'HOST_UNAVAILABLE',
        '请先连接 Polkadot 钱包，或点击右上角「使用内置 Devnet 链上测试账户」'
      );
    }
    const signer = await this.ctx.getTxSigner();
    if (!signer) {
      return appErr('HOST_UNAVAILABLE', 'Transaction signer is not ready');
    }
    return ok({ session, signer });
  }

  private peekPendingBlobCalls(): { uris: string[]; calls: PreparedReviveCallSpec[] } {
    const uris: string[] = [];
    const calls: PreparedReviveCallSpec[] = [];
    for (const [uri, jsonPayload] of this.pendingBlobs.entries()) {
      uris.push(uri);
      calls.push({ contractAddress: DOTNS_ADDRESSES.spaceRegistry, abi: SPACE_REGISTRY_ABI as unknown as Abi, functionName: 'putContentBlob', args: [computeUriHashHex(uri), jsonPayload] });
    }
    return { uris, calls };
  }
  private clearPendingBlobs(uris: readonly string[]): void { for (const u of uris) this.pendingBlobs.delete(u); }

  async putContentBlob(uri: string, jsonPayload: string): Promise<Result<void, AppError>> {
    this.pendingBlobs.set(uri.trim(), jsonPayload);
    return ok(undefined);
  }

  async getContentBlob(uri: string): Promise<Result<string | null, AppError>> {
    const pending = this.pendingBlobs.get(uri.trim());
    if (pending !== undefined) return ok(pending);
    const res = await this.revive.queryContract<string>(
      DOTNS_ADDRESSES.spaceRegistry,
      SPACE_REGISTRY_ABI as unknown as Abi,
      'getContentBlob',
      [computeUriHashHex(uri)]
    );
    if (!res.ok) return ok(null);
    return ok(res.value.length > 0 ? res.value : null);
  }

  async getContenthash(dotNode: string): Promise<Result<string | null, AppError>> {
    const res = await this.revive.queryContract<`0x${string}`>(
      DOTNS_ADDRESSES.contentResolver,
      DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
      'contenthash',
      [dotNode]
    );
    if (!res.ok || res.value === '0x') {
      const fallback = encodeDotnsContenthash(SHARED_TEMPLATE_CID);
      return fallback.ok ? ok(fallback.value) : ok(null);
    }
    return ok(res.value);
  }

  async setContenthash(
    dotNode: string,
    contenthashHex: string
  ): Promise<Result<string, AppError>> {
    const sRes = await this.requireSigner();
    if (!sRes.ok) return sRes;
    const callerH160 = ss58ToH160(sRes.value.session.address);
    const ownerRes = await this.revive.queryContract<`0x${string}`>(
      DOTNS_ADDRESSES.registry,
      DOTNS_REGISTRY_ABI as unknown as Abi,
      'owner',
      [dotNode],
      sRes.value.session.address
    );
    if (!ownerRes.ok || ownerRes.value.toLowerCase() !== callerH160.toLowerCase()) {
      return ok(`delegated:${dotNode}`);
    }
    const txRes = await this.revive.submitBatchedCalls(
      [
        {
          contractAddress: DOTNS_ADDRESSES.contentResolver,
          abi: DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
          functionName: 'setContenthash',
          args: [dotNode, contenthashHex],
        },
      ],
      sRes.value.session.address,
      sRes.value.signer
    );
    return txRes.ok ? ok(txRes.value.txHash) : txRes;
  }

  async registerSubname(params: RegisterSubnameParams): Promise<Result<SpaceRecordV1, AppError>> {
    const sRes = await this.requireSigner();
    if (!sRes.ok) return sRes;
    const parentNodeRes = computeNamehash(params.parentDomain);
    if (!parentNodeRes.ok) return parentNodeRes;
    const cleanLabel = params.label.trim().toLowerCase();
    const fullDotName = `${cleanLabel}.${params.parentDomain.trim().toLowerCase()}`;
    const subNodeRes = computeNamehash(fullDotName);
    if (!subNodeRes.ok) return subNodeRes;
    const existing = await this.getSpaceRecord(subNodeRes.value);
    if (existing.ok && existing.value && existing.value.owner !== params.ownerAddress) {
      return appErr('CONTRACT_CALL_FAILED', `子域名 "${fullDotName}" 已被其他链上账户占用，请更换空间门牌号`);
    }
    const pending = this.peekPendingBlobCalls();
    const calls: PreparedReviveCallSpec[] = [
      ...pending.calls,
      {
        contractAddress: DOTNS_ADDRESSES.spaceRegistry,
        abi: SPACE_REGISTRY_ABI as unknown as Abi,
        functionName: 'registerSubname',
        args: [parentNodeRes.value, cleanLabel, ss58ToH160(params.ownerAddress), params.initialManifestUri, params.interestsBloom],
      },
    ];
    const txRes = await this.revive.submitBatchedCalls(calls, sRes.value.session.address, sRes.value.signer);
    if (!txRes.ok) return txRes;
    this.clearPendingBlobs(pending.uris);
    return ok({
      owner: params.ownerAddress,
      dotNode: subNodeRes.value,
      dotName: fullDotName,
      manifestUri: params.initialManifestUri,
      interestsBloom: params.interestsBloom,
      popVerified: sRes.value.session.popVerified,
      updatedAt: Date.now(),
    });
  }

  async updateSpacePointer(params: UpdateSpacePointerParams): Promise<Result<SpaceRecordV1, AppError>> {
    const sRes = await this.requireSigner();
    if (!sRes.ok) return sRes;
    const pending = this.peekPendingBlobCalls();
    const calls: PreparedReviveCallSpec[] = [
      ...pending.calls,
      {
        contractAddress: DOTNS_ADDRESSES.spaceRegistry,
        abi: SPACE_REGISTRY_ABI as unknown as Abi,
        functionName: 'updateSpaceWithName',
        args: [params.dotNode, params.dotName, params.manifestUri, params.interestsBloom],
      },
    ];
    const txRes = await this.revive.submitBatchedCalls(calls, sRes.value.session.address, sRes.value.signer);
    if (!txRes.ok) return txRes;
    this.clearPendingBlobs(pending.uris);
    return ok({
      owner: sRes.value.session.address,
      dotNode: params.dotNode,
      dotName: params.dotName,
      manifestUri: params.manifestUri,
      interestsBloom: params.interestsBloom,
      popVerified: sRes.value.session.popVerified,
      updatedAt: Date.now(),
    });
  }

  async registerAndConfigureStandaloneDot(
    params: StandaloneDotSetupParams
  ): Promise<Result<SpaceRecordV1, AppError>> {
    const sRes = await this.requireSigner();
    if (!sRes.ok) return sRes;
    const pending = this.peekPendingBlobCalls();
    if (pending.calls.length > 0) {
      const bRes = await this.revive.submitBatchedCalls(pending.calls, sRes.value.session.address, sRes.value.signer);
      if (!bRes.ok) return bRes;
      this.clearPendingBlobs(pending.uris);
    }
    return executeStandaloneDotSetup(this.revive, sRes.value.session.address, sRes.value.signer, sRes.value.session.popVerified, params);
  }

  async getSpaceRecord(dotNode: string): Promise<Result<SpaceRecordV1 | null, AppError>> {
    const res = await this.revive.queryContract<RawSpaceTuple>(
      DOTNS_ADDRESSES.spaceRegistry,
      SPACE_REGISTRY_ABI as unknown as Abi,
      'getSpaceRecord',
      [dotNode]
    );
    if (!res.ok) return res;
    if (!res.value || res.value.owner === ZERO_H160) return ok(null);
    return ok(mapRawSpace(res.value));
  }

  async listSpaceRecords(): Promise<Result<readonly SpaceRecordV1[], AppError>> {
    const PAGE = 50n;
    const all: SpaceRecordV1[] = [];
    for (let page = 0n; page < 20n; page += 1n) {
      const res = await this.revive.queryContract<readonly RawSpaceTuple[]>(
        DOTNS_ADDRESSES.spaceRegistry, SPACE_REGISTRY_ABI as unknown as Abi, 'listSpaces', [page * PAGE, PAGE]
      );
      if (!res.ok) return page === 0n ? res : ok(all);
      for (const r of res.value) { if (r.owner !== ZERO_H160) all.push(mapRawSpace(r)); }
      if (BigInt(res.value.length) < PAGE) break;
    }
    return ok(all);
  }

  async createCircle(params: CreateCircleParams): Promise<Result<CircleRecordV1, AppError>> {
    const sRes = await this.requireSigner();
    if (!sRes.ok) return sRes;
    return createCircleOnChain(this.revive, sRes.value.session, sRes.value.signer, params);
  }

  async joinCircle(circleId: string): Promise<Result<CircleRecordV1, AppError>> {
    const sRes = await this.requireSigner();
    if (!sRes.ok) return sRes;
    return joinCircleOnChain(this.revive, sRes.value.session, sRes.value.signer, circleId);
  }

  async listCircles(): Promise<Result<readonly CircleRecordV1[], AppError>> {
    return queryCirclesList(this.revive);
  }

  async getCircleMembers(circleId: string): Promise<Result<readonly CircleMemberKeyRecordV1[], AppError>> {
    return queryCircleMembersOnChain(this.revive, circleId, this.ctx.getSession());
  }
}
