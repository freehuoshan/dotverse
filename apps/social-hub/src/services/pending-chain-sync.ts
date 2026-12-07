import { appErr, ok, type AppError, type Result, type SpaceManifestV1 } from '@research/shared-types';
import {
  computeNamehash,
  isSameAccountAddress,
  type DotnsBindingService,
  type PolkadotProductAdapter,
} from '@research/sdk-adapter';
import {
  computeContentSha256,
  detectRemoteManifestConflict,
  type LocalFirstSyncEngine,
  type PendingChainSyncStateV1,
} from '@research/storage-drivers';
import { createDriverByType } from './content-reader.js';

export interface ManifestConflictState {
  readonly localManifest: SpaceManifestV1;
  readonly remoteManifest: SpaceManifestV1;
  readonly remoteManifestUri: string;
  readonly localSeq: number;
  readonly remoteSeq: number;
}

export function identifyRemoteManifest(uri: string, manifest: SpaceManifestV1) {
  return { uri, fingerprint: computeContentSha256(JSON.stringify(manifest)) };
}

export async function readWorkspaceRemoteConflict(
  adapter: PolkadotProductAdapter,
  localManifest: SpaceManifestV1,
  pending: PendingChainSyncStateV1,
  preferredRemoteUri?: string | null
): Promise<Result<ManifestConflictState | null, AppError>> {
  let remoteManifestUri = preferredRemoteUri?.trim() || '';
  if (!remoteManifestUri) {
    const node = computeNamehash(localManifest.dotName);
    if (!node.ok) return node;
    const record = await adapter.chain.getSpaceRecord(node.value);
    if (!record.ok) return record;
    const account = adapter.getCurrentAccount();
    if (record.value && account && isSameAccountAddress(record.value.owner, account.address)) {
      remoteManifestUri = record.value.manifestUri;
    }
  }
  remoteManifestUri ||= pending.lastSyncedManifestUri ?? '';
  if (!remoteManifestUri || remoteManifestUri === pending.pendingManifestUri) return ok(null);

  const checked = await detectRemoteManifestConflict({
    driver: createDriverByType(localManifest.storageConfig.primaryDriver, adapter),
    remoteManifestUri,
    localManifest,
    requireFreshRemote: true,
    isConflict: (remote) => {
      const resolved = pending.resolvedRemoteManifest;
      if (resolved?.uri === remoteManifestUri) {
        return resolved.fingerprint !== identifyRemoteManifest(remoteManifestUri, remote).fingerprint;
      }
      const pointerMoved = pending.lastSyncedManifestUri !== null &&
        remoteManifestUri !== pending.lastSyncedManifestUri;
      return pointerMoved || (remote.manifestSeq ?? 0) > (localManifest.manifestSeq ?? 0);
    },
  });
  if (!checked.ok) return checked;
  const { remoteManifest, localSeq, remoteSeq } = checked.value;
  return ok(remoteManifest ? { localManifest, remoteManifest, remoteManifestUri, localSeq, remoteSeq } : null);
}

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
  deltaCount = 1,
  resolvedRemoteManifest?: PendingChainSyncStateV1['resolvedRemoteManifest']
): Promise<PendingChainSyncStateV1> {
  const prev = await loadPendingChainSync(syncEngine);
  const supersededPending = prev.pendingManifestUri;
  const mergedTags = Array.from(new Set([...prev.pendingTags, ...tags])).slice(0, 12);
  const resolved = resolvedRemoteManifest ?? prev.resolvedRemoteManifest;
  const next: PendingChainSyncStateV1 = {
    pendingManifestUri: manifestUri,
    pendingCount: prev.pendingCount + Math.max(1, deltaCount),
    lastSyncedManifestUri: prev.lastSyncedManifestUri,
    lastSyncedAt: prev.lastSyncedAt,
    pendingTags: mergedTags,
    ...(resolved ? { resolvedRemoteManifest: resolved } : {}),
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
  manifestUri: string,
  options?: { readonly preservePreviousSyncedUri?: boolean; readonly activeDotName?: string }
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
  if (options?.preservePreviousSyncedUri) return next;
  const driver = syncEngine.getStorageDriver();
  const dotScope = options?.activeDotName?.trim().toLowerCase();
  const sameSpaceUri = (uri: string) => !dotScope || uri.toLowerCase().includes(dotScope);
  if (prev.lastSyncedManifestUri && prev.lastSyncedManifestUri !== manifestUri && sameSpaceUri(prev.lastSyncedManifestUri)) {
    void driver.deleteUri?.(prev.lastSyncedManifestUri).catch(() => null);
  }
  if (
    prev.pendingManifestUri &&
    prev.pendingManifestUri !== manifestUri &&
    prev.pendingManifestUri !== prev.lastSyncedManifestUri &&
    sameSpaceUri(prev.pendingManifestUri)
  ) {
    void driver.deleteUri?.(prev.pendingManifestUri).catch(() => null);
  }
  return next;
}

export async function syncPendingManifestToChain(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  bindingService: DotnsBindingService
): Promise<Result<ChainSyncReceipt, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const manifest = manifestRes.ok ? manifestRes.value : null;
  if (!manifest) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  const prev = await loadPendingChainSync(syncEngine);
  const conflictRes = await readWorkspaceRemoteConflict(adapter, manifest, prev);
  if (!conflictRes.ok) return conflictRes;
  if (conflictRes.value) {
    const { localSeq, remoteSeq } = conflictRes.value;
    return appErr(
      'VERSION_CONFLICT',
      `检测到另一台设备已更新目录（远端 #${remoteSeq}，本机 #${localSeq}），请先处理冲突再同步`,
      conflictRes.value,
      'err.versionConflict',
      { localSeq, remoteSeq }
    );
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

  const nextState = await markManifestSyncedOnChain(syncEngine, targetUri, { activeDotName: activeManifest.dotName });
  return ok({
    manifest: activeManifest,
    manifestUri: targetUri,
    syncedCount: Math.max(1, prev.pendingCount),
    state: nextState,
  });
}
