import {
  appErr,
  ok,
  type AppError,
  type Result,
  type SpaceManifestV1,
} from '@research/shared-types';
import type { PolkadotProductAdapter } from '@research/sdk-adapter';
import {
  mergeConflictingManifests,
  type LocalFirstSyncEngine,
  type PublishSnapshotResult,
} from '@research/storage-drivers';
import {
  identifyRemoteManifest,
  loadPendingChainSync,
  readWorkspaceRemoteConflict,
  recordPendingManifestChange,
  type ManifestConflictState,
} from './pending-chain-sync.js';
import { tryAutoRestoreByosVault } from './multi-space-ops.js';
export type { ManifestConflictState } from './pending-chain-sync.js';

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

  const pending = await loadPendingChainSync(syncEngine);
  const checked = await readWorkspaceRemoteConflict(adapter, localManifest, pending, preferredRemoteUri);
  return checked.ok ? checked.value : null;
}

/** Resolves a detected multi-device manifest conflict by merging both devices' items or forcing local overwrite. */
export async function resolveWorkspaceRemoteConflict(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  strategy: ConflictResolutionStrategy,
  { remoteManifest, remoteManifestUri }: Pick<ManifestConflictState, 'remoteManifest' | 'remoteManifestUri'>
): Promise<Result<PublishSnapshotResult, AppError>> {
  return syncEngine.runSerialized(async () => {
    const localRes = await syncEngine.getLocalManifest();
    if (!localRes.ok || !localRes.value) {
      return appErr('INVALID_SCHEMA', 'Local SpaceManifestV1 not initialized');
    }
    const local = localRes.value;
    if (local.dotName.toLowerCase() !== remoteManifest.dotName.toLowerCase()) {
      return appErr('INVALID_SCHEMA', 'Remote manifest belongs to a different space');
    }
    // Before uploading a merged manifest, decrypt & activate any newer remote BYOS vault.
    if (strategy === 'merge' && remoteManifest.encryptedByosVault) {
      const byosRes = await syncEngine.loadByosSettings();
      await tryAutoRestoreByosVault({
        adapter,
        syncEngine,
        manifest: remoteManifest,
        currentByos: byosRes.ok ? byosRes.value : null,
        overwritePolicy: 'if-newer',
      });
    }
    const activeDriver = syncEngine.getStorageDriver();
    const { signature: _sig, ...localUnsigned } = local;
    const nextUnsigned: Omit<SpaceManifestV1, 'signature'> = strategy === 'merge'
      ? {
          ...mergeConflictingManifests(local, remoteManifest),
          ...(activeDriver.isByosLive
            ? { storageConfig: { primaryDriver: activeDriver.driverType, publicGatewayPrefix: activeDriver.gatewayPrefix } }
            : {}),
        }
      : {
          ...localUnsigned,
          manifestSeq: Math.max(local.manifestSeq ?? 0, remoteManifest.manifestSeq ?? 0) + 1,
          updatedAt: Math.max(Date.now(), local.updatedAt, remoteManifest.updatedAt),
        };
    const snapRes = await syncEngine.signAndUploadManifest(nextUnsigned, '');
    if (!snapRes.ok) return snapRes;
    await recordPendingManifestChange(
      syncEngine,
      snapRes.value.manifestUri,
      snapRes.value.manifest.profile.interests.slice(0, 4),
      1,
      identifyRemoteManifest(remoteManifestUri, remoteManifest)
    );
    return ok(snapRes.value);
  });
}
