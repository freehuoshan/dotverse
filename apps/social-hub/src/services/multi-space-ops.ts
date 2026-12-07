import {
  appErr,
  ok,
  validateSpaceManifestV1,
  type AppError,
  type Result,
  type SpaceManifestV1,
  type SpaceRecordV1,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';
import {
  CANONICAL_HUB_DOMAIN,
  isSameAccountAddress,
  type PolkadotProductAdapter,
} from '@research/sdk-adapter';
import type {
  ExternalContentStorageDriver,
  LocalFirstSyncEngine,
  PendingChainSyncStateV1,
} from '@research/storage-drivers';
import { createDriverByType, createDriverFromByosSettings } from './content-reader.js';
import { markManifestSyncedOnChain, recordPendingManifestChange } from './pending-chain-sync.js';

export const CANONICAL_HOST_APP_URL = `polkadot://app.${CANONICAL_HUB_DOMAIN}/`;

/**
 * Inside Polkadot Host, root `dotversehub30.dot` and `app.dotversehub30.dot` are separate sandbox
 * origins. When opened on the root domain without a standalone `?space=` target, guide users to
 * `polkadot://app.dotversehub30.dot/` so caches and Host entropy never split across two origins.
 */
export function detectCanonicalHostEntryRedirect(params: {
  readonly adapterMode: 'host' | 'mock';
  readonly hostDomain: string | null;
  readonly standaloneTarget: string | null;
}): string | null {
  if (params.adapterMode !== 'host' || params.standaloneTarget) return null;
  const clean = params.hostDomain?.trim().toLowerCase() ?? '';
  if (clean === CANONICAL_HUB_DOMAIN) return CANONICAL_HOST_APP_URL;
  return null;
}

/** Lists all on-chain SpaceRegistry records owned by the active account, deduplicated by dotName (newest first). */
export async function listOwnedSpacesOnChain(
  adapter: PolkadotProductAdapter
): Promise<readonly SpaceRecordV1[]> {
  const account = adapter.getCurrentAccount();
  if (!account) return [];
  let listRes = await adapter.chain.listSpaceRecords();
  if (!listRes.ok) {
    await new Promise((r) => setTimeout(r, 400));
    listRes = await adapter.chain.listSpaceRecords();
  }
  if (!listRes.ok) return [];
  const byName = new Map<string, SpaceRecordV1>();
  const sorted = listRes.value
    .filter((r) => isSameAccountAddress(r.owner, account.address))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  for (const rec of sorted) {
    const key = rec.dotName.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, rec);
  }
  return Array.from(byName.values());
}

/**
 * Plan A auto-decrypt: when local BYOS settings are absent (new device / fresh origin) and the
 * space manifest contains an `encryptedByosVault`, decrypt it locally via Host RFC-0007
 * `deriveEntropy` and automatically activate the user's BYOS driver with 0 manual re-entry.
 */
export async function tryAutoRestoreByosVault(params: {
  readonly adapter: PolkadotProductAdapter;
  readonly syncEngine: LocalFirstSyncEngine;
  readonly manifest: SpaceManifestV1 | null;
  readonly currentByos: UserByosStorageSettingsV1 | null;
  readonly overwritePolicy?: 'only-if-missing' | 'if-newer' | 'always-if-different';
}): Promise<{
  readonly byos: UserByosStorageSettingsV1 | null;
  readonly driver: ExternalContentStorageDriver;
  readonly restored: boolean;
}> {
  const currentDriver = params.syncEngine.getStorageDriver();
  const policy = params.overwritePolicy ?? 'only-if-missing';
  if (policy === 'only-if-missing' && params.currentByos?.mode === 'byos') {
    return { byos: params.currentByos, driver: currentDriver, restored: false };
  }
  const vault = params.manifest?.encryptedByosVault;
  if (!vault || !params.adapter.decryptByosSettingsVault) {
    return { byos: params.currentByos, driver: currentDriver, restored: false };
  }
  const dec = await params.adapter.decryptByosSettingsVault(vault);
  if (!dec.ok) {
    return { byos: params.currentByos, driver: currentDriver, restored: false };
  }
  const cur = params.currentByos;
  if (cur?.mode === 'byos') {
    const sameTarget =
      cur.driverType === dec.value.driverType &&
      cur.publicGatewayPrefix === dec.value.publicGatewayPrefix &&
      (cur.uploadEndpoint ?? '') === (dec.value.uploadEndpoint ?? '') &&
      (cur.r2AccessKeyId ?? '') === (dec.value.r2AccessKeyId ?? '') &&
      (cur.r2SecretAccessKey ?? '') === (dec.value.r2SecretAccessKey ?? '') &&
      (cur.authorizationToken ?? '') === (dec.value.authorizationToken ?? '');
    if (sameTarget) {
      return { byos: cur, driver: currentDriver, restored: false };
    }
    if (policy === 'if-newer' && dec.value.updatedAt <= cur.updatedAt) {
      return { byos: cur, driver: currentDriver, restored: false };
    }
  }
  await params.syncEngine.saveByosSettings(dec.value);
  const nextDriver = createDriverFromByosSettings(dec.value, dec.value.driverType, params.adapter);
  params.syncEngine.setStorageDriver(nextDriver);
  return { byos: dec.value, driver: nextDriver, restored: true };
}

