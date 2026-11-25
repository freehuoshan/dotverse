import {
  appErr,
  ok,
  type CircleMemberKeyRecordV1,
  type CircleRecordV1,
  type SpaceRecordV1,
} from '@research/shared-types';
import {
  CANONICAL_HUB_DOMAIN,
  bytesToHex,
  computeNamehash,
  deterministicHash256Hex,
  nacl,
  sha256,
  utf8ToBytes,
} from './dotns-utils.js';
import type {
  AccountSession,
  CreateCircleParams,
  DotnsChainAdapter,
  RegisterSubnameParams,
  StandaloneDotSetupParams,
  UpdateSpacePointerParams,
} from './types.js';

const DEFAULT_DEV_ADDRESS = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY';
const MOCK_CIRCLE_PEERS = [
  '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', // Alice
  '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty', // Bob
  '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y', // Charlie
];

function mockPubKeyForAddress(address: string): string {
  const seed = sha256(
    utf8ToBytes(`dotverse:x25519-isolated-secret:v2:${CANONICAL_HUB_DOMAIN}:${address}`)
  );
  return bytesToHex(nacl.box.keyPair.fromSecretKey(seed).publicKey);
}

export function buildMockChainAdapter(deps: {
  readonly contenthashMap: Map<string, string>;
  readonly spaceRecords: Map<string, SpaceRecordV1>;
  readonly circles: Map<string, CircleRecordV1>;
  readonly blobStore: Map<string, string>;
  readonly getAccount: () => AccountSession | null;
  readonly onMutate: () => void;
}): DotnsChainAdapter {
  const { contenthashMap, spaceRecords, circles, blobStore, getAccount, onMutate } = deps;
  const circleMembersMap = new Map<string, CircleMemberKeyRecordV1[]>();

  const upsertMember = (circleId: string, acc: AccountSession | null) => {
    if (!acc) return;
    const existing = circleMembersMap.get(circleId) ?? [];
    const filtered = existing.filter((m) => m.address !== acc.address);
    circleMembersMap.set(circleId, [
      ...filtered,
      {
        address: acc.address,
        x25519PublicKeyHex: acc.x25519PublicKeyHex,
        displayName: acc.displayName,
        joinedAt: Date.now(),
      },
    ]);
  };

  return {
    getContenthash: async (dotNode) => ok(contenthashMap.get(dotNode) ?? null),
    setContenthash: async (dotNode, contenthashHex) => {
      contenthashMap.set(dotNode, contenthashHex);
      onMutate();
      return ok(deterministicHash256Hex(`tx:contenthash:${dotNode}`));
    },
    putContentBlob: async (uri, jsonPayload) => {
      blobStore.set(uri.trim(), jsonPayload);
      return ok(undefined);
    },
    getContentBlob: async (uri) => ok(blobStore.get(uri.trim()) ?? null),
    registerSubname: async (params: RegisterSubnameParams) => {
      const dotName = `${params.label.toLowerCase()}.${params.parentDomain.toLowerCase()}`;
      const nodeRes = computeNamehash(dotName);
      if (!nodeRes.ok) return nodeRes;
      const record: SpaceRecordV1 = {
        owner: params.ownerAddress,
        dotNode: nodeRes.value,
        dotName,
        manifestUri: params.initialManifestUri,
        interestsBloom: params.interestsBloom,
        popVerified: getAccount()?.popVerified ?? true,
        updatedAt: Date.now(),
      };
      spaceRecords.set(nodeRes.value, record);
      onMutate();
      return ok(record);
    },
    updateSpacePointer: async (params: UpdateSpacePointerParams) => {
      const existing = spaceRecords.get(params.dotNode);
      const record: SpaceRecordV1 = {
        owner: existing?.owner ?? getAccount()?.address ?? DEFAULT_DEV_ADDRESS,
        dotNode: params.dotNode,
        dotName: params.dotName,
        manifestUri: params.manifestUri,
        interestsBloom: params.interestsBloom,
        popVerified: getAccount()?.popVerified ?? existing?.popVerified ?? true,
        updatedAt: Date.now(),
      };
      spaceRecords.set(params.dotNode, record);
      onMutate();
      return ok(record);
    },
    registerAndConfigureStandaloneDot: async (params: StandaloneDotSetupParams) => {
      const nodeRes = computeNamehash(params.dotName);
      if (!nodeRes.ok) return nodeRes;
      contenthashMap.set(nodeRes.value, params.contenthashHex);
      const record: SpaceRecordV1 = {
        owner: getAccount()?.address ?? DEFAULT_DEV_ADDRESS,
        dotNode: nodeRes.value,
        dotName: params.dotName.trim().toLowerCase(),
        manifestUri: params.manifestUri,
        interestsBloom: params.interestsBloom,
        popVerified: getAccount()?.popVerified ?? true,
        updatedAt: Date.now(),
      };
      spaceRecords.set(nodeRes.value, record);
      onMutate();
      return ok(record);
    },
    getSpaceRecord: async (dotNode) => ok(spaceRecords.get(dotNode) ?? null),
    listSpaceRecords: async () => ok(Array.from(spaceRecords.values())),
    createCircle: async (params: CreateCircleParams) => {
      const acc = getAccount();
      if (params.requirePoP && !acc?.popVerified) {
        return appErr('POP_REQUIRED', 'Proof of Personhood required');
      }
      const circleId = deterministicHash256Hex(`circle:${params.name}:${Date.now()}`).slice(0, 18);
      const circle: CircleRecordV1 = {
        circleId,
        creator: acc?.address ?? DEFAULT_DEV_ADDRESS,
        name: params.name,
        topicTag: params.topicTag,
        requirePoP: params.requirePoP,
        maxMembers: params.maxMembers,
        memberCount: 1,
        createdAt: Date.now(),
      };
      circles.set(circleId, circle);
      upsertMember(circleId, acc);
      onMutate();
      return ok(circle);
    },
    joinCircle: async (circleId: string) => {
      const circle = circles.get(circleId);
      if (!circle) return appErr('CONTRACT_CALL_FAILED', `Circle ${circleId} not found`);
      if (circle.requirePoP && !getAccount()?.popVerified) {
        return appErr('POP_REQUIRED', 'People Chain PoP required');
      }
      const updated: CircleRecordV1 = { ...circle, memberCount: circle.memberCount + 1 };
      circles.set(circleId, updated);
      upsertMember(circleId, getAccount());
      onMutate();
      return ok(updated);
    },
    listCircles: async () => ok(Array.from(circles.values())),
    getCircleMembers: async (circleId: string) => {
      const byAddr = new Map<string, CircleMemberKeyRecordV1>();
      for (const peerAddr of MOCK_CIRCLE_PEERS) {
        byAddr.set(peerAddr, {
          address: peerAddr,
          x25519PublicKeyHex: mockPubKeyForAddress(peerAddr),
          joinedAt: 1_730_000_000_000,
        });
      }
      for (const m of circleMembersMap.get(circleId) ?? []) {
        byAddr.set(m.address, m);
      }
      const acc = getAccount();
      if (acc && MOCK_CIRCLE_PEERS.includes(acc.address)) {
        byAddr.set(acc.address, {
          address: acc.address,
          x25519PublicKeyHex: acc.x25519PublicKeyHex,
          displayName: acc.displayName,
          joinedAt: Date.now(),
        });
      }
      return ok(Array.from(byAddr.values()));
    },
  };
}
