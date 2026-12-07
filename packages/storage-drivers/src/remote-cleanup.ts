import type { ArticleDocumentV1, ContentIndexEntryV1 } from '@research/shared-types';
import type { AccountScopedLocalRepo } from './local-kv-store.js';
import type { ExternalContentStorageDriver } from './whitelisted-drivers.js';
import { collectAllMediaUrisFromDoc } from './byos-media-migration.js';
import { uriBelongsToGateway } from './storage-audit.js';

export interface RemoteCleanupSummary {
  readonly remoteDeletedCount: number;
  readonly legacySkippedCount?: number;
  readonly remoteCleanupNote?: string;
}

export interface PlannedRemoteCleanup {
  readonly activeStorageUris: readonly string[];
  readonly legacyStorageUris: readonly string[];
}

function collectArticleMediaUris(article: ArticleDocumentV1, gatewayPrefix: string): string[] {
  const found = new Set<string>(collectAllMediaUrisFromDoc(article));
  const cleanPrefix = gatewayPrefix.trim();
  if (article.markdownBody && cleanPrefix) {
    const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`${escaped}[^\\s)"'<>]+`, 'g');
    for (const match of article.markdownBody.matchAll(regex)) {
      if (match[0]) found.add(match[0]);
    }
  }
  return Array.from(found);
}

/**
 * Phase 1 (Read-Only): Computes which remote URIs can be safely deleted without touching
 * any media still referenced by remaining articles, short posts, videos, or media posts.
 * Separates active-storage objects from legacy-storage objects (when user switched storage without migrating).
 */
export async function planDeletedItemRemoteCleanup(
  driver: ExternalContentStorageDriver,
  repo: AccountScopedLocalRepo,
  deletedEntry: ContentIndexEntryV1 | undefined,
  remainingItems: readonly ContentIndexEntryV1[] = []
): Promise<PlannedRemoteCleanup> {
  if (!deletedEntry || !driver.deleteUri || !driver.isByosLive) {
    return { activeStorageUris: [], legacyStorageUris: [] };
  }

  const stillReferenced = new Set<string>();
  for (const item of remainingItems) {
    if (item.contentUri) stillReferenced.add(item.contentUri.trim());
    if (item.mediaPreviewUri) stillReferenced.add(item.mediaPreviewUri.trim());
  }

  // Inspect remaining local articles and extraDocs (posts/videos/media_posts) to protect shared media!
  const [articlesRes, extraDocsRes] = await Promise.all([
    repo.listArticles(),
    repo.listExtraDocs(),
  ]);
  const articles = articlesRes.ok ? articlesRes.value : [];
  const extraDocs = extraDocsRes.ok ? extraDocsRes.value : {};

  for (const other of articles) {
    if (other.id === deletedEntry.id) continue;
    for (const u of collectArticleMediaUris(other, driver.gatewayPrefix)) {
      stillReferenced.add(u);
    }
  }
  for (const [docId, doc] of Object.entries(extraDocs)) {
    if (docId === deletedEntry.id) continue;
    for (const u of collectAllMediaUrisFromDoc(doc)) {
      stillReferenced.add(u);
    }
  }
  // Also inspect remaining public video/post/media_post/article docs from gateway cache if not cached locally
  const localArtIds = new Set(articles.map((a) => a.id));
  for (const item of remainingItems) {
    if (extraDocs[item.id] || localArtIds.has(item.id)) continue;
    if (item.visibility === 'public' && (item.type === 'video' || item.type === 'post' || item.type === 'media_post' || item.type === 'article')) {
      const remDoc = await driver.getJson<unknown>(item.contentUri, item.contentHash);
      if (remDoc.ok) {
        if (item.type === 'article') {
          for (const u of collectArticleMediaUris(remDoc.value as ArticleDocumentV1, driver.gatewayPrefix)) stillReferenced.add(u);
        } else {
          for (const u of collectAllMediaUrisFromDoc(remDoc.value)) stillReferenced.add(u);
        }
      }
    }
  }

  const candidateUris = new Set<string>();
  if (deletedEntry.contentUri && !stillReferenced.has(deletedEntry.contentUri.trim())) {
    candidateUris.add(deletedEntry.contentUri.trim());
  }
  if (deletedEntry.mediaPreviewUri && !stillReferenced.has(deletedEntry.mediaPreviewUri.trim())) {
    candidateUris.add(deletedEntry.mediaPreviewUri.trim());
  }

  const deletedExtraDoc = extraDocs[deletedEntry.id];
  if (deletedExtraDoc) {
    for (const u of collectAllMediaUrisFromDoc(deletedExtraDoc)) {
      if (!stillReferenced.has(u)) candidateUris.add(u);
    }
  } else if (
    deletedEntry.visibility === 'public' &&
    deletedEntry.contentUri &&
    (deletedEntry.type === 'video' || deletedEntry.type === 'post' || deletedEntry.type === 'media_post')
  ) {
    const docRes = await driver.getJson<unknown>(deletedEntry.contentUri, deletedEntry.contentHash);
    if (docRes.ok) {
      for (const u of collectAllMediaUrisFromDoc(docRes.value)) {
        if (!stillReferenced.has(u)) candidateUris.add(u);
      }
    }
  }

  const targetArt = articles.find((a) => a.id === deletedEntry.id);
  if (targetArt) {
    for (const u of collectArticleMediaUris(targetArt, driver.gatewayPrefix)) {
      if (!stillReferenced.has(u)) candidateUris.add(u);
    }
  } else if (deletedEntry.visibility === 'public' && deletedEntry.contentUri && deletedEntry.type === 'article') {
    const artRes = await driver.getJson<ArticleDocumentV1>(deletedEntry.contentUri, deletedEntry.contentHash);
    if (artRes.ok) {
      for (const u of collectArticleMediaUris(artRes.value, driver.gatewayPrefix)) {
        if (!stillReferenced.has(u)) candidateUris.add(u);
      }
    }
  }

  const activeStorageUris: string[] = [];
  const legacyStorageUris: string[] = [];
  for (const uri of candidateUris) {
    if (uriBelongsToGateway(uri, driver.gatewayPrefix, driver.driverType)) {
      activeStorageUris.push(uri);
    } else {
      legacyStorageUris.push(uri);
    }
  }
  return { activeStorageUris, legacyStorageUris };
}

