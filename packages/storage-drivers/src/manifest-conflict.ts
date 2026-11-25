import {
  ok,
  validateSpaceManifestV1,
  type AppError,
  type ContentIndexEntryV1,
  type Result,
  type SpaceManifestV1,
} from '@research/shared-types';
import type { LocalKvStoreAdapter } from '@research/sdk-adapter';
import type { ExternalContentStorageDriver } from './whitelisted-drivers.js';

export interface KnownManifestSeqRecord {
  readonly seq: number;
  readonly stateDigest?: string;
  readonly seenAt: number;
}

export type ManifestFreshnessStatus =
  | 'first-seen'
  | 'same'
  | 'extended'
  | 'rollback-detected';

export interface RemoteConflictCheckResult {
  readonly conflict: boolean;
  readonly localSeq: number;
  readonly remoteSeq: number;
  readonly remoteManifest?: SpaceManifestV1;
  readonly probeTimedOut?: boolean;
}

function buildKnownSeqKey(accountAddress: string, dotName: string): string {
  const acct = accountAddress.trim() || 'anon';
  const dot = dotName.trim().toLowerCase();
  return `acct:${acct}:known-seq:${dot}`;
}

/**
 * Records the highest observed valid manifestSeq for a `.dot` space (VF-21 / VF-25).
 * Monotonic integer sequencing is immune to local device clock rollbacks.
 */
export async function recordKnownManifestSeq(
  kv: LocalKvStoreAdapter,
  accountAddress: string,
  manifest: SpaceManifestV1
): Promise<KnownManifestSeqRecord | null> {
  const seq = manifest.manifestSeq;
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null;
  const key = buildKnownSeqKey(accountAddress, manifest.dotName);
  const prevRes = await kv.getJSON<KnownManifestSeqRecord>(key);
  const prev = prevRes.ok ? prevRes.value : null;
  if (prev && prev.seq > seq) return prev;
  const next: KnownManifestSeqRecord = {
    seq,
    ...(manifest.stateDigest ? { stateDigest: manifest.stateDigest } : {}),
    seenAt: Date.now(),
  };
  await kv.setJSON(key, next);
  return next;
}

/** Checks an incoming manifest against the highest previously observed sequence for rollback (VF-21). */
export async function checkManifestFreshness(
  kv: LocalKvStoreAdapter,
  accountAddress: string,
  manifest: SpaceManifestV1
): Promise<{ readonly status: ManifestFreshnessStatus; readonly knownSeq: number | null; readonly incomingSeq: number | null }> {
  const incomingSeq =
    typeof manifest.manifestSeq === 'number' && Number.isSafeInteger(manifest.manifestSeq)
      ? manifest.manifestSeq
      : null;
  const key = buildKnownSeqKey(accountAddress, manifest.dotName);
  const prevRes = await kv.getJSON<KnownManifestSeqRecord>(key);
  const prev = prevRes.ok ? prevRes.value : null;
  if (!prev) {
    return { status: 'first-seen', knownSeq: null, incomingSeq };
  }
  if (incomingSeq === null || incomingSeq < prev.seq) {
    return { status: 'rollback-detected', knownSeq: prev.seq, incomingSeq };
  }
  if (incomingSeq === prev.seq) {
    return { status: 'same', knownSeq: prev.seq, incomingSeq };
  }
  return { status: 'extended', knownSeq: prev.seq, incomingSeq };
}

/**
 * Multi-device conflict detection (ADR-009 / VF-22 / VAT-08).
 * Probes the remote manifest (with 3s timeout so offline authoring is never blocked)
 * and flags a conflict if another device wrote a higher `manifestSeq`.
 */
export async function detectRemoteManifestConflict(params: {
  readonly driver: ExternalContentStorageDriver;
  readonly remoteManifestUri: string;
  readonly localManifest: SpaceManifestV1;
  readonly timeoutMs?: number;
}): Promise<Result<RemoteConflictCheckResult, AppError>> {
  const localSeq = params.localManifest.manifestSeq ?? 0;
  const timeoutMs = params.timeoutMs ?? 3000;
  try {
    const remoteRes = await Promise.race([
      params.driver.getJson<unknown>(params.remoteManifestUri),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), timeoutMs)),
    ]);
    if (remoteRes === 'timeout') {
      return ok({ conflict: false, localSeq, remoteSeq: localSeq, probeTimedOut: true });
    }
    if (!remoteRes.ok) {
      return ok({ conflict: false, localSeq, remoteSeq: localSeq });
    }
    const valid = validateSpaceManifestV1(remoteRes.value);
    if (!valid.ok) {
      return ok({ conflict: false, localSeq, remoteSeq: localSeq });
    }
    const remoteSeq = valid.value.manifestSeq ?? 0;
    if (remoteSeq > localSeq) {
      return ok({
        conflict: true,
        localSeq,
        remoteSeq,
        remoteManifest: valid.value,
      });
    }
    return ok({ conflict: false, localSeq, remoteSeq });
  } catch {
    return ok({ conflict: false, localSeq, remoteSeq: localSeq, probeTimedOut: true });
  }
}

/**
 * Non-destructive merge helper when a user resolves a multi-device conflict by keeping both devices' items.
 * For same-ID items, prefers the newer `updatedAt`; advances `manifestSeq` past `max(local, remote)`.
 */
export function mergeConflictingManifests(
  local: SpaceManifestV1,
  remote: SpaceManifestV1
): Omit<SpaceManifestV1, 'signature'> {
  const byId = new Map<string, ContentIndexEntryV1>();
  for (const item of remote.items) byId.set(item.id, item);
  for (const item of local.items) {
    const prev = byId.get(item.id);
    if (!prev || item.updatedAt >= prev.updatedAt) {
      byId.set(item.id, item);
    }
  }
  const mergedItems = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  const nextSeq = Math.max(local.manifestSeq ?? 0, remote.manifestSeq ?? 0) + 1;
  const { signature: _sig, ...rest } = local;
  return {
    ...rest,
    items: mergedItems,
    manifestSeq: nextSeq,
    updatedAt: Math.max(Date.now(), local.updatedAt, remote.updatedAt),
  };
}
