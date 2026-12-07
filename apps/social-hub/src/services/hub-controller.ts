import {
  appErr, ok, type AppError, type AttachmentRefV1, type CircleChatStatementV1,
  type CircleMembershipEntryV1, type ContentIndexEntryV1, type ContentVisibility,
  type PresenceStateV1, type Result, type SpaceProfileV1, type SpaceRecordV1,
  type StorageDriverType, type UserByosStorageSettingsV1,
} from '@research/shared-types';
import {
  CANONICAL_HUB_DOMAIN, DotnsBindingService,
  type PocketCardValidationReceipt, type PolkadotProductAdapter,
} from '@research/sdk-adapter';
import {
  LocalFirstSyncEngine, type BlobSource, type ExternalContentStorageDriver, type MarkdownNoteImportInput,
  type MigrationPlanV1, type PendingChainSyncStateV1, type PublishSnapshotResult, type StorageMigrationResult,
} from '@research/storage-drivers';
import {
  loadPendingChainSync, markManifestSyncedOnChain, recordPendingManifestChange,
  syncPendingManifestToChain, type ChainSyncReceipt,
} from './pending-chain-sync.js';
import {
  createDriverByType, createDriverFromByosSettings, fetchAndOpenContentItem,
  type ReadableContentDocument,
} from './content-reader.js';
import {
  matchAndDiscoverSpaces, type DiscoveredSpaceCard, type DiscoveryQueryOptions,
} from './discovery-matcher.js';
import {
  batchImportMarkdownNotesAndSyncChain, generateAndSyncPocketCard,
  publishBookListToSpaceAndChain, publishMediaPostToSpaceAndChain,
  publishShortPostToSpaceAndChain, publishVideoPostToSpaceAndChain,
  recordCircleMembershipInManifest, setSpaceRedirectAndSyncChain,
  type CreateBookListParams, type CreateMediaPostParams,
  type CreateShortPostParams, type CreateVideoPostParams,
} from './m3-space-ops.js';
import {
  executeR2AutoProvision, executeStorageMigration, publishArticleToSpace, publishBookNoteToSpace,
  syncAccountSpaceContext, validateByosSettingsUrls,
  type PublishArticleInput, type PublishBookNoteInput, type SyncedAccountContext,
} from './space-storage-ops.js';
import { hubDiagnostics, installGlobalDiagnosticsHandle, registerDiagnosticsContextProvider } from './diagnostics.js';
import { runUiMigrationPreflight } from './migration-ui-ops.js';
import {
  refreshActiveManifestVaultAfterByosSave, switchActiveOwnedSpace, type SwitchedSpaceContext,
} from './multi-space-ops.js';
import {
  probeWorkspaceRemoteConflict,
  resolveWorkspaceRemoteConflict,
  type ConflictResolutionStrategy,
  type ManifestConflictState,
} from './conflict-ops.js';

export type {
  ChainSyncReceipt, ConflictResolutionStrategy, CreateBookListParams, CreateMediaPostParams,
  DiscoveredSpaceCard, DiscoveryQueryOptions, ManifestConflictState, MarkdownNoteImportInput,
  PendingChainSyncStateV1, PocketCardValidationReceipt, ReadableContentDocument,
  SwitchedSpaceContext, SyncedAccountContext,
};

export class SocialHubController {
  readonly adapter: PolkadotProductAdapter;
  readonly bindingService: DotnsBindingService;
  readonly syncEngine: LocalFirstSyncEngine;
  private activeDriver: ExternalContentStorageDriver;
  private activeByos: UserByosStorageSettingsV1 | null = null;

  constructor(adapter: PolkadotProductAdapter) {
    this.adapter = adapter;
    this.bindingService = new DotnsBindingService(adapter);
    this.activeDriver = createDriverByType('r2', adapter);
    this.syncEngine = new LocalFirstSyncEngine(adapter, this.activeDriver);
    installGlobalDiagnosticsHandle('2.1.11');
    registerDiagnosticsContextProvider(() => ({
      adapterMode: this.adapter.mode,
      account: this.adapter.getCurrentAccount()?.address ?? null,
      driverType: this.activeDriver.driverType,
      gatewayPrefix: this.activeDriver.gatewayPrefix,
      isByosLive: this.activeDriver.isByosLive,
    }));
  }

