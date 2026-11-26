import {
  appErr,
  ok,
  type AppError,
  type Result,
  type SpaceManifestV1,
} from '@research/shared-types';
import { isSameAccountAddress, type PolkadotProductAdapter } from '@research/sdk-adapter';
import {
  detectRemoteManifestConflict,
  mergeConflictingManifests,
  type LocalFirstSyncEngine,
  type PublishSnapshotResult,
} from '@research/storage-drivers';
import { createDriverByType } from './content-reader.js';
import { loadPendingChainSync, recordPendingManifestChange } from './pending-chain-sync.js';

export interface ManifestConflictState {
  readonly localManifest: SpaceManifestV1;
  readonly remoteManifest: SpaceManifestV1;
  readonly localSeq: number;
  readonly remoteSeq: number;
}

export type ConflictResolutionStrategy = 'merge' | 'force-local';

/**
 * Probes the authoritative remote manifest (chain pointer or last synced URI) with a 3s timeout
 * so offline authoring is never stalled, returning conflict details if another device wrote a higher manifestSeq.
 */
export async function probeWorkspaceRemoteConflict(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  preferredRemoteUri?: string | null
): Promise<ManifestConflictState | null> {
  const localRes = await syncEngine.getLocalManifest();
  const localManifest = localRes.ok ? localRes.value : null;
  if (!localManifest) return null;

  let remoteUri = preferredRemoteUri?.trim() || '';
  if (!remoteUri) {
    const account = adapter.getCurrentAccount();
    if (account) {
      const listRes = await adapter.chain.listSpaceRecords().catch(() => null);
      if (listRes && listRes.ok) {
        const owned = listRes.value
          .filter(
            (r) =>
              isSameAccountAddress(r.owner, account.address) &&
              r.dotName.toLowerCase() === localManifest.dotName.toLowerCase()
          )
          .sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (owned?.manifestUri) remoteUri = owned.manifestUri;
      }
    }
  }
  if (!remoteUri) {
    const pending = await loadPendingChainSync(syncEngine);
    remoteUri = pending.lastSyncedManifestUri ?? '';
  }
  if (!remoteUri) return null;

  const reader = createDriverByType(localManifest.storageConfig.primaryDriver, adapter);
  const checkRes = await detectRemoteManifestConflict({
    driver: reader,
    remoteManifestUri: remoteUri,
    localManifest,
    timeoutMs: 3000,
  });
  if (!checkRes.ok || !checkRes.value.conflict || !checkRes.value.remoteManifest) return null;

  return {
    localManifest,
    remoteManifest: checkRes.value.remoteManifest,
    localSeq: checkRes.value.localSeq,
    remoteSeq: checkRes.value.remoteSeq,
  };
}

/** Resolves a detected multi-device manifest conflict by merging both devices' items or forcing local overwrite. */
export async function resolveWorkspaceRemoteConflict(
  syncEngine: LocalFirstSyncEngine,
  strategy: ConflictResolutionStrategy,
  remoteManifest: SpaceManifestV1
): Promise<Result<PublishSnapshotResult, AppError>> {
  const localRes = await syncEngine.getLocalManifest();
  if (!localRes.ok || !localRes.value) {
    return appErr('INVALID_SCHEMA', 'Local SpaceManifestV1 not initialized');
  }
  const local = localRes.value;
  let nextUnsigned: Omit<SpaceManifestV1, 'signature'>;
  if (strategy === 'merge') {
    nextUnsigned = mergeConflictingManifests(local, remoteManifest);
  } else {
    const { signature: _sig, ...rest } = local;
    nextUnsigned = {
      ...rest,
      manifestSeq: Math.max(local.manifestSeq ?? 0, remoteManifest.manifestSeq ?? 0) + 1,
      updatedAt: Math.max(Date.now(), local.updatedAt, remoteManifest.updatedAt),
    };
  }
  const snapRes = await syncEngine.runSerialized(() =>
    syncEngine.signAndUploadManifest(nextUnsigned, '')
  );
  if (!snapRes.ok) return snapRes;
  await recordPendingManifestChange(
    syncEngine,
    snapRes.value.manifestUri,
    snapRes.value.manifest.profile.interests.slice(0, 4),
    1
  );
  return ok(snapRes.value);
}