/**
 * Phase 2 (Post-Manifest Commit): Deletes active-storage URIs after the updated manifest is safely persisted.
 */
export async function executePlannedRemoteCleanup(
  driver: ExternalContentStorageDriver,
  plan: PlannedRemoteCleanup
): Promise<RemoteCleanupSummary> {
  if (!driver.deleteUri || !driver.isByosLive) {
    return { remoteDeletedCount: 0 };
  }
  let remoteDeletedCount = 0;
  let firstNote: string | undefined;

  for (const uri of plan.activeStorageUris) {
    const res = await driver.deleteUri(uri);
    if (res.ok) {
      if (res.value.deleted) remoteDeletedCount += 1;
      else if (!firstNote && res.value.note) firstNote = res.value.note;
    }
  }

  const legacySkippedCount = plan.legacyStorageUris.length;
  if (!firstNote && legacySkippedCount > 0) {
    firstNote = `该内容位于旧存储（共 ${legacySkippedCount} 个对象），当前新存储凭据无权删除旧端文件，仅已从目录移除`;
  }

  return {
    remoteDeletedCount,
    ...(legacySkippedCount > 0 ? { legacySkippedCount } : {}),
    ...(firstNote ? { remoteCleanupNote: firstNote } : {}),
  };
}

export async function cleanupDeletedItemRemoteObjects(
  driver: ExternalContentStorageDriver,
  repo: AccountScopedLocalRepo,
  deletedEntry: ContentIndexEntryV1 | undefined,
  remainingItems: readonly ContentIndexEntryV1[] = []
): Promise<RemoteCleanupSummary> {
  const plan = await planDeletedItemRemoteCleanup(driver, repo, deletedEntry, remainingItems);
  return executePlannedRemoteCleanup(driver, plan);
}
