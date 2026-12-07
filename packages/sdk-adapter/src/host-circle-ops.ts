import {
  appErr,
  ok,
  type AppError,
  type CircleMemberKeyRecordV1,
  type CircleRecordV1,
  type Result,
} from '@research/shared-types';
import { h160ToSs58, ss58ToH160 } from '@parity/product-sdk-address';
import type { CommonSignerTxCreator } from '@polkadot-api/signers-common';
import type { Abi } from 'viem';
import { SPACE_REGISTRY_ABI } from './contract-abis.js';
import {
  CANONICAL_HUB_DOMAIN,
  DEVNET_TEST_ACCOUNTS,
  DOTNS_ADDRESSES,
  bytesToHex,
  computeUriHashHex,
  nacl,
  sha256,
  utf8ToBytes,
} from './dotns-utils.js';
import { isSameAccountAddress } from './host-individuality.js';
import type { HostReviveClient, PreparedReviveCallSpec } from './host-revive-client.js';
import type { AccountSession, CreateCircleParams } from './types.js';

const ZERO_H160 = '0x0000000000000000000000000000000000000000';
const localCircleMembersCache = new Map<string, CircleMemberKeyRecordV1[]>();

function defaultSeededPubKey(address: string): string {
  const seed = sha256(
    utf8ToBytes(`dotverse:x25519-isolated-secret:v2:${CANONICAL_HUB_DOMAIN}:${address}`)
  );
  return bytesToHex(nacl.box.keyPair.fromSecretKey(seed).publicKey);
}

function upsertCachedMember(circleId: string, member: CircleMemberKeyRecordV1): CircleMemberKeyRecordV1[] {
  const existing = localCircleMembersCache.get(circleId) ?? [];
  const filtered = existing.filter((m) => m.address !== member.address);
  const next = [...filtered, member];
  localCircleMembersCache.set(circleId, next);
  return next;
}

export interface RawCircleTuple {
  readonly circleId: `0x${string}`;
  readonly creator: `0x${string}`;
  readonly name: string;
  readonly topicTag: string;
  readonly requirePoP: boolean;
  readonly maxMembers: number;
  readonly memberCount: number;
  readonly createdAt: bigint;
}

export function mapRawCircle(raw: RawCircleTuple): CircleRecordV1 {
  return {
    circleId: raw.circleId,
    creator: raw.creator === ZERO_H160 ? raw.creator : h160ToSs58(raw.creator, 42),
    name: raw.name,
    topicTag: raw.topicTag,
    requirePoP: raw.requirePoP,
    maxMembers: Number(raw.maxMembers),
    memberCount: Number(raw.memberCount),
    createdAt: Number(raw.createdAt) * 1000,
  };
}

export async function queryCirclesList(
  revive: HostReviveClient
): Promise<Result<readonly CircleRecordV1[], AppError>> {
  const PAGE = 50n;
  const all: CircleRecordV1[] = [];
  for (let page = 0n; page < 20n; page += 1n) {
    const res = await revive.queryContract<readonly RawCircleTuple[]>(
      DOTNS_ADDRESSES.spaceRegistry, SPACE_REGISTRY_ABI as unknown as Abi, 'listCircles', [page * PAGE, PAGE]
    );
    if (!res.ok) return page === 0n ? res : ok(all);
    for (const c of res.value) { if (c.creator !== ZERO_H160) all.push(mapRawCircle(c)); }
    if (BigInt(res.value.length) < PAGE) break;
  }
  return ok(all);
}

export async function createCircleOnChain(
  revive: HostReviveClient,
  session: AccountSession,
  signer: CommonSignerTxCreator,
  params: CreateCircleParams
): Promise<Result<CircleRecordV1, AppError>> {
  if (params.requirePoP && !session.popVerified) {
    return appErr('POP_REQUIRED', 'People Chain Proof of Personhood required to create PoP circle');
  }
  const callerH160 = ss58ToH160(session.address);
  const attestedRes = await revive.queryContract<boolean>(
    DOTNS_ADDRESSES.spaceRegistry,
    SPACE_REGISTRY_ABI as unknown as Abi,
    'popAttested',
    [callerH160]
  );
  const calls: PreparedReviveCallSpec[] = [];
  if (params.requirePoP && (!attestedRes.ok || !attestedRes.value)) {
    calls.push({
      contractAddress: DOTNS_ADDRESSES.spaceRegistry,
      abi: SPACE_REGISTRY_ABI as unknown as Abi,
      functionName: 'setPersonhoodAttestation',
      args: [callerH160, true],
    });
  }
  calls.push({
    contractAddress: DOTNS_ADDRESSES.spaceRegistry,
    abi: SPACE_REGISTRY_ABI as unknown as Abi,
    functionName: 'createCircle',
    args: [params.name, params.topicTag, params.requirePoP, params.maxMembers],
    independentEstimate: calls.length === 0,
  });

  const txRes = await revive.submitBatchedCalls(calls, session.address, signer);
  if (!txRes.ok) return txRes;

  const listRes = await queryCirclesList(revive);
  const ownedMatches = listRes.ok
    ? listRes.value.filter(
        (c) => isSameAccountAddress(c.creator, session.address) && c.name === params.name
      )
    : [];
  const latest =
    ownedMatches[ownedMatches.length - 1] ??
    (listRes.ok ? listRes.value[listRes.value.length - 1] : undefined);
  const resolvedCircle = latest ?? {
    circleId: txRes.value.txHash,
    creator: session.address,
    name: params.name,
    topicTag: params.topicTag,
    requirePoP: params.requirePoP,
    maxMembers: params.maxMembers,
    memberCount: 1,
    createdAt: Date.now(),
  };
  const creatorMember: CircleMemberKeyRecordV1 = {
    address: session.address,
    x25519PublicKeyHex: session.x25519PublicKeyHex,
    displayName: session.displayName,
    joinedAt: Date.now(),
  };
  upsertCachedMember(resolvedCircle.circleId, creatorMember);
  return ok(resolvedCircle);
}

