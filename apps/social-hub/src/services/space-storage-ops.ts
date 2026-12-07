import {
  appErr,
  ok,
  validateDynamicExternalUrl,
  validateSpaceManifestV1,
  type AppError,
  type ArticleDocumentV1,
  type AttachmentRefV1,
  type BookNoteDocumentV1,
  type ContentVisibility,
  type Result,
  type SpaceManifestV1,
  type SpaceRecordV1,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';
import type { DotnsBindingService, PolkadotProductAdapter } from '@research/sdk-adapter';
import {
  provisionCloudflareR2OneClick,
  type ExternalContentStorageDriver,
  type LocalFirstSyncEngine,
  type PendingChainSyncStateV1,
  type PublishSnapshotResult,
  type R2AutoProvisionResult,
  type StorageMigrationResult,
} from '@research/storage-drivers';
import {
  createDriverByType,
  createDriverFromByosSettings,
  resolveEncryptionContextForVisibility,
} from './content-reader.js';
import {
  EMPTY_PENDING_SYNC,
  loadPendingChainSync,
  markManifestSyncedOnChain,
  recordPendingManifestChange,
} from './pending-chain-sync.js';
import { listOwnedSpacesOnChain, reconcileLocalWithOnChainSpace, tryAutoRestoreByosVault } from './multi-space-ops.js';
import { validateByosCompleteness } from './migration-ui-ops.js';

export interface SyncedAccountContext {
  readonly manifest: SpaceManifestV1 | null;
  readonly byos: UserByosStorageSettingsV1 | null;
  readonly driver: ExternalContentStorageDriver;
  readonly restoredFromChain: boolean;
  readonly vaultRestoredFromManifest: boolean;
  readonly ownedSpaces: readonly SpaceRecordV1[];
  readonly chainManifestUri: string | null;
  readonly pendingSync: PendingChainSyncStateV1;
}

export function validateByosSettingsUrls(
  settings: UserByosStorageSettingsV1
): Result<true, AppError> {
  const completeCheck = validateByosCompleteness(settings);
  if (!completeCheck.ok) return completeCheck;
  const prefixCheck = validateDynamicExternalUrl(settings.publicGatewayPrefix);
  if (!prefixCheck.ok) return prefixCheck;
  if (settings.uploadEndpoint) {
    const epCheck = validateDynamicExternalUrl(settings.uploadEndpoint);
    if (!epCheck.ok) return epCheck;
  }
  return ok(true);
}

export async function syncAccountSpaceContext(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine
): Promise<SyncedAccountContext> {
  const fallbackDriver = createDriverByType('r2', adapter);
  const account = adapter.getCurrentAccount();
  if (!account) {
    return {
      manifest: null, byos: null, driver: fallbackDriver, restoredFromChain: false,
      vaultRestoredFromManifest: false, ownedSpaces: [], chainManifestUri: null, pendingSync: EMPTY_PENDING_SYNC,
    };
  }
  const byosRes = await syncEngine.loadByosSettings();
  const byos = byosRes.ok ? byosRes.value : null;
  const driver = createDriverFromByosSettings(byos, byos?.driverType ?? 'r2', adapter);
  syncEngine.setStorageDriver(driver);

  const [pendingSync, localRes, ownedSpaces] = await Promise.all([
    loadPendingChainSync(syncEngine),
    syncEngine.getLocalManifest(),
    listOwnedSpacesOnChain(adapter),
  ]);
  if (localRes.ok && localRes.value) {
    const rec = await reconcileLocalWithOnChainSpace({
      adapter, syncEngine, localManifest: localRes.value, ownedSpaces, currentByos: byos, pendingSync,
    });
    return { ...rec, ownedSpaces };
  }

  const owned = ownedSpaces[0];
  if (!owned) {
    return {
      manifest: null, byos, driver, restoredFromChain: false,
      vaultRestoredFromManifest: false, ownedSpaces, chainManifestUri: null, pendingSync: EMPTY_PENDING_SYNC,
    };
  }

  const reader = createDriverByType('arweave', adapter);
  const remoteRes = await reader.getJson<unknown>(owned.manifestUri);
  if (!remoteRes.ok) {
    return {
      manifest: null, byos, driver, restoredFromChain: false,
      vaultRestoredFromManifest: false, ownedSpaces, chainManifestUri: owned.manifestUri, pendingSync: EMPTY_PENDING_SYNC,
    };
  }
  const valid = validateSpaceManifestV1(remoteRes.value);
  if (!valid.ok) {
    return {
      manifest: null, byos, driver, restoredFromChain: false,
      vaultRestoredFromManifest: false, ownedSpaces, chainManifestUri: owned.manifestUri, pendingSync: EMPTY_PENDING_SYNC,
    };
  }
  await syncEngine.hydrateLocalManifest(valid.value);
  const syncedState = await markManifestSyncedOnChain(syncEngine, owned.manifestUri, { preservePreviousSyncedUri: true });
  const vaultRes = await tryAutoRestoreByosVault({ adapter, syncEngine, manifest: valid.value, currentByos: byos });
  return {
    manifest: valid.value, byos: vaultRes.byos, driver: vaultRes.driver, restoredFromChain: true,
    vaultRestoredFromManifest: vaultRes.restored, ownedSpaces,
    chainManifestUri: owned.manifestUri, pendingSync: syncedState,
  };
}

export async function executeStorageMigration(params: {
  readonly adapter: PolkadotProductAdapter;
  readonly syncEngine: LocalFirstSyncEngine;
  readonly bindingService: DotnsBindingService;
  readonly settings: UserByosStorageSettingsV1;
  readonly onProgress?: (step: string) => void;
  readonly skipMediaUris?: ReadonlySet<string>;
  readonly skipUnreachableItems?: boolean;
}): Promise<Result<{ result: StorageMigrationResult; driver: ExternalContentStorageDriver }, AppError>> {
  const validUrls = validateByosSettingsUrls(params.settings);
  if (!validUrls.ok) return validUrls;

  const newDriver = createDriverFromByosSettings(params.settings, params.settings.driverType, params.adapter);
  const migRes = await params.syncEngine.migrateAllContentToDriver(
    newDriver, { primaryDriver: params.settings.driverType, publicGatewayPrefix: newDriver.gatewayPrefix }, params.onProgress,
    {
      targetByosSettings: params.settings,
      ...(params.skipMediaUris ? { skipMediaUris: params.skipMediaUris } : {}),
      ...(params.skipUnreachableItems ? { skipUnreachableItems: true } : {}),
    }
  );
  if (!migRes.ok) return migRes;
  await params.syncEngine.saveByosSettings(params.settings);
  params.syncEngine.setStorageDriver(newDriver);
  await recordPendingManifestChange(params.syncEngine, migRes.value.manifestUri, migRes.value.manifest.profile.interests.slice(0, 4), 1);

  params.onProgress?.('正在将新存储的 space-manifest.json 指针更新至 Asset Hub 轻索引...');
  const ptrRes = await params.bindingService.publishSpaceSnapshot({
    dotName: migRes.value.manifest.dotName,
    manifestUri: migRes.value.manifestUri,
    interests: migRes.value.manifest.profile.interests,
    gossipTags: migRes.value.manifest.profile.interests.slice(0, 4),
  });
  if (!ptrRes.ok) return ptrRes;
  await markManifestSyncedOnChain(params.syncEngine, migRes.value.manifestUri, { activeDotName: migRes.value.manifest.dotName });
  return ok({ result: migRes.value, driver: newDriver });
}

export async function executeR2AutoProvision(params: {
  readonly adapter: PolkadotProductAdapter;
  readonly syncEngine: LocalFirstSyncEngine;
  readonly apiToken: string;
  readonly provisionerEndpoint: string;
  readonly bucketName?: string;
  readonly onProgress?: (step: string) => void;
}): Promise<Result<{ provisioned: R2AutoProvisionResult; driver: ExternalContentStorageDriver; latencyMs: number }, AppError>> {
  const provRes = await provisionCloudflareR2OneClick({
    apiToken: params.apiToken,
    provisionerEndpoint: params.provisionerEndpoint,
    ...(params.bucketName ? { bucketName: params.bucketName } : {}),
    ...(params.onProgress ? { onProgress: params.onProgress } : {}),
  });
  if (!provRes.ok) return provRes;

  params.onProgress?.('正在验证新 R2 桶的写入、公开读取与清理连通性...');
  const driver = createDriverFromByosSettings(provRes.value.settings, 'r2', params.adapter);
  let probe = await driver.testConnection();
  for (let retry = 0; retry < 2 && !probe.ok; retry += 1) {
    const isAuthErr = probe.error.message.includes('认证被拒') || probe.error.message.includes('HTTP 401') || probe.error.message.includes('HTTP 403');
    if (isAuthErr) break;
    await new Promise((r) => setTimeout(r, 1500));
    probe = await driver.testConnection();
  }
  if (!probe.ok) return probe;

  await params.syncEngine.saveByosSettings(provRes.value.settings);
  params.syncEngine.setStorageDriver(driver);
  return ok({ provisioned: provRes.value, driver, latencyMs: probe.value.latencyMs });
}

let articleIdSeq = 0;
const nextSpaceItemId = (prefix: string, now: number) => `${prefix}_${now}_${(articleIdSeq = (articleIdSeq + 1) % 10000)}`;

export interface PublishArticleInput {
  readonly existingId?: string; readonly title: string; readonly summary: string;
  readonly tags: readonly string[]; readonly markdownBody: string; readonly attachments?: readonly AttachmentRefV1[];
  readonly visibility: ContentVisibility; readonly circleId?: string;
}

export async function publishArticleToSpace(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  _bindingService: DotnsBindingService,
  params: PublishArticleInput
): Promise<Result<PublishSnapshotResult, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const currentManifest = manifestRes.ok ? manifestRes.value : null;
  const account = adapter.getCurrentAccount();
  if (!currentManifest || !account) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  const now = Date.now();
  const article: ArticleDocumentV1 = {
    schemaVersion: 1,
    id: params.existingId ?? nextSpaceItemId('art', now),
    authorDotName: currentManifest.dotName,
    authorAddress: account.address,
    title: params.title,
    tags: params.tags,
    markdownBody: params.markdownBody,
    ...(params.attachments && params.attachments.length > 0 ? { attachments: params.attachments } : {}),
    createdAt: now,
    updatedAt: now,
  };
  const encCtx = await resolveEncryptionContextForVisibility(
    adapter,
    params.visibility,
    params.circleId
  );
  if (!encCtx.ok) return encCtx;
  const pubRes = await syncEngine.publishArticle({
    article,
    summary: params.summary,
    visibility: params.visibility,
    ...encCtx.value,
  });
  if (!pubRes.ok) return pubRes;
  await recordPendingManifestChange(syncEngine, pubRes.value.manifestUri, params.tags, 1);
  return pubRes;
}

