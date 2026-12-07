import {
  appErr, ok, validateSpaceManifestV1,
  type AppError, type ArticleDocumentV1, type AttachmentRefV1, type BookNoteDocumentV1,
  type ContentIndexEntryV1, type ContentVisibility, type Result, type SpaceManifestV1,
  type SpaceProfileV1, type SpaceStorageConfigV1, type UserByosStorageSettingsV1,
} from '@research/shared-types';
import { computeManifestStateDigest, type PolkadotProductAdapter } from '@research/sdk-adapter';
import { encryptForCircle, type CircleRecipientInput } from './circle-crypto.js';
import type { ExternalContentStorageDriver } from './whitelisted-drivers.js';
import type { BlobSource } from './resumable-upload.js';
import { migrateSpaceStorage, type StorageMigrationResult } from './byos-migration.js';
import { recordKnownManifestSeq } from './manifest-conflict.js';
import { executePlannedRemoteCleanup, planDeletedItemRemoteCleanup } from './remote-cleanup.js';
import { canOverwriteUriInPlace, uriBelongsToGateway } from './storage-audit.js';
import { resolveManifestByosVault } from './vault-sync-helper.js';
import { AccountScopedLocalRepo, type EditorDraftV1, type LocalBackupBundleV1, type PendingChainSyncStateV1 } from './local-kv-store.js';

export type { EditorDraftV1, LocalBackupBundleV1, PendingChainSyncStateV1 };

export interface InitLocalSpaceInput {
  readonly dotName: string;
  readonly profile: SpaceProfileV1;
  readonly storageConfig: SpaceStorageConfigV1;
  readonly redirectTo?: string;
}

export interface PublishArticleInput {
  readonly article: ArticleDocumentV1;
  readonly summary: string;
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
  readonly circleRecipients?: readonly CircleRecipientInput[];
  readonly senderPrivateKeyHex?: string;
}

export interface PublishBookNoteInput {
  readonly bookNote: BookNoteDocumentV1;
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
  readonly circleRecipients?: readonly CircleRecipientInput[];
  readonly senderPrivateKeyHex?: string;
}

export interface PublishSnapshotResult {
  readonly manifest: SpaceManifestV1;
  readonly manifestUri: string;
  readonly contentUri: string;
  readonly remoteDeletedCount?: number;
  readonly legacySkippedCount?: number;
  readonly remoteCleanupNote?: string;
}

export class LocalFirstSyncEngine {
  private readonly adapter: PolkadotProductAdapter;
  private readonly repo: AccountScopedLocalRepo;
  private driver: ExternalContentStorageDriver;
  private mutationQueue: Promise<unknown> = Promise.resolve();

  constructor(adapter: PolkadotProductAdapter, driver: ExternalContentStorageDriver) {
    this.adapter = adapter;
    this.repo = new AccountScopedLocalRepo(adapter);
    this.driver = driver;
  }

  /** Serializes all manifest-mutating async operations in FIFO order to prevent lost-update races (EC-06). */
  runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(task, task);
    this.mutationQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  getLocalRepo(): AccountScopedLocalRepo { return this.repo; }
  getStorageDriver(): ExternalContentStorageDriver { return this.driver; }
  setStorageDriver(driver: ExternalContentStorageDriver): void { this.driver = driver; }
  saveByosSettings(settings: UserByosStorageSettingsV1): Promise<Result<void, AppError>> { return this.repo.saveByosSettings(settings); }
  loadByosSettings(): Promise<Result<UserByosStorageSettingsV1 | null, AppError>> { return this.repo.loadByosSettings(); }
  saveEditorDraft(kind: 'article' | 'book_note', draft: EditorDraftV1): Promise<Result<void, AppError>> { return this.repo.saveDraft(kind, draft); }
  loadEditorDraft(kind: 'article' | 'book_note'): Promise<Result<EditorDraftV1 | null, AppError>> { return this.repo.loadDraft(kind); }
  clearEditorDraft(kind: 'article' | 'book_note'): Promise<Result<void, AppError>> { return this.repo.clearDraft(kind); }
  getLocalManifest(): Promise<Result<SpaceManifestV1 | null, AppError>> { return this.repo.getManifest(); }
  saveArticleDraft(article: ArticleDocumentV1): Promise<Result<ArticleDocumentV1, AppError>> { return this.repo.upsertArticle(article); }
  listLocalArticles(): Promise<Result<readonly ArticleDocumentV1[], AppError>> { return this.repo.listArticles(); }
  saveBookNoteDraft(note: BookNoteDocumentV1): Promise<Result<BookNoteDocumentV1, AppError>> { return this.repo.upsertBookNote(note); }
  listLocalBookNotes(): Promise<Result<readonly BookNoteDocumentV1[], AppError>> { return this.repo.listBookNotes(); }
  exportLocalBackup(): Promise<Result<LocalBackupBundleV1, AppError>> { return this.repo.exportBackup(); }
  importLocalBackup(bundle: unknown): Promise<Result<LocalBackupBundleV1, AppError>> { return this.repo.importBackup(bundle); }

