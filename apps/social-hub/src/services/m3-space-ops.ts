import {
  appErr,
  ok,
  type AppError,
  type AttachmentRefV1,
  type BookListDocumentV1,
  type BookListItemV1,
  type CircleMembershipEntryV1,
  type ContentVisibility,
  type MediaPostDocumentV1,
  type Result,
  type ShortPostDocumentV1,
  type VideoOrientation,
  type VideoPostDocumentV1,
} from '@research/shared-types';
import {
  syncPocketKnowledgeCard,
  type DotnsBindingService,
  type PocketCardValidationReceipt,
  type PolkadotProductAdapter,
} from '@research/sdk-adapter';
import {
  batchImportMarkdownNotesToSpace,
  publishBookListToSpace,
  publishMediaPostToSpace,
  publishShortPostToSpace,
  publishVideoPostToSpace,
  stampRedirectTargetOnManifest,
  syncCircleMembershipToManifest,
  type LocalFirstSyncEngine,
  type MarkdownNoteImportInput,
  type PublishSnapshotResult,
} from '@research/storage-drivers';
import { resolveEncryptionContextForVisibility } from './content-reader.js';
import {
  markManifestSyncedOnChain,
  recordPendingManifestChange,
} from './pending-chain-sync.js';

let contentIdSeq = 0;
function nextItemId(prefix: string, now: number): string {
  contentIdSeq = (contentIdSeq + 1) % 10000;
  return `${prefix}_${now}_${contentIdSeq}`;
}

export interface CreateBookListParams {
  readonly title: string;
  readonly description: string;
  readonly books: readonly BookListItemV1[];
  readonly tags: readonly string[];
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
}

export interface CreateMediaPostParams {
  readonly title: string;
  readonly captionMarkdown: string;
  readonly mediaItems: readonly AttachmentRefV1[];
  readonly tags: readonly string[];
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
}

export async function publishBookListToSpaceAndChain(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  _bindingService: DotnsBindingService,
  params: CreateBookListParams
): Promise<Result<PublishSnapshotResult, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const currentManifest = manifestRes.ok ? manifestRes.value : null;
  const account = adapter.getCurrentAccount();
  if (!currentManifest || !account) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  const now = Date.now();
  const bookList: BookListDocumentV1 = {
    schemaVersion: 1,
    id: nextItemId('blist', now),
    authorDotName: currentManifest.dotName,
    authorAddress: account.address,
    title: params.title,
    description: params.description,
    books: params.books,
    tags: params.tags,
    createdAt: now,
    updatedAt: now,
  };
  const encCtx = await resolveEncryptionContextForVisibility(
    adapter,
    params.visibility,
    params.circleId
  );
  if (!encCtx.ok) return encCtx;

  const pubRes = await publishBookListToSpace(syncEngine, {
    bookList,
    visibility: params.visibility,
    ...encCtx.value,
  });
  if (!pubRes.ok) return pubRes;
  await recordPendingManifestChange(syncEngine, pubRes.value.manifestUri, params.tags, 1);
  return pubRes;
}

export async function publishMediaPostToSpaceAndChain(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  _bindingService: DotnsBindingService,
  params: CreateMediaPostParams
): Promise<Result<PublishSnapshotResult, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const currentManifest = manifestRes.ok ? manifestRes.value : null;
  const account = adapter.getCurrentAccount();
  if (!currentManifest || !account) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  const now = Date.now();
  const mediaPost: MediaPostDocumentV1 = {
    schemaVersion: 1,
    id: nextItemId('mpost', now),
    authorDotName: currentManifest.dotName,
    authorAddress: account.address,
    title: params.title,
    captionMarkdown: params.captionMarkdown,
    mediaItems: params.mediaItems,
    tags: params.tags,
    createdAt: now,
    updatedAt: now,
  };
  const encCtx = await resolveEncryptionContextForVisibility(
    adapter,
    params.visibility,
    params.circleId
  );
  if (!encCtx.ok) return encCtx;

  const pubRes = await publishMediaPostToSpace(syncEngine, {
    mediaPost,
    visibility: params.visibility,
    ...encCtx.value,
  });
  if (!pubRes.ok) return pubRes;
  await recordPendingManifestChange(syncEngine, pubRes.value.manifestUri, params.tags, 1);
  return pubRes;
}

export async function batchImportMarkdownNotesAndSyncChain(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  _bindingService: DotnsBindingService,
  notes: readonly MarkdownNoteImportInput[],
  defaultVisibility?: ContentVisibility,
  circleId?: string
): Promise<Result<{ snapshot: PublishSnapshotResult; importedCount: number }, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const currentManifest = manifestRes.ok ? manifestRes.value : null;
  const account = adapter.getCurrentAccount();
  if (!currentManifest || !account) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  const vis = defaultVisibility ?? 'public';
  const encCtx = await resolveEncryptionContextForVisibility(adapter, vis, circleId);
  if (!encCtx.ok) return encCtx;

  const impRes = await batchImportMarkdownNotesToSpace({
    engine: syncEngine,
    notes,
    authorDotName: currentManifest.dotName,
    authorAddress: account.address,
    defaultVisibility: vis,
    ...encCtx.value,
  });
  if (!impRes.ok) return impRes;
  await recordPendingManifestChange(
    syncEngine,
    impRes.value.snapshot.manifestUri,
    impRes.value.snapshot.manifest.profile.interests.slice(0, 4),
    impRes.value.importedCount
  );
  return impRes;
}

