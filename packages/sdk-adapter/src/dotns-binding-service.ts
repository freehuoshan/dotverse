import {
  appErr,
  ok,
  validateExternalGatewayUrl,
  type AppError,
  type Result,
  type SpaceRecordV1,
  type SpaceUpdateSignalV1,
} from '@research/shared-types';
import {
  SHARED_TEMPLATE_CID,
  computeInterestsBloom,
  computeNamehash,
  encodeDotnsContenthash,
} from './dotns-utils.js';
import type { PolkadotProductAdapter } from './types.js';

export interface BindSubnameSpaceInput {
  readonly parentDomain: string;
  readonly subLabel: string;
  readonly manifestUri: string;
  readonly interests: readonly string[];
  readonly templateCid?: string;
}

export interface PublishSpaceSnapshotInput {
  readonly dotName: string;
  readonly manifestUri: string;
  readonly interests: readonly string[];
  readonly gossipTags: readonly string[];
}

export interface UpgradeStandaloneDotInput {
  readonly oldSubname?: string;
  readonly newDotName: string;
  readonly newManifestUri: string;
  readonly interests: readonly string[];
  readonly displayName?: string;
  readonly description?: string;
  readonly templateCid?: string;
  readonly onProgress?: (step: string) => void;
}

/**
 * Coordinates DotNS subname registration, shared template contenthash binding (ADR-002),
 * Asset Hub SpaceRegistry pointer updates, and Statement Store discovery gossip broadcasts.
 */
export class DotnsBindingService {
  private readonly adapter: PolkadotProductAdapter;

  constructor(adapter: PolkadotProductAdapter) {
    this.adapter = adapter;
  }

  async bindSubnameSpace(
    input: BindSubnameSpaceInput
  ): Promise<Result<SpaceRecordV1, AppError>> {
    const account = this.adapter.getCurrentAccount();
    if (!account) {
      return appErr('HOST_UNAVAILABLE', 'No active account session connected');
    }

    const urlCheck = validateExternalGatewayUrl(input.manifestUri);
    if (!urlCheck.ok) return urlCheck;

    const cleanLabel = input.subLabel.trim().toLowerCase();
    const fullDotName = `${cleanLabel}.${input.parentDomain.trim().toLowerCase()}`;
    const nodeRes = computeNamehash(fullDotName);
    if (!nodeRes.ok) return nodeRes;

    const contenthashRes = encodeDotnsContenthash(
      input.templateCid ?? SHARED_TEMPLATE_CID
    );
    if (!contenthashRes.ok) return contenthashRes;

    const bloom = computeInterestsBloom(input.interests);
    const regRes = await this.adapter.chain.registerSubname({
      parentDomain: input.parentDomain,
      label: cleanLabel,
      ownerAddress: account.address,
      initialManifestUri: input.manifestUri,
      interestsBloom: bloom,
    });
    if (!regRes.ok) return regRes;

    const chRes = await this.adapter.chain.setContenthash(
      nodeRes.value,
      contenthashRes.value
    );
    if (!chRes.ok) return chRes;

    return ok(regRes.value);
  }

  async publishSpaceSnapshot(
    input: PublishSpaceSnapshotInput
  ): Promise<Result<SpaceRecordV1, AppError>> {
    const urlCheck = validateExternalGatewayUrl(input.manifestUri);
    if (!urlCheck.ok) return urlCheck;

    const nodeRes = computeNamehash(input.dotName);
    if (!nodeRes.ok) return nodeRes;

    const bloom = computeInterestsBloom(input.interests);
    const updateRes = await this.adapter.chain.updateSpacePointer({
      dotNode: nodeRes.value,
      dotName: input.dotName.trim().toLowerCase(),
      manifestUri: input.manifestUri,
      interestsBloom: bloom,
    });
    if (!updateRes.ok) return updateRes;

    const compactTags = input.gossipTags
      .map((t) => t.trim().slice(0, 24))
      .filter((t) => t.length > 0)
      .slice(0, 5);

    const signal: SpaceUpdateSignalV1 = {
      v: 1,
      dot: input.dotName.trim().toLowerCase(),
      cid: input.manifestUri,
      tags: compactTags,
      ts: Date.now(),
    };

    const gossipRes = await this.adapter.statementStore.publish(
      'discovery-feed',
      signal,
      120
    );
    if (!gossipRes.ok) return gossipRes;

    return ok(updateRes.value);
  }

  async upgradeToStandaloneDot(
    input: UpgradeStandaloneDotInput
  ): Promise<Result<SpaceRecordV1, AppError>> {
    const urlCheck = validateExternalGatewayUrl(input.newManifestUri);
    if (!urlCheck.ok) return urlCheck;

    const newNodeRes = computeNamehash(input.newDotName);
    if (!newNodeRes.ok) return newNodeRes;
    const oldNodeRes = input.oldSubname ? computeNamehash(input.oldSubname) : null;
    if (oldNodeRes && !oldNodeRes.ok) return oldNodeRes;

    const contenthashRes = encodeDotnsContenthash(
      input.templateCid ?? SHARED_TEMPLATE_CID
    );
    if (!contenthashRes.ok) return contenthashRes;

    const bloom = computeInterestsBloom(input.interests);
    const setupRes = await this.adapter.chain.registerAndConfigureStandaloneDot({
      dotName: input.newDotName.trim().toLowerCase(),
      displayName: input.displayName ?? input.newDotName,
      description: input.description ?? `DotVerse Personal Space (${input.newDotName})`,
      manifestUri: input.newManifestUri,
      interestsBloom: bloom,
      contenthashHex: contenthashRes.value,
      ...(input.onProgress ? { onProgress: input.onProgress } : {}),
    });
    if (!setupRes.ok) return setupRes;

    if (oldNodeRes?.ok && input.oldSubname) {
      await this.adapter.chain.updateSpacePointer({
        dotNode: oldNodeRes.value,
        dotName: input.oldSubname.trim().toLowerCase(),
        manifestUri: input.newManifestUri,
        interestsBloom: bloom,
      });
    }

    return ok(setupRes.value);
  }
}