  getActiveByosSettings(): UserByosStorageSettingsV1 | null { return this.activeByos; }

  async syncAccountContext(): Promise<SyncedAccountContext> {
    const ctx = await syncAccountSpaceContext(this.adapter, this.syncEngine);
    this.activeByos = ctx.byos; this.activeDriver = ctx.driver;
    hubDiagnostics.record({ action: 'account.sync', ok: true, meta: { dotName: ctx.manifest?.dotName, items: ctx.manifest?.items.length ?? 0, restored: ctx.restoredFromChain, pending: ctx.pendingSync.pendingCount } });
    return ctx;
  }

  async configureByosStorage(settings: UserByosStorageSettingsV1): Promise<Result<UserByosStorageSettingsV1, AppError>> {
    return hubDiagnostics.traceResult('storage.configure', async () => {
      const valid = validateByosSettingsUrls(settings);
      if (!valid.ok) return valid;
      const saved = await this.syncEngine.saveByosSettings(settings);
      if (!saved.ok) return saved;
      this.activeByos = settings;
      this.activeDriver = createDriverFromByosSettings(settings, settings.driverType, this.adapter);
      this.syncEngine.setStorageDriver(this.activeDriver);
      await refreshActiveManifestVaultAfterByosSave(this.syncEngine).catch(() => null);
      return ok(settings);
    }, { driverType: settings.driverType, mode: settings.mode, gatewayPrefix: settings.publicGatewayPrefix });
  }

  async switchOwnedSpace(record: SpaceRecordV1): Promise<Result<SwitchedSpaceContext, AppError>> {
    return hubDiagnostics.traceResult('space.switchOwned', async () => {
      const res = await switchActiveOwnedSpace(this.adapter, this.syncEngine, record);
      if (!res.ok) return res;
      this.activeByos = res.value.byos; this.activeDriver = res.value.driver;
      return res;
    }, { dotName: record.dotName });
  }

  async testByosConnection(settings: UserByosStorageSettingsV1): Promise<Result<{ readonly latencyMs: number; readonly mode: 'byos-live' | 'trial-mirror' }, AppError>> {
    return hubDiagnostics.traceResult('storage.test', async () => {
      const valid = validateByosSettingsUrls(settings);
      if (!valid.ok) return valid;
      return createDriverFromByosSettings(settings, settings.driverType, this.adapter).testConnection();
    }, { driverType: settings.driverType, mode: settings.mode });
  }

  async autoProvisionCloudflareR2(params: { readonly apiToken: string; readonly provisionerEndpoint: string; readonly bucketName?: string; readonly onProgress?: (step: string) => void }) {
    return hubDiagnostics.traceResult('storage.r2AutoProvision', async () => {
      const res = await executeR2AutoProvision({ adapter: this.adapter, syncEngine: this.syncEngine, ...params });
      if (!res.ok) return res;
      this.activeByos = res.value.provisioned.settings;
      this.activeDriver = res.value.driver;
      await refreshActiveManifestVaultAfterByosSave(this.syncEngine).catch(() => null);
      return ok({ provisioned: res.value.provisioned, latencyMs: res.value.latencyMs });
    }, { provisionerEndpoint: params.provisionerEndpoint, bucketName: params.bucketName });
  }

  planStorageMigration(settings: UserByosStorageSettingsV1): Promise<Result<MigrationPlanV1, AppError>> {
    return runUiMigrationPreflight({ adapter: this.adapter, syncEngine: this.syncEngine, targetSettings: settings });
  }

