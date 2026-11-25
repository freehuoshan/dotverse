import {
  appErr,
  ok,
  type AppError,
  type CircleRecordV1,
  type Result,
  type SpaceRecordV1,
} from '@research/shared-types';
import { deterministicHash256Hex } from '@research/sdk-adapter';

export const SPACE_REGISTRY_DEVNET_ADDRESS =
  '0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35' as const;

export const SPACE_REGISTRY_ABI_METHODS = [
  'registerSubname(bytes32,string,address,string,bytes32)',
  'updateSpacePointer(bytes32,string,bytes32)',
  'updateSpaceWithName(bytes32,string,string,bytes32)',
  'getSpaceRecord(bytes32)',
  'listSpaces(uint256,uint256)',
  'createCircle(string,string,bool,uint32)',
  'joinCircle(bytes32)',
  'listCircles(uint256,uint256)',
  'putContentBlob(bytes32,string)',
  'getContentBlob(bytes32)',
] as const;

/**
 * Deterministic state machine mirroring contracts/SpaceRegistry.sol
 * for unit testing contract invariants and cdm.json ABI integration.
 */
export class SpaceRegistryContractStateMachine {
  readonly registrarAdmin: string;
  private readonly spaces = new Map<string, SpaceRecordV1>();
  private readonly spaceNodes: string[] = [];
  private readonly popAttested = new Map<string, boolean>();
  private readonly circles = new Map<string, CircleRecordV1>();
  private readonly circleIds: string[] = [];
  private readonly circleMembers = new Map<string, Set<string>>();
  private readonly contentBlobs = new Map<string, { owner: string; payload: string }>();
  private circleNonce = 0;

  constructor(registrarAdmin: string) {
    this.registrarAdmin = registrarAdmin;
    this.popAttested.set(registrarAdmin, true);
  }

  setPersonhoodAttestation(
    caller: string,
    account: string,
    verified: boolean
  ): Result<void, AppError> {
    if (caller !== this.registrarAdmin && caller !== account) {
      return appErr('CONTRACT_CALL_FAILED', 'UnauthorizedOwner');
    }
    this.popAttested.set(account, verified);
    return ok(undefined);
  }

  registerSubname(params: {
    readonly parentNode: string;
    readonly label: string;
    readonly owner: string;
    readonly initialManifestUri: string;
    readonly interestsBloom: string;
    readonly parentDomain?: string;
  }): Result<SpaceRecordV1, AppError> {
    const labelHash = deterministicHash256Hex(params.label);
    const subNode = deterministicHash256Hex(`${params.parentNode}:${labelHash}`);
    const existing = this.spaces.get(subNode);
    if (existing && existing.owner !== params.owner) {
      return appErr('CONTRACT_CALL_FAILED', 'SubnameAlreadyTaken');
    }

    const fullName = params.parentDomain
      ? `${params.label}.${params.parentDomain}`
      : params.label;

    const record: SpaceRecordV1 = {
      owner: params.owner,
      dotNode: subNode,
      dotName: fullName,
      manifestUri: params.initialManifestUri,
      interestsBloom: params.interestsBloom,
      popVerified: this.popAttested.get(params.owner) ?? false,
      updatedAt: Date.now(),
    };
    if (!existing) {
      this.spaceNodes.push(subNode);
    }
    this.spaces.set(subNode, record);
    return ok(record);
  }

