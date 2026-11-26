import { appErr, ok, type AppError, type Result, type SpaceManifestV1 } from '@research/shared-types';
import type { DotnsBindingService } from '@research/sdk-adapter';
import {
  detectRemoteManifestConflict,
  type LocalFirstSyncEngine,
  type PendingChainSyncStateV1,
} from '@research/storage-drivers';

export const EMPTY_PENDING_SYNC: PendingChainSyncStateV1 = {
  pendingManifestUri: null,
  pendingCount: 0,
  lastSyncedManifestUri: null,
  lastSyncedAt: null,
  pendingTags: [],
};

export interface ChainSyncReceipt {
  readonly manifest: SpaceManifestV1;
  readonly manifestUri: string;
  readonly syncedCount: number;
  readonly state: PendingChainSyncStateV1;
}

export async function loadPendingChainSync(
  syncEngine: LocalFirstSyncEngine
): Promise<PendingChainSyncStateV1> {
  const res = await syncEngine.getLocalRepo().loadPendingSyncState();
  return res.ok && res.value ? res.value : EMPTY_PENDING_SYNC;
}

export async function recordPendingManifestChange(
  syncEngine: LocalFirstSyncEngine,
  manifestUri: string,
  tags: readonly string[] = [],
  deltaCount = 1
): Promise<PendingChainSyncStateV1> {
  const prev = await loadPendingChainSync(syncEngine);
  const supersededPending = prev.pendingManifestUri;
  const mergedTags = Array.from(new Set([...prev.pendingTags, ...tags])).slice(0, 12);
  const next: PendingChainSyncStateV1 = {
    pendingManifestUri: manifestUri,
    pendingCount: prev.pendingCount + Math.max(1, deltaCount),
    lastSyncedManifestUri: prev.lastSyncedManifestUri,
    lastSyncedAt: prev.lastSyncedAt,
    pendingTags: mergedTags,
  };
  await syncEngine.getLocalRepo().savePendingSyncState(next);
  if (
    supersededPending &&
    supersededPending !== manifestUri &&
    supersededPending !== prev.lastSyncedManifestUri
  ) {
    void syncEngine.getStorageDriver().deleteUri?.(supersededPending).catch(() => null);
  }
  return next;
}

export async function markManifestSyncedOnChain(
  syncEngine: LocalFirstSyncEngine,
  manifestUri: string
): Promise<PendingChainSyncStateV1> {
  const prev = await loadPendingChainSync(syncEngine);
  const next: PendingChainSyncStateV1 = {
    pendingManifestUri: null,
    pendingCount: 0,
    lastSyncedManifestUri: manifestUri,
    lastSyncedAt: Date.now(),
    pendingTags: [],
  };
  await syncEngine.getLocalRepo().savePendingSyncState(next);
  const driver = syncEngine.getStorageDriver();
  if (prev.lastSyncedManifestUri && prev.lastSyncedManifestUri !== manifestUri) {
    void driver.deleteUri?.(prev.lastSyncedManifestUri).catch(() => null);
  }
  if (
    prev.pendingManifestUri &&
    prev.pendingManifestUri !== manifestUri &&
    prev.pendingManifestUri !== prev.lastSyncedManifestUri
  ) {
    void driver.deleteUri?.(prev.pendingManifestUri).catch(() => null);
  }
  return next;
}

export async function syncPendingManifestToChain(
  syncEngine: LocalFirstSyncEngine,
  bindingService: DotnsBindingService
): Promise<Result<ChainSyncReceipt, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const manifest = manifestRes.ok ? manifestRes.value : null;
  if (!manifest) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  const prev = await loadPendingChainSync(syncEngine);
  if (prev.lastSyncedManifestUri) {
    const conflictRes = await detectRemoteManifestConflict({
      driver: syncEngine.getStorageDriver(),
      remoteManifestUri: prev.lastSyncedManifestUri,
      localManifest: manifest,
      timeoutMs: 3000,
    });
    if (conflictRes.ok && conflictRes.value.conflict && conflictRes.value.remoteManifest) {
      return appErr(
        'VERSION_CONFLICT',
        `检测到另一台设备已更新目录（远端 #${conflictRes.value.remoteSeq} > 本机 #${conflictRes.value.localSeq}），请先合并后再同步`,
        {
          localManifest: manifest,
          remoteManifest: conflictRes.value.remoteManifest,
          localSeq: conflictRes.value.localSeq,
          remoteSeq: conflictRes.value.remoteSeq,
        },
        'err.versionConflict',
        { localSeq: conflictRes.value.localSeq, remoteSeq: conflictRes.value.remoteSeq }
      );
    }
  }
  let targetUri = prev.pendingManifestUri;
  let activeManifest = manifest;

  if (!targetUri) {
    const snapRes = await syncEngine.initOrUpdateSpaceManifest({
      dotName: manifest.dotName,
      profile: manifest.profile,
      storageConfig: manifest.storageConfig,
      ...(manifest.redirectTo ? { redirectTo: manifest.redirectTo } : {}),
    });
    if (!snapRes.ok) return snapRes;
    targetUri = snapRes.value.manifestUri;
    activeManifest = snapRes.value.manifest;
  }

  const gossipTags =
    prev.pendingTags.length > 0
      ? prev.pendingTags.slice(0, 6)
      : activeManifest.profile.interests.slice(0, 4);

  const ptrRes = await bindingService.publishSpaceSnapshot({
    dotName: activeManifest.dotName,
    manifestUri: targetUri,
    interests: activeManifest.profile.interests,
    gossipTags,
  });
  if (!ptrRes.ok) return ptrRes;

  const nextState = await markManifestSyncedOnChain(syncEngine, targetUri);
  return ok({
    manifest: activeManifest,
    manifestUri: targetUri,
    syncedCount: Math.max(1, prev.pendingCount),
    state: nextState,
  });
}