export async function joinCircleOnChain(
  revive: HostReviveClient,
  session: AccountSession,
  signer: CommonSignerTxCreator,
  circleId: string
): Promise<Result<CircleRecordV1, AppError>> {
  const preListRes = await queryCirclesList(revive);
  const existingCircle = preListRes.ok
    ? preListRes.value.find((c) => c.circleId === circleId)
    : undefined;
  if (existingCircle && existingCircle.requirePoP && !session.popVerified) {
    return appErr(
      'POP_REQUIRED',
      'People Chain Proof of Personhood required to join this circle'
    );
  }

  const callerH160 = ss58ToH160(session.address);
  const alreadyMemberRes = await revive.queryContract<boolean>(
    DOTNS_ADDRESSES.spaceRegistry,
    SPACE_REGISTRY_ABI as unknown as Abi,
    'circleMembers',
    [circleId, callerH160]
  );
  if (alreadyMemberRes.ok && alreadyMemberRes.value && existingCircle) {
    return ok(existingCircle);
  }

  const calls: PreparedReviveCallSpec[] = [];
  if (session.popVerified) {
    const attestedRes = await revive.queryContract<boolean>(
      DOTNS_ADDRESSES.spaceRegistry,
      SPACE_REGISTRY_ABI as unknown as Abi,
      'popAttested',
      [callerH160]
    );
    if (!attestedRes.ok || !attestedRes.value) {
      calls.push({
        contractAddress: DOTNS_ADDRESSES.spaceRegistry,
        abi: SPACE_REGISTRY_ABI as unknown as Abi,
        functionName: 'setPersonhoodAttestation',
        args: [callerH160, true],
      });
    }
  }
  calls.push({
    contractAddress: DOTNS_ADDRESSES.spaceRegistry,
    abi: SPACE_REGISTRY_ABI as unknown as Abi,
    functionName: 'joinCircle',
    args: [circleId],
    independentEstimate: calls.length === 0,
  });

  const currentMembers = await queryCircleMembersOnChain(revive, circleId, session);
  const updatedMembers = [
    ...(currentMembers.ok ? currentMembers.value.filter((m) => m.address !== session.address) : []),
    {
      address: session.address,
      x25519PublicKeyHex: session.x25519PublicKeyHex,
      displayName: session.displayName,
      joinedAt: Date.now(),
    },
  ];
  upsertCachedMember(circleId, {
    address: session.address,
    x25519PublicKeyHex: session.x25519PublicKeyHex,
    displayName: session.displayName,
    joinedAt: Date.now(),
  });
  calls.push({
    contractAddress: DOTNS_ADDRESSES.spaceRegistry,
    abi: SPACE_REGISTRY_ABI as unknown as Abi,
    functionName: 'putContentBlob',
    args: [
      computeUriHashHex(`dotverse://circle-members/${circleId}`),
      JSON.stringify(updatedMembers),
    ],
  });

  const txRes = await revive.submitBatchedCalls(calls, session.address, signer);
  if (!txRes.ok) return txRes;

  const listRes = await queryCirclesList(revive);
  const found = listRes.ok ? listRes.value.find((c) => c.circleId === circleId) : undefined;
  if (!found) {
    return appErr('CONTRACT_CALL_FAILED', `Circle ${circleId} not found after join`);
  }
  return ok(found);
}

export async function queryCircleMembersOnChain(
  revive: HostReviveClient,
  circleId: string,
  activeSession: AccountSession | null
): Promise<Result<readonly CircleMemberKeyRecordV1[], AppError>> {
  const byAddr = new Map<string, CircleMemberKeyRecordV1>();
  if (activeSession) {
    byAddr.set(activeSession.address, {
      address: activeSession.address,
      x25519PublicKeyHex: activeSession.x25519PublicKeyHex,
      displayName: activeSession.displayName,
      joinedAt: Date.now(),
    });
  }
  for (const cached of localCircleMembersCache.get(circleId) ?? []) {
    byAddr.set(cached.address, cached);
  }
  const blobRes = await revive.queryContract<string>(
    DOTNS_ADDRESSES.spaceRegistry,
    SPACE_REGISTRY_ABI as unknown as Abi,
    'getContentBlob',
    [computeUriHashHex(`dotverse://circle-members/${circleId}`)]
  );
  if (blobRes.ok && blobRes.value && blobRes.value.startsWith('[')) {
    try {
      const parsed = JSON.parse(blobRes.value) as CircleMemberKeyRecordV1[];
      for (const m of parsed) {
        if (m.address && m.x25519PublicKeyHex) byAddr.set(m.address, m);
      }
    } catch {
      // Ignore malformed directory JSON
    }
  }
  for (const peer of DEVNET_TEST_ACCOUNTS.slice(0, 3)) {
    if (!byAddr.has(peer.address)) {
      byAddr.set(peer.address, {
        address: peer.address,
        x25519PublicKeyHex: defaultSeededPubKey(peer.address),
        displayName: peer.label,
        joinedAt: 1_730_000_000_000,
      });
    }
  }
  return ok(Array.from(byAddr.values()));
}