  async hydrateLocalManifest(manifest: SpaceManifestV1): Promise<Result<SpaceManifestV1, AppError>> {
    const valid = validateSpaceManifestV1(manifest);
    if (!valid.ok) return valid;
    const saved = await this.repo.setManifest(valid.value);
    return saved.ok ? ok(valid.value) : saved;
  }

  initOrUpdateSpaceManifest(input: InitLocalSpaceInput): Promise<Result<PublishSnapshotResult, AppError>> {
    return this.runSerialized(async () => {
      const account = this.adapter.getCurrentAccount();
      if (!account) return appErr('HOST_UNAVAILABLE', 'Connect account before initializing space');
      const existingRes = await this.repo.getManifest();
      const existing = existingRes.ok ? existingRes.value : null;
      const unsigned: Omit<SpaceManifestV1, 'signature'> = {
        schemaVersion: 1,
        dotName: input.dotName.trim().toLowerCase(),
        ownerAddress: account.address,
        personhoodVerified: account.popVerified,
        personhoodContextAlias: account.contextAlias,
        encryptionPublicKey: account.x25519PublicKeyHex,
        profile: input.profile,
        storageConfig: input.storageConfig,
        items: existing?.items ?? [],
        circles: existing?.circles ?? [],
        ...(input.redirectTo ? { redirectTo: input.redirectTo } : {}),
        updatedAt: Date.now(),
      };
      return this.signAndUploadManifest(unsigned, '');
    });
  }

  async uploadAttachment(
    name: string, mimeType: string, source: BlobSource,
    onProgress?: (percent: number, label: string) => void, signal?: AbortSignal
  ): Promise<Result<AttachmentRefV1, AppError>> {
    const res = await this.driver.putBlob(name, mimeType, source, onProgress, signal ? { signal } : undefined);
    if (!res.ok) return res;
    return ok({ name, mimeType, sizeBytes: res.value.byteLength, contentHash: res.value.contentHash, uri: res.value.uri });
  }

  publishArticle(input: PublishArticleInput): Promise<Result<PublishSnapshotResult, AppError>> {
    return this.runSerialized(async () => {
      const manifestRes = await this.repo.getManifest();
      const existing = manifestRes.ok ? manifestRes.value?.items.find((i) => i.id === input.article.id) : undefined;
      const safeExistingUri =
        existing?.contentUri && canOverwriteUriInPlace(existing.contentUri, this.driver.gatewayPrefix, this.driver.driverType)
          ? existing.contentUri
          : undefined;
      const uploadRes = await this.uploadPayloadWithVisibility(
        `articles/${input.article.id}.json`, input.article, input.visibility,
        input.circleId, input.circleRecipients, input.senderPrivateKeyHex, safeExistingUri
      );
      if (!uploadRes.ok) return uploadRes;
      const entry: ContentIndexEntryV1 = {
        id: input.article.id, type: 'article', title: input.article.title, summary: input.summary,
        tags: input.article.tags, contentHash: uploadRes.value.contentHash, contentUri: uploadRes.value.uri,
        visibility: input.visibility, ...(input.circleId ? { circleId: input.circleId } : {}),
        createdAt: existing?.createdAt ?? input.article.createdAt, updatedAt: Date.now(),
      };
      const snap = await this.appendEntryAndUploadManifestUnsafe(entry);
      if (!snap.ok) return snap;
      await this.repo.upsertArticle(input.article);
      if (
        existing?.contentUri &&
        existing.contentUri !== uploadRes.value.uri &&
        this.driver.isByosLive &&
        uriBelongsToGateway(existing.contentUri, this.driver.gatewayPrefix, this.driver.driverType)
      ) {
        void this.driver.deleteUri?.(existing.contentUri).catch(() => null);
      }
      return snap;
    });
  }