  async migrateStorageBackend(
    settings: UserByosStorageSettingsV1,
    onProgress?: (step: string) => void,
    options?: { readonly skipMediaUris?: ReadonlySet<string>; readonly skipUnreachableItems?: boolean }
  ): Promise<Result<StorageMigrationResult, AppError>> {
    return hubDiagnostics.traceResult('storage.migrate', async () => {
      const res = await executeStorageMigration({
        adapter: this.adapter, syncEngine: this.syncEngine, bindingService: this.bindingService,
        settings, ...(onProgress ? { onProgress } : {}),
        ...(options?.skipMediaUris ? { skipMediaUris: options.skipMediaUris } : {}),
        ...(options?.skipUnreachableItems ? { skipUnreachableItems: true } : {}),
      });
      if (!res.ok) return res;
      this.activeByos = settings; this.activeDriver = res.value.driver;
      return ok(res.value.result);
    }, { targetDriver: settings.driverType, targetGateway: settings.publicGatewayPrefix });
  }

  async bindSubnameAndActivateSpace(params: {
    readonly subLabel: string; readonly parentDomain?: string; readonly driverType: StorageDriverType; readonly profile: SpaceProfileV1;
  }): Promise<Result<{ record: SpaceRecordV1; snapshot: PublishSnapshotResult }, AppError>> {
    const parentDomain = params.parentDomain ?? (this.adapter.mode === 'host' ? CANONICAL_HUB_DOMAIN : 'yourapp.dot');
    const priorRes = await this.syncEngine.getLocalManifest();
    const hadPrior = priorRes.ok && Boolean(priorRes.value);
    this.activeDriver = createDriverFromByosSettings(this.activeByos, params.driverType, this.adapter);
    this.syncEngine.setStorageDriver(this.activeDriver);
    const dotName = `${params.subLabel.trim().toLowerCase()}.${parentDomain}`;
    const snapRes = await this.syncEngine.initOrUpdateSpaceManifest({
      dotName, profile: params.profile,
      storageConfig: { primaryDriver: this.activeDriver.driverType, publicGatewayPrefix: this.activeDriver.gatewayPrefix },
    });
    if (!snapRes.ok) return snapRes;
    const bindRes = await this.bindingService.bindSubnameSpace({
      parentDomain, subLabel: params.subLabel, manifestUri: snapRes.value.manifestUri, interests: params.profile.interests,
    });
    if (!bindRes.ok) { if (!hadPrior) await this.syncEngine.getLocalRepo().clearManifest(); return bindRes; }
    await markManifestSyncedOnChain(this.syncEngine, snapRes.value.manifestUri, { activeDotName: snapRes.value.manifest.dotName });
    return ok({ record: bindRes.value, snapshot: snapRes.value });
  }

  async bindStandaloneDotAndActivateSpace(params: {
    readonly dotName: string; readonly driverType: StorageDriverType; readonly profile: SpaceProfileV1; readonly onProgress?: (step: string) => void;
  }): Promise<Result<{ record: SpaceRecordV1; snapshot: PublishSnapshotResult }, AppError>> {
    const priorRes = await this.syncEngine.getLocalManifest();
    const hadPrior = priorRes.ok && Boolean(priorRes.value);
    this.activeDriver = createDriverFromByosSettings(this.activeByos, params.driverType, this.adapter);
    this.syncEngine.setStorageDriver(this.activeDriver);
    const cleanDot = params.dotName.trim().toLowerCase();
    const snapRes = await this.syncEngine.initOrUpdateSpaceManifest({
      dotName: cleanDot, profile: params.profile,
      storageConfig: { primaryDriver: this.activeDriver.driverType, publicGatewayPrefix: this.activeDriver.gatewayPrefix },
    });
    if (!snapRes.ok) return snapRes;
    const upgRes = await this.bindingService.upgradeToStandaloneDot({
      newDotName: cleanDot, newManifestUri: snapRes.value.manifestUri, interests: params.profile.interests,
      displayName: params.profile.displayName, description: params.profile.bio, ...(params.onProgress ? { onProgress: params.onProgress } : {}),
    });
    if (!upgRes.ok) { if (!hadPrior) await this.syncEngine.getLocalRepo().clearManifest(); return upgRes; }
    await markManifestSyncedOnChain(this.syncEngine, snapRes.value.manifestUri, { activeDotName: snapRes.value.manifest.dotName });
    return ok({ record: upgRes.value, snapshot: snapRes.value });
  }