/**
 * Refreshes the active space's manifest after saving BYOS settings so the encrypted cross-device
 * vault is written (or removed when opted out) and queued for 1-click chain pointer sync.
 */
export async function refreshActiveManifestVaultAfterByosSave(
  syncEngine: LocalFirstSyncEngine
): Promise<{ readonly manifest: SpaceManifestV1; readonly manifestUri: string } | null> {
  const curRes = await syncEngine.getLocalManifest();
  const cur = curRes.ok ? curRes.value : null;
  if (!cur) return null;
  const driver = syncEngine.getStorageDriver();
  const snap = await syncEngine.initOrUpdateSpaceManifest({
    dotName: cur.dotName,
    profile: cur.profile,
    storageConfig: { primaryDriver: driver.driverType, publicGatewayPrefix: driver.gatewayPrefix },
    ...(cur.redirectTo ? { redirectTo: cur.redirectTo } : {}),
  });
  if (!snap.ok) return null;
  await recordPendingManifestChange(syncEngine, snap.value.manifestUri, cur.profile.interests.slice(0, 4), 1);
  return { manifest: snap.value.manifest, manifestUri: snap.value.manifestUri };
}

export interface SwitchedSpaceContext {
  readonly manifest: SpaceManifestV1;
  readonly byos: UserByosStorageSettingsV1 | null;
  readonly driver: ExternalContentStorageDriver;
  readonly chainManifestUri: string;
  readonly pendingSync: PendingChainSyncStateV1;
  readonly vaultRestoredFromManifest: boolean;
}

async function checkSpaceSwitchPending(syncEngine: LocalFirstSyncEngine): Promise<Result<void, AppError>> {
  const pending = await syncEngine.getLocalRepo().loadPendingSyncState();
  if (!pending.ok) return pending;
  if (pending.value && (pending.value.pendingCount > 0 || pending.value.pendingManifestUri)) {
    return appErr('VERSION_CONFLICT', '请先同步当前空间的修改，再切换空间。', undefined, 'err.spaceSwitchPending');
  }
  return ok(undefined);
}

/** Switches the active workspace on this device to another `.dot` space owned by the same account. */
export async function switchActiveOwnedSpace(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  record: SpaceRecordV1
): Promise<Result<SwitchedSpaceContext, AppError>> {
  const ready = await checkSpaceSwitchPending(syncEngine);
  if (!ready.ok) return ready;
  const reader = createDriverByType('arweave', adapter);
  const remoteRes = await reader.getJson<unknown>(record.manifestUri, undefined, { fresh: true });
  if (!remoteRes.ok) return remoteRes;
  const valid = validateSpaceManifestV1(remoteRes.value);
  if (!valid.ok) return valid;
  return syncEngine.runSerialized(async () => {
    // A save may have completed while downloading the target's manifest.
    const stillReady = await checkSpaceSwitchPending(syncEngine);
    if (!stillReady.ok) return stillReady;
    const hydrated = await syncEngine.hydrateLocalManifest(valid.value);
    if (!hydrated.ok) return hydrated;
    const pendingSync = await markManifestSyncedOnChain(syncEngine, record.manifestUri, { preservePreviousSyncedUri: true });
    const byosRes = await syncEngine.loadByosSettings();
    const vaultRes = await tryAutoRestoreByosVault({
      adapter, syncEngine, manifest: valid.value, currentByos: byosRes.ok ? byosRes.value : null,
      overwritePolicy: 'always-if-different',
    });
    return ok({
      manifest: valid.value, byos: vaultRes.byos, driver: vaultRes.driver,
      chainManifestUri: record.manifestUri, pendingSync, vaultRestoredFromManifest: vaultRes.restored,
    });
  });
}