  publishBookNote(input: PublishBookNoteInput): Promise<Result<PublishSnapshotResult, AppError>> {
    return this.runSerialized(async () => {
      const uploadRes = await this.uploadPayloadWithVisibility(
        `book-notes/${input.bookNote.id}.json`, input.bookNote, input.visibility,
        input.circleId, input.circleRecipients, input.senderPrivateKeyHex
      );
      if (!uploadRes.ok) return uploadRes;
      const entry: ContentIndexEntryV1 = {
        id: input.bookNote.id, type: 'book_note',
        title: `${input.bookNote.bookTitle} — ${input.bookNote.bookAuthor}`,
        summary: input.bookNote.markdownReview.slice(0, 200),
        tags: input.bookNote.tags, contentHash: uploadRes.value.contentHash, contentUri: uploadRes.value.uri,
        visibility: input.visibility, ...(input.circleId ? { circleId: input.circleId } : {}),
        createdAt: input.bookNote.createdAt, updatedAt: Date.now(),
      };
      const snap = await this.appendEntryAndUploadManifestUnsafe(entry);
      if (!snap.ok) return snap;
      await this.repo.upsertBookNote(input.bookNote);
      return snap;
    });
  }

  /** Crash-safe delete (EC-03): plan read-only -> persist new manifest -> clean local + active remote only on success. */
  deleteContentItem(itemId: string): Promise<Result<PublishSnapshotResult, AppError>> {
    return this.runSerialized(async () => {
      const manifestRes = await this.repo.getManifest();
      if (!manifestRes.ok || !manifestRes.value) return appErr('INVALID_SCHEMA', 'Local SpaceManifestV1 not initialized');
      const deletedEntry = manifestRes.value.items.find((i) => i.id === itemId);
      const remaining = manifestRes.value.items.filter((i) => i.id !== itemId);
      const plan = await planDeletedItemRemoteCleanup(this.driver, this.repo, deletedEntry, remaining);
      const snap = await this.signAndUploadManifest({ ...manifestRes.value, items: remaining, updatedAt: Date.now() }, '');
      if (!snap.ok) return snap;
      await this.repo.removeArticle(itemId);
      await this.repo.removeBookNote(itemId);
      await this.repo.removeExtraDoc(itemId);
      const cleanup = await executePlannedRemoteCleanup(this.driver, plan);
      return ok({ ...snap.value, ...cleanup });
    });
  }

  migrateAllContentToDriver(
    newDriver: ExternalContentStorageDriver,
    newStorageConfig: SpaceStorageConfigV1,
    onProgress?: (step: string) => void,
    options?: { readonly skipMediaUris?: ReadonlySet<string>; readonly skipUnreachableItems?: boolean; readonly targetByosSettings?: UserByosStorageSettingsV1 }
  ): Promise<Result<StorageMigrationResult, AppError>> {
    return this.runSerialized(async () => {
      const manifestRes = await this.repo.getManifest();
      if (!manifestRes.ok || !manifestRes.value) return appErr('INVALID_SCHEMA', '尚未初始化个人空间，无法执行存储迁移');
      const oldDriver = this.driver;
      const res = await migrateSpaceStorage({
        currentManifest: manifestRes.value, oldDriver, newDriver, newStorageConfig,
        getLocalPayloadById: async (id) => {
          const [aRes, bRes, eRes] = await Promise.all([
            this.repo.listArticles(), this.repo.listBookNotes(), this.repo.listExtraDocs(),
          ]);
          const art = aRes.ok ? aRes.value.find((a) => a.id === id) : undefined;
          if (art) return art;
          const note = bRes.ok ? bRes.value.find((b) => b.id === id) : undefined;
          if (note) return note;
          return eRes.ok && id in eRes.value ? eRes.value[id] : null;
        },
        persistAndSignManifest: async (unsigned) => {
          this.driver = newDriver;
          const signed = await this.signAndUploadManifest(unsigned, '', options?.targetByosSettings);
          if (!signed.ok) { this.driver = oldDriver; return signed; }
          return ok({ manifest: signed.value.manifest, manifestUri: signed.value.manifestUri });
        },
        ...(onProgress ? { onProgress } : {}),
        ...(options?.skipMediaUris ? { skipMediaUris: options.skipMediaUris } : {}),
        ...(options?.skipUnreachableItems ? { skipUnreachableItems: true } : {}),
      });
      if (!res.ok) this.driver = oldDriver;
      return res;
    });
  }