  uploadMediaAttachment(
    name: string,
    mimeType: string,
    source: BlobSource,
    onProgress?: (percent: number, label: string) => void,
    signal?: AbortSignal
  ): Promise<Result<AttachmentRefV1, AppError>> {
    return this.syncEngine.uploadAttachment(name, mimeType, source, onProgress, signal);
  }
  publishArticleAndBroadcast(params: PublishArticleInput): Promise<Result<PublishSnapshotResult, AppError>> { return publishArticleToSpace(this.adapter, this.syncEngine, this.bindingService, params); }
  publishBookNoteAndBroadcast(params: PublishBookNoteInput): Promise<Result<PublishSnapshotResult, AppError>> { return publishBookNoteToSpace(this.adapter, this.syncEngine, this.bindingService, params); }
  publishBookListAndBroadcast(params: CreateBookListParams): Promise<Result<PublishSnapshotResult, AppError>> { return publishBookListToSpaceAndChain(this.adapter, this.syncEngine, this.bindingService, params); }
  publishMediaPostAndBroadcast(params: CreateMediaPostParams): Promise<Result<PublishSnapshotResult, AppError>> { return publishMediaPostToSpaceAndChain(this.adapter, this.syncEngine, this.bindingService, params); }
  publishShortPostAndBroadcast(params: CreateShortPostParams): Promise<Result<PublishSnapshotResult, AppError>> { return publishShortPostToSpaceAndChain(this.adapter, this.syncEngine, params); }
  publishVideoPostAndBroadcast(params: CreateVideoPostParams): Promise<Result<PublishSnapshotResult, AppError>> { return publishVideoPostToSpaceAndChain(this.adapter, this.syncEngine, params); }
  batchImportMarkdownNotes(notes: readonly MarkdownNoteImportInput[], defaultVisibility?: ContentVisibility, circleId?: string): Promise<Result<{ snapshot: PublishSnapshotResult; importedCount: number }, AppError>> {
    return batchImportMarkdownNotesAndSyncChain(this.adapter, this.syncEngine, this.bindingService, notes, defaultVisibility, circleId);
  }
  setSpaceRedirectTarget(redirectTo: string): Promise<Result<PublishSnapshotResult, AppError>> { return setSpaceRedirectAndSyncChain(this.syncEngine, this.bindingService, redirectTo); }
  syncCircleMembership(entry: CircleMembershipEntryV1): Promise<Result<PublishSnapshotResult | null, AppError>> { return recordCircleMembershipInManifest(this.syncEngine, entry); }
  syncPocketCard(): Promise<Result<PocketCardValidationReceipt, AppError>> { return generateAndSyncPocketCard(this.syncEngine); }
  getPendingChainSync(): Promise<PendingChainSyncStateV1> { return loadPendingChainSync(this.syncEngine); }
  syncPendingChangesToChain(): Promise<Result<ChainSyncReceipt, AppError>> {
    return hubDiagnostics.traceResult('chain.syncPending', () => syncPendingManifestToChain(this.adapter, this.syncEngine, this.bindingService));
  }
  checkRemoteManifestConflict(preferredRemoteUri?: string | null): Promise<ManifestConflictState | null> {
    return probeWorkspaceRemoteConflict(this.adapter, this.syncEngine, preferredRemoteUri);
  }
  resolveRemoteManifestConflict(strategy: ConflictResolutionStrategy, conflict: Pick<ManifestConflictState, 'remoteManifest' | 'remoteManifestUri'>): Promise<Result<PublishSnapshotResult, AppError>> {
    return hubDiagnostics.traceResult('manifest.resolveConflict', async () => {
      const res = await resolveWorkspaceRemoteConflict(this.adapter, this.syncEngine, strategy, conflict);
      if (res.ok) {
        const byosRes = await this.syncEngine.loadByosSettings();
        this.activeByos = byosRes.ok ? byosRes.value : this.activeByos;
        this.activeDriver = this.syncEngine.getStorageDriver();
      }
      return res;
    }, { strategy });
  }