export interface PublishBookNoteInput {
  readonly bookTitle: string;
  readonly bookAuthor: string;
  readonly bookIdentifier: string;
  readonly rating: 1 | 2 | 3 | 4 | 5;
  readonly quoteHighlight: string;
  readonly markdownReview: string;
  readonly tags: readonly string[];
  readonly visibility?: ContentVisibility;
  readonly circleId?: string;
}

export async function publishBookNoteToSpace(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  _bindingService: DotnsBindingService,
  params: PublishBookNoteInput
): Promise<Result<PublishSnapshotResult, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const currentManifest = manifestRes.ok ? manifestRes.value : null;
  const account = adapter.getCurrentAccount();
  if (!currentManifest || !account) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  const now = Date.now();
  const bookNote: BookNoteDocumentV1 = {
    schemaVersion: 1,
    id: nextSpaceItemId('book', now),
    authorDotName: currentManifest.dotName,
    authorAddress: account.address,
    bookIdentifier: params.bookIdentifier,
    bookTitle: params.bookTitle,
    bookAuthor: params.bookAuthor,
    rating: params.rating,
    highlights: params.quoteHighlight ? [{ quote: params.quoteHighlight }] : [],
    markdownReview: params.markdownReview,
    tags: params.tags,
    createdAt: now,
    updatedAt: now,
  };
  const vis = params.visibility ?? 'public';
  const encCtx = await resolveEncryptionContextForVisibility(adapter, vis, params.circleId);
  if (!encCtx.ok) return encCtx;
  const pubRes = await syncEngine.publishBookNote({
    bookNote,
    visibility: vis,
    ...encCtx.value,
  });
  if (!pubRes.ok) return pubRes;
  await recordPendingManifestChange(syncEngine, pubRes.value.manifestUri, params.tags, 1);
  return pubRes;
}