  public async uploadPayloadWithVisibility<T>(
    pathHint: string, payload: T, visibility: ContentVisibility, circleId?: string,
    circleRecipients?: readonly CircleRecipientInput[], senderPrivateKeyHex?: string, existingUri?: string
  ) {
    const putOpts = existingUri ? { existingUri } : undefined;
    if (visibility === 'circle' || visibility === 'private') {
      const effectiveCircleId = visibility === 'private' ? 'private-self' : circleId;
      if (!effectiveCircleId || !circleRecipients || !senderPrivateKeyHex) {
        return appErr('DECRYPTION_FAILED', 'Encrypted visibility requires recipients and private key');
      }
      const encRes = await encryptForCircle({
        circleId: effectiveCircleId, plaintext: JSON.stringify(payload), senderPrivateKeyHex, recipients: circleRecipients,
      });
      if (!encRes.ok) return encRes;
      return this.driver.putJson(pathHint, encRes.value, putOpts);
    }
    return this.driver.putJson(pathHint, payload, putOpts);
  }

  private async appendEntryAndUploadManifestUnsafe(entry: ContentIndexEntryV1): Promise<Result<PublishSnapshotResult, AppError>> {
    const manifestRes = await this.repo.getManifest();
    if (!manifestRes.ok || !manifestRes.value) return appErr('INVALID_SCHEMA', 'Local SpaceManifestV1 not initialized');
    const filtered = manifestRes.value.items.filter((item) => item.id !== entry.id);
    return this.signAndUploadManifest(
      { ...manifestRes.value, items: [entry, ...filtered], updatedAt: Date.now() },
      entry.contentUri
    );
  }

  public appendEntryAndUploadManifest(entry: ContentIndexEntryV1): Promise<Result<PublishSnapshotResult, AppError>> {
    return this.runSerialized(() => this.appendEntryAndUploadManifestUnsafe(entry));
  }

  /** Atomic manifest commit (EC-04 + V2.0 ADR-008): assign monotonic manifestSeq & stateDigest, upload remote FIRST, persist local KV ONLY on success. */
  public async signAndUploadManifest(
    unsignedManifest: Omit<SpaceManifestV1, 'signature'>, contentUri: string, byosOverride?: UserByosStorageSettingsV1
  ): Promise<Result<PublishSnapshotResult, AppError>> {
    const prevRes = await this.repo.getManifest();
    const prevSeq = prevRes.ok && prevRes.value?.manifestSeq ? prevRes.value.manifestSeq : 0;
    const { encryptedByosVault: _dropVault, ...cleanUnsigned } = unsignedManifest;
    const vault = await resolveManifestByosVault(this.adapter, this.repo, byosOverride);
    const enriched: Omit<SpaceManifestV1, 'signature'> = {
      ...cleanUnsigned, ...(vault ? { encryptedByosVault: vault } : {}),
      manifestSeq: Math.max(prevSeq + 1, unsignedManifest.manifestSeq ?? 1),
      stateDigest: computeManifestStateDigest(unsignedManifest.items),
    };
    const signedRes = this.adapter.signManifestV2
      ? await this.adapter.signManifestV2(enriched)
      : await this.adapter.signMessage(JSON.stringify(enriched)).then((r) => (r.ok ? ok({ ...enriched, signature: r.value }) : r));
    if (!signedRes.ok) return signedRes;
    const signed = signedRes.value;
    const validRes = validateSpaceManifestV1(signed);
    if (!validRes.ok) return validRes;
    const uploadManifest = await this.driver.putJson(`${signed.dotName}/space-manifest.json`, signed);
    if (!uploadManifest.ok) return uploadManifest;
    const saveLocal = await this.repo.setManifest(signed);
    if (!saveLocal.ok) return saveLocal;
    void recordKnownManifestSeq(this.adapter.localKv, signed.dotName, signed).catch(() => null);
    return ok({ manifest: signed, manifestUri: uploadManifest.value.uri, contentUri: contentUri || uploadManifest.value.uri });
  }
}