  async deleteItemAndSyncChain(itemId: string): Promise<Result<PublishSnapshotResult, AppError>> {
    return hubDiagnostics.traceResult('content.delete', async () => {
      const delRes = await this.syncEngine.deleteContentItem(itemId);
      if (!delRes.ok) return delRes;
      await recordPendingManifestChange(
        this.syncEngine, delRes.value.manifestUri, delRes.value.manifest.profile.interests.slice(0, 4), 1
      );
      return delRes;
    }, { itemId });
  }

  async openContentItem(entry: ContentIndexEntryV1): Promise<Result<ReadableContentDocument, AppError>> {
    return fetchAndOpenContentItem(this.adapter, this.activeDriver, entry);
  }

  async upgradeToStandaloneDotDomain(newDotName: string, onProgress?: (step: string) => void): Promise<Result<SpaceRecordV1, AppError>> {
    return hubDiagnostics.traceResult('domain.upgradeStandalone', async () => {
      const manifestRes = await this.syncEngine.getLocalManifest();
      const current = manifestRes.ok ? manifestRes.value : null;
      if (!current) return appErr('INVALID_SCHEMA', 'No active subname space found to upgrade');
      const oldSubname = current.dotName;
      const cleanNew = newDotName.trim().toLowerCase();
      // Register & bind standalone .dot FIRST so failure never corrupts oldSubname (EC-12)
      const snapRes = await this.syncEngine.initOrUpdateSpaceManifest({ dotName: cleanNew, profile: current.profile, storageConfig: current.storageConfig });
      if (!snapRes.ok) return snapRes;
      const upgRes = await this.bindingService.upgradeToStandaloneDot({
        oldSubname, newDotName: cleanNew, newManifestUri: snapRes.value.manifestUri,
        interests: current.profile.interests, displayName: current.profile.displayName,
        description: current.profile.bio, ...(onProgress ? { onProgress } : {}),
      });
      if (!upgRes.ok) { await this.syncEngine.hydrateLocalManifest(current); return upgRes; }
      await markManifestSyncedOnChain(this.syncEngine, snapRes.value.manifestUri, { activeDotName: snapRes.value.manifest.dotName });
      return upgRes;
    }, { newDotName });
  }

  discoverSpaces(options: DiscoveryQueryOptions = {}): Promise<Result<readonly DiscoveredSpaceCard[], AppError>> {
    return matchAndDiscoverSpaces(this.adapter, this.activeDriver, options);
  }

  publishReadingPresence(readingTitle: string): Promise<Result<number, AppError>> {
    const address = this.adapter.getCurrentAccount()?.address ?? 'anonymous';
    const payload: PresenceStateV1 = {
      v: 1,
      s: readingTitle ? 'reading' : 'online',
      ...(readingTitle ? { r: readingTitle.slice(0, 48) } : {}),
      ts: Date.now(),
    };
    return this.adapter.statementStore.writeChannel('global-presence', `presence/${address}`, payload);
  }

  private chatSeq = 0;

  async sendCircleMessage(circleId: string, text: string): Promise<Result<CircleChatStatementV1, AppError>> {
    const clean = text.trim();
    if (!clean) return appErr('INVALID_SCHEMA', '消息内容不能为空');
    this.chatSeq = (this.chatSeq + 1) % 10000;
    const msg: CircleChatStatementV1 = { v: 1, id: `m_${Date.now().toString(36)}_${this.chatSeq}`, text: clean, ts: Date.now() };
    const res = await this.adapter.statementStore.publish(`circle:${circleId}`, msg, 60);
    return res.ok ? ok(msg) : res;
  }
}