  updateSpacePointer(params: {
    readonly caller: string;
    readonly dotNode: string;
    readonly dotName?: string;
    readonly manifestUri: string;
    readonly interestsBloom: string;
  }): Result<SpaceRecordV1, AppError> {
    const existing = this.spaces.get(params.dotNode);
    if (
      existing &&
      existing.owner !== params.caller &&
      params.caller !== this.registrarAdmin
    ) {
      return appErr('CONTRACT_CALL_FAILED', 'UnauthorizedOwner');
    }

    const updated: SpaceRecordV1 = {
      owner: existing?.owner ?? params.caller,
      dotNode: params.dotNode,
      dotName: params.dotName ?? existing?.dotName ?? params.dotNode,
      manifestUri: params.manifestUri,
      interestsBloom: params.interestsBloom,
      popVerified:
        this.popAttested.get(existing?.owner ?? params.caller) ?? false,
      updatedAt: Date.now(),
    };
    if (!existing) {
      this.spaceNodes.push(params.dotNode);
    }
    this.spaces.set(params.dotNode, updated);
    return ok(updated);
  }

  getSpaceRecord(dotNode: string): SpaceRecordV1 | null {
    return this.spaces.get(dotNode) ?? null;
  }

  listSpaces(offset = 0, limit = 50): readonly SpaceRecordV1[] {
    return this.spaceNodes
      .slice(offset, offset + limit)
      .map((n) => this.spaces.get(n))
      .filter((r): r is SpaceRecordV1 => r !== undefined);
  }

  createCircle(params: {
    readonly caller: string;
    readonly name: string;
    readonly topicTag: string;
    readonly requirePoP: boolean;
    readonly maxMembers: number;
  }): Result<CircleRecordV1, AppError> {
    if (params.requirePoP && !this.popAttested.get(params.caller)) {
      return appErr('POP_REQUIRED', 'ProofOfPersonhoodRequired');
    }
    this.circleNonce += 1;
    const circleId = deterministicHash256Hex(
      `${params.caller}:${params.name}:${this.circleNonce}`
    );
    const record: CircleRecordV1 = {
      circleId,
      creator: params.caller,
      name: params.name,
      topicTag: params.topicTag,
      requirePoP: params.requirePoP,
      maxMembers: params.maxMembers,
      memberCount: 1,
      createdAt: Date.now(),
    };
    this.circles.set(circleId, record);
    this.circleIds.push(circleId);
    this.circleMembers.set(circleId, new Set([params.caller]));
    return ok(record);
  }

  joinCircle(params: {
    readonly caller: string;
    readonly circleId: string;
  }): Result<CircleRecordV1, AppError> {
    const circle = this.circles.get(params.circleId);
    if (!circle) {
      return appErr('CONTRACT_CALL_FAILED', 'CircleNotFound');
    }
    if (circle.requirePoP && !this.popAttested.get(params.caller)) {
      return appErr('POP_REQUIRED', 'ProofOfPersonhoodRequired');
    }
    const members = this.circleMembers.get(params.circleId);
    if (members?.has(params.caller)) {
      return appErr('CONTRACT_CALL_FAILED', 'AlreadyCircleMember');
    }
    if (circle.memberCount >= circle.maxMembers) {
      return appErr('CONTRACT_CALL_FAILED', 'CircleFull');
    }
    members?.add(params.caller);
    const updated: CircleRecordV1 = {
      ...circle,
      memberCount: circle.memberCount + 1,
    };
    this.circles.set(params.circleId, updated);
    return ok(updated);
  }

  listCircles(offset = 0, limit = 50): readonly CircleRecordV1[] {
    return this.circleIds
      .slice(offset, offset + limit)
      .map((id) => this.circles.get(id))
      .filter((c): c is CircleRecordV1 => c !== undefined);
  }

  putContentBlob(
    caller: string,
    uriHash: string,
    payload: string
  ): Result<void, AppError> {
    const existing = this.contentBlobs.get(uriHash);
    if (
      existing &&
      existing.owner !== caller &&
      caller !== this.registrarAdmin
    ) {
      return appErr('CONTRACT_CALL_FAILED', 'UnauthorizedOwner');
    }
    this.contentBlobs.set(uriHash, { owner: caller, payload });
    return ok(undefined);
  }

  getContentBlob(uriHash: string): string | null {
    return this.contentBlobs.get(uriHash)?.payload ?? null;
  }
}
