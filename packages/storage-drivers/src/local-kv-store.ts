import {
  appErr,
  ok,
  validateArticleDocumentV1,
  validateBookNoteDocumentV1,
  validateSpaceManifestV1,
  type AppError,
  type ArticleDocumentV1,
  type BookNoteDocumentV1,
  type Result,
  type SpaceManifestV1,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';
import type { PolkadotProductAdapter } from '@research/sdk-adapter';

export interface LocalBackupBundleV1 {
  readonly exportedAt: number;
  readonly manifest: SpaceManifestV1 | null;
  readonly articles: readonly ArticleDocumentV1[];
  readonly bookNotes: readonly BookNoteDocumentV1[];
  readonly extraDocs?: Readonly<Record<string, unknown>>;
}

export interface EditorDraftV1 {
  readonly title?: string;
  readonly summary?: string;
  readonly tags?: string;
  readonly body?: string;
  readonly updatedAt: number;
}

export interface PendingChainSyncStateV1 {
  readonly pendingManifestUri: string | null;
  readonly pendingCount: number;
  readonly lastSyncedManifestUri: string | null;
  readonly lastSyncedAt: number | null;
  readonly pendingTags: readonly string[];
  readonly resolvedRemoteManifest?: { readonly uri: string; readonly fingerprint: string };
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Account-isolated Local-First KV persistence repository (`acct:<ss58>:<key>`).
 * Prevents cross-account state leakage when switching Polkadot accounts.
 */
export class AccountScopedLocalRepo {
  private readonly adapter: PolkadotProductAdapter;

  constructor(adapter: PolkadotProductAdapter) {
    this.adapter = adapter;
  }

  private key(suffix: string): string {
    const addr = this.adapter.getCurrentAccount()?.address ?? 'anon';
    return `acct:${addr}:${suffix}`;
  }

  getManifest(): Promise<Result<SpaceManifestV1 | null, AppError>> {
    return this.adapter.localKv.getJSON<SpaceManifestV1>(this.key('manifest'));
  }

  setManifest(manifest: SpaceManifestV1): Promise<Result<void, AppError>> {
    return this.adapter.localKv.setJSON(this.key('manifest'), manifest);
  }

  clearManifest(): Promise<Result<void, AppError>> {
    return this.adapter.localKv.remove(this.key('manifest'));
  }

  savePendingSyncState(state: PendingChainSyncStateV1): Promise<Result<void, AppError>> {
    return this.adapter.localKv.setJSON(this.key('chain-sync-state'), state);
  }

  loadPendingSyncState(): Promise<Result<PendingChainSyncStateV1 | null, AppError>> {
    return this.adapter.localKv.getJSON<PendingChainSyncStateV1>(this.key('chain-sync-state'));
  }

  saveByosSettings(settings: UserByosStorageSettingsV1): Promise<Result<void, AppError>> {
    // Defense-in-depth (VAT-16): ps-node Bearer tokens MUST NEVER be persisted in LocalKvStore.
    if (settings.driverType === 'ps-node') {
      const { authorizationToken: _t, r2AccessKeyId: _ak, r2SecretAccessKey: _sk, ...safeSettings } = settings;
      return this.adapter.localKv.setJSON(this.key('byos-settings'), safeSettings);
    }
    return this.adapter.localKv.setJSON(this.key('byos-settings'), settings);
  }

  loadByosSettings(): Promise<Result<UserByosStorageSettingsV1 | null, AppError>> {
    return this.adapter.localKv.getJSON<UserByosStorageSettingsV1>(this.key('byos-settings'));
  }

  saveDraft(kind: 'article' | 'book_note', draft: EditorDraftV1): Promise<Result<void, AppError>> {
    return this.adapter.localKv.setJSON(this.key(`draft:${kind}`), draft);
  }

  loadDraft(kind: 'article' | 'book_note'): Promise<Result<EditorDraftV1 | null, AppError>> {
    return this.adapter.localKv.getJSON<EditorDraftV1>(this.key(`draft:${kind}`));
  }

  clearDraft(kind: 'article' | 'book_note'): Promise<Result<void, AppError>> {
    return this.adapter.localKv.remove(this.key(`draft:${kind}`));
  }

  async listArticles(): Promise<Result<readonly ArticleDocumentV1[], AppError>> {
    const res = await this.adapter.localKv.getJSON<ArticleDocumentV1[]>(this.key('articles'));
    return res.ok ? ok(res.value ?? []) : res;
  }

  async upsertArticle(article: ArticleDocumentV1): Promise<Result<ArticleDocumentV1, AppError>> {
    const check = validateArticleDocumentV1(article);
    if (!check.ok) return check;
    const listRes = await this.listArticles();
    const current = listRes.ok ? [...listRes.value] : [];
    const idx = current.findIndex((a) => a.id === article.id);
    if (idx >= 0) current[idx] = article;
    else current.unshift(article);
    const saved = await this.adapter.localKv.setJSON(this.key('articles'), current);
    return saved.ok ? ok(article) : saved;
  }

  async removeArticle(itemId: string): Promise<void> {
    const res = await this.listArticles();
    if (res.ok) {
      await this.adapter.localKv.setJSON(
        this.key('articles'),
        res.value.filter((a) => a.id !== itemId)
      );
    }
  }

  async listBookNotes(): Promise<Result<readonly BookNoteDocumentV1[], AppError>> {
    const res = await this.adapter.localKv.getJSON<BookNoteDocumentV1[]>(this.key('book-notes'));
    return res.ok ? ok(res.value ?? []) : res;
  }

  async upsertBookNote(note: BookNoteDocumentV1): Promise<Result<BookNoteDocumentV1, AppError>> {
    const check = validateBookNoteDocumentV1(note);
    if (!check.ok) return check;
    const listRes = await this.listBookNotes();
    const current = listRes.ok ? [...listRes.value] : [];
    const idx = current.findIndex((n) => n.id === note.id);
    if (idx >= 0) current[idx] = note;
    else current.unshift(note);
    const saved = await this.adapter.localKv.setJSON(this.key('book-notes'), current);
    return saved.ok ? ok(note) : saved;
  }

  async removeBookNote(itemId: string): Promise<void> {
    const res = await this.listBookNotes();
    if (res.ok) {
      await this.adapter.localKv.setJSON(
        this.key('book-notes'),
        res.value.filter((n) => n.id !== itemId)
      );
    }
  }

  /** Local-First offline copies of short posts, videos, book lists, and media posts. */
  async listExtraDocs(): Promise<Result<Readonly<Record<string, unknown>>, AppError>> {
    const res = await this.adapter.localKv.getJSON<Record<string, unknown>>(this.key('extra-docs'));
    return res.ok ? ok(isPlainRecord(res.value) ? res.value : {}) : res;
  }

  async upsertExtraDoc(id: string, doc: unknown): Promise<Result<void, AppError>> {
    const curRes = await this.listExtraDocs();
    const next: Record<string, unknown> = curRes.ok ? { ...curRes.value } : {};
    next[id] = doc;
    return this.adapter.localKv.setJSON(this.key('extra-docs'), next);
  }

  async removeExtraDoc(id: string): Promise<void> {
    const curRes = await this.listExtraDocs();
    if (!curRes.ok || !(id in curRes.value)) return;
    const next: Record<string, unknown> = { ...curRes.value };
    delete next[id];
    await this.adapter.localKv.setJSON(this.key('extra-docs'), next);
  }

  async exportBackup(): Promise<Result<LocalBackupBundleV1, AppError>> {
    const [mRes, aRes, bRes, eRes] = await Promise.all([
      this.getManifest(),
      this.listArticles(),
      this.listBookNotes(),
      this.listExtraDocs(),
    ]);
    if (!mRes.ok) return mRes;
    if (!aRes.ok) return aRes;
    if (!bRes.ok) return bRes;
    if (!eRes.ok) return eRes;
    return ok({
      exportedAt: Date.now(),
      manifest: mRes.value,
      articles: aRes.value,
      bookNotes: bRes.value,
      ...(Object.keys(eRes.value).length > 0 ? { extraDocs: eRes.value } : {}),
    });
  }

  async importBackup(bundle: unknown): Promise<Result<LocalBackupBundleV1, AppError>> {
    if (!isPlainRecord(bundle)) {
      return appErr('INVALID_SCHEMA', '备份文件格式无效：必须为 JSON 对象');
    }
    const hasKnownField =
      'manifest' in bundle || 'articles' in bundle || 'bookNotes' in bundle || 'extraDocs' in bundle;
    if (!hasKnownField) {
      return appErr('INVALID_SCHEMA', '备份文件格式无效：缺少有效的 DotVerse 备份字段');
    }

    const raw = bundle as Partial<LocalBackupBundleV1>;
    let validatedManifest: SpaceManifestV1 | null = null;
    if (raw.manifest !== undefined && raw.manifest !== null) {
      const mValid = validateSpaceManifestV1(raw.manifest);
      if (!mValid.ok) return mValid;
      validatedManifest = mValid.value;
    }

    const hasArticles = Array.isArray(raw.articles);
    const hasBookNotes = Array.isArray(raw.bookNotes);
    const hasExtraDocs = isPlainRecord(raw.extraDocs);
    if (!validatedManifest && !hasArticles && !hasBookNotes && !hasExtraDocs) {
      return appErr('INVALID_SCHEMA', '备份文件格式无效：未包含任何可恢复的空间或文章数据');
    }

    if (validatedManifest) {
      const mSaved = await this.setManifest(validatedManifest);
      if (!mSaved.ok) return mSaved;
    }

    const existingArticlesRes = await this.listArticles();
    const existingNotesRes = await this.listBookNotes();
    const existingExtraRes = await this.listExtraDocs();

    const articles = hasArticles
      ? raw.articles!.filter((a) => validateArticleDocumentV1(a).ok)
      : existingArticlesRes.ok
        ? existingArticlesRes.value
        : [];
    const bookNotes = hasBookNotes
      ? raw.bookNotes!.filter((n) => validateBookNoteDocumentV1(n).ok)
      : existingNotesRes.ok
        ? existingNotesRes.value
        : [];
    const extraDocs = hasExtraDocs
      ? (raw.extraDocs as Record<string, unknown>)
      : existingExtraRes.ok
        ? existingExtraRes.value
        : {};

    if (hasArticles) await this.adapter.localKv.setJSON(this.key('articles'), articles);
    if (hasBookNotes) await this.adapter.localKv.setJSON(this.key('book-notes'), bookNotes);
    if (hasExtraDocs) await this.adapter.localKv.setJSON(this.key('extra-docs'), extraDocs);

    return ok({
      exportedAt: Date.now(),
      manifest: validatedManifest,
      articles,
      bookNotes,
      ...(Object.keys(extraDocs).length > 0 ? { extraDocs } : {}),
    });
  }
}