export async function setSpaceRedirectAndSyncChain(
  syncEngine: LocalFirstSyncEngine,
  bindingService: DotnsBindingService,
  redirectTo: string
): Promise<Result<PublishSnapshotResult, AppError>> {
  const snapRes = await stampRedirectTargetOnManifest(syncEngine, redirectTo);
  if (!snapRes.ok) return snapRes;
  const ptrRes = await bindingService.publishSpaceSnapshot({
    dotName: snapRes.value.manifest.dotName,
    manifestUri: snapRes.value.manifestUri,
    interests: snapRes.value.manifest.profile.interests,
    gossipTags: snapRes.value.manifest.profile.interests.slice(0, 4),
  });
  if (!ptrRes.ok) return ptrRes;
  await markManifestSyncedOnChain(syncEngine, snapRes.value.manifestUri, { activeDotName: snapRes.value.manifest.dotName });
  return ok(snapRes.value);
}

export async function recordCircleMembershipInManifest(
  syncEngine: LocalFirstSyncEngine,
  entry: CircleMembershipEntryV1
): Promise<Result<PublishSnapshotResult | null, AppError>> {
  const res = await syncCircleMembershipToManifest(syncEngine, entry);
  if (res.ok && res.value) {
    await recordPendingManifestChange(
      syncEngine,
      res.value.manifestUri,
      res.value.manifest.profile.interests.slice(0, 4),
      1
    );
  }
  return res;
}

export interface CreateShortPostParams {
  readonly bodyMarkdown: string;
  readonly mediaItems: readonly AttachmentRefV1[];
  readonly tags: readonly string[];
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
}

export interface CreateVideoPostParams {
  readonly title: string;
  readonly descriptionMarkdown: string;
  readonly videoUri: string;
  readonly videoMimeType?: string;
  readonly posterUri?: string;
  readonly orientation: VideoOrientation;
  readonly durationSeconds?: number;
  readonly tags: readonly string[];
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
}

export async function publishShortPostToSpaceAndChain(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  params: CreateShortPostParams
): Promise<Result<PublishSnapshotResult, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const current = manifestRes.ok ? manifestRes.value : null;
  const account = adapter.getCurrentAccount();
  if (!current || !account) return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  const now = Date.now();
  const post: ShortPostDocumentV1 = {
    schemaVersion: 1, id: nextItemId('post', now), authorDotName: current.dotName, authorAddress: account.address,
    bodyMarkdown: params.bodyMarkdown, mediaItems: params.mediaItems, tags: params.tags, createdAt: now, updatedAt: now,
  };
  const encCtx = await resolveEncryptionContextForVisibility(adapter, params.visibility, params.circleId);
  if (!encCtx.ok) return encCtx;
  const pubRes = await publishShortPostToSpace(syncEngine, { post, visibility: params.visibility, ...encCtx.value });
  if (!pubRes.ok) return pubRes;
  await recordPendingManifestChange(syncEngine, pubRes.value.manifestUri, params.tags, 1);
  return pubRes;
}

export async function publishVideoPostToSpaceAndChain(
  adapter: PolkadotProductAdapter,
  syncEngine: LocalFirstSyncEngine,
  params: CreateVideoPostParams
): Promise<Result<PublishSnapshotResult, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  const current = manifestRes.ok ? manifestRes.value : null;
  const account = adapter.getCurrentAccount();
  if (!current || !account) return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  const now = Date.now();
  const video: VideoPostDocumentV1 = {
    schemaVersion: 1, id: nextItemId('vid', now), authorDotName: current.dotName, authorAddress: account.address,
    title: params.title, descriptionMarkdown: params.descriptionMarkdown, videoUri: params.videoUri,
    ...(params.videoMimeType ? { videoMimeType: params.videoMimeType } : {}),
    ...(params.posterUri ? { posterUri: params.posterUri } : {}),
    orientation: params.orientation,
    ...(params.durationSeconds ? { durationSeconds: params.durationSeconds } : {}),
    tags: params.tags, createdAt: now, updatedAt: now,
  };
  const encCtx = await resolveEncryptionContextForVisibility(adapter, params.visibility, params.circleId);
  if (!encCtx.ok) return encCtx;
  const pubRes = await publishVideoPostToSpace(syncEngine, { video, visibility: params.visibility, ...encCtx.value });
  if (!pubRes.ok) return pubRes;
  await recordPendingManifestChange(syncEngine, pubRes.value.manifestUri, params.tags, 1);
  return pubRes;
}

export async function generateAndSyncPocketCard(
  syncEngine: LocalFirstSyncEngine
): Promise<Result<PocketCardValidationReceipt, AppError>> {
  const manifestRes = await syncEngine.getLocalManifest();
  if (!manifestRes.ok || !manifestRes.value) {
    return appErr('INVALID_SCHEMA', '请先在「我的空间」激活你的 .dot 个人空间');
  }
  return syncPocketKnowledgeCard(manifestRes.value);
}