/**
 * Reconciles an already-initialized device's local manifest with the latest on-chain SpaceRegistry
 * pointer for the same `.dot` space. When another device pushed a newer `manifestUri` (e.g. after
 * configuring R2 + encrypted BYOS vault on macOS), fast-forwards clean local state and auto-decrypts
 * the BYOS vault even if this device already had an older local manifest cached (v2.1.4).
 */
export async function reconcileLocalWithOnChainSpace(params: {
  readonly adapter: PolkadotProductAdapter;
  readonly syncEngine: LocalFirstSyncEngine;
  readonly localManifest: SpaceManifestV1;
  readonly ownedSpaces: readonly SpaceRecordV1[];
  readonly currentByos: UserByosStorageSettingsV1 | null;
  readonly pendingSync: PendingChainSyncStateV1;
}): Promise<{
  readonly manifest: SpaceManifestV1;
  readonly byos: UserByosStorageSettingsV1 | null;
  readonly driver: ExternalContentStorageDriver;
  readonly restoredFromChain: boolean;
  readonly vaultRestoredFromManifest: boolean;
  readonly chainManifestUri: string | null;
  readonly pendingSync: PendingChainSyncStateV1;
}> {
  const { adapter, syncEngine, localManifest, ownedSpaces, currentByos, pendingSync } = params;
  const matched = ownedSpaces.find(
    (s) => s.dotName.trim().toLowerCase() === localManifest.dotName.trim().toLowerCase()
  );
  const chainUri = matched?.manifestUri ?? pendingSync.lastSyncedManifestUri;
  const needsRemoteCheck = Boolean(
    matched?.manifestUri &&
      (matched.manifestUri !== pendingSync.lastSyncedManifestUri ||
        (currentByos?.mode !== 'byos' && !localManifest.encryptedByosVault))
  );

  if (needsRemoteCheck && matched) {
    const reader = createDriverByType('arweave', adapter);
    const remoteRes = await reader.getJson<unknown>(matched.manifestUri, undefined, { fresh: true });
    if (remoteRes.ok) {
      const valid = validateSpaceManifestV1(remoteRes.value);
      if (valid.ok && valid.value.dotName.toLowerCase() === localManifest.dotName.toLowerCase()) {
        const remote = valid.value;
        const localSeq = localManifest.manifestSeq ?? 0;
        const remoteSeq = remote.manifestSeq ?? 0;
        const remoteHasVault = Boolean(remote.encryptedByosVault);
        const shouldFastForward =
          pendingSync.pendingCount === 0 &&
          (remoteSeq > localSeq ||
            (remoteSeq === localSeq &&
              (remote.updatedAt > localManifest.updatedAt ||
                (remoteHasVault && !localManifest.encryptedByosVault))));
        if (shouldFastForward) {
          await syncEngine.hydrateLocalManifest(remote);
          const syncedState = await markManifestSyncedOnChain(syncEngine, matched.manifestUri, { preservePreviousSyncedUri: true });
          const vaultRes = await tryAutoRestoreByosVault({
            adapter, syncEngine, manifest: remote, currentByos, overwritePolicy: 'if-newer',
          });
          return {
            manifest: remote,
            byos: vaultRes.byos,
            driver: vaultRes.driver,
            restoredFromChain: true,
            vaultRestoredFromManifest: vaultRes.restored,
            chainManifestUri: matched.manifestUri,
            pendingSync: syncedState,
          };
        }
        const vaultSource = remoteHasVault && currentByos?.mode !== 'byos' ? remote : localManifest;
        const vaultRes = await tryAutoRestoreByosVault({ adapter, syncEngine, manifest: vaultSource, currentByos });
        return {
          manifest: localManifest,
          byos: vaultRes.byos,
          driver: vaultRes.driver,
          restoredFromChain: false,
          vaultRestoredFromManifest: vaultRes.restored,
          chainManifestUri: matched.manifestUri,
          pendingSync,
        };
      }
    }
  }

  const vaultRes = await tryAutoRestoreByosVault({ adapter, syncEngine, manifest: localManifest, currentByos });
  return {
    manifest: localManifest,
    byos: vaultRes.byos,
    driver: vaultRes.driver,
    restoredFromChain: false,
    vaultRestoredFromManifest: vaultRes.restored,
    chainManifestUri: chainUri,
    pendingSync,
  };
}
