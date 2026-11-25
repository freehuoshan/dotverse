import type { ArticleDocumentV1, ContentIndexEntryV1 } from '@research/shared-types';
import type { AccountScopedLocalRepo } from './local-kv-store.js';
import type { ExternalContentStorageDriver } from './whitelisted-drivers.js';

export interface RemoteCleanupSummary {
  readonly remoteDeletedCount: number;
  readonly remoteCleanupNote?: string;
}

function collectArticleMediaUris(article: ArticleDocumentV1, gatewayPrefix: string): string[] {
  const found = new Set<string>();
  for (const att of article.attachments ?? []) {
    if (att.uri) found.add(att.uri.trim());
  }
  const cleanPrefix = gatewayPrefix.trim();
  if (article.markdownBody) {
    if (cleanPrefix) {
      const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`${escaped}[^\\s)"'<>]+`, 'g');
      for (const match of article.markdownBody.matchAll(regex)) {
        if (match[0]) found.add(match[0]);
      }
    }
    for (const match of article.markdownBody.matchAll(/https:\/\/lh3\.googleusercontent\.com\/d\/[a-zA-Z0-9_-]+/g)) {
      if (match[0]) found.add(match[0]);
    }
  }
  return Array.from(found);
}

function collectEmbeddedMediaUrisFromDoc(doc: unknown): string[] {
  if (!doc || typeof doc !== 'object') return [];
  const rec = doc as Record<string, unknown>;
  const found: string[] = [];
  if (typeof rec['videoUri'] === 'string' && rec['videoUri'].trim()) {
    found.push(rec['videoUri'].trim());
  }
  if (typeof rec['posterUri'] === 'string' && rec['posterUri'].trim()) {
    found.push(rec['posterUri'].trim());
  }
  if (Array.isArray(rec['mediaItems'])) {
    for (const item of rec['mediaItems']) {
      if (item && typeof item === 'object' && typeof (item as { uri?: unknown }).uri === 'string') {
        const u = ((item as { uri: string }).uri).trim();
        if (u) found.push(u);
      }
    }
  }
  return found;
}

export async function cleanupDeletedItemRemoteObjects(
  driver: ExternalContentStorageDriver,
  repo: AccountScopedLocalRepo,
  deletedEntry: ContentIndexEntryV1 | undefined,
  remainingItems: readonly ContentIndexEntryV1[] = []
): Promise<RemoteCleanupSummary> {
  if (!deletedEntry || !driver.deleteUri || !driver.isByosLive) {
    return { remoteDeletedCount: 0 };
  }

  const stillReferenced = new Set<string>();
  for (const item of remainingItems) {
    if (item.contentUri) stillReferenced.add(item.contentUri.trim());
    if (item.mediaPreviewUri) stillReferenced.add(item.mediaPreviewUri.trim());
  }

  const urisToDelete = new Set<string>();
  if (deletedEntry.contentUri) urisToDelete.add(deletedEntry.contentUri.trim());
  if (deletedEntry.mediaPreviewUri && !stillReferenced.has(deletedEntry.mediaPreviewUri.trim())) {
    urisToDelete.add(deletedEntry.mediaPreviewUri.trim());
  }

  if (
    deletedEntry.visibility === 'public' &&
    deletedEntry.contentUri &&
    (deletedEntry.type === 'video' || deletedEntry.type === 'post' || deletedEntry.type === 'media_post')
  ) {
    const docRes = await driver.getJson<unknown>(deletedEntry.contentUri);
    if (docRes.ok) {
      for (const mediaUri of collectEmbeddedMediaUrisFromDoc(docRes.value)) {
        if (!stillReferenced.has(mediaUri)) {
          urisToDelete.add(mediaUri);
        }
      }
    }
  }

  const articlesRes = await repo.listArticles();
  if (articlesRes.ok) {
    const targetArt = articlesRes.value.find((a) => a.id === deletedEntry.id);
    if (targetArt) {
      const otherMedia = new Set<string>();
      for (const other of articlesRes.value) {
        if (other.id === deletedEntry.id) continue;
        for (const u of collectArticleMediaUris(other, driver.gatewayPrefix)) {
          otherMedia.add(u);
        }
      }
      for (const mediaUri of collectArticleMediaUris(targetArt, driver.gatewayPrefix)) {
        if (!otherMedia.has(mediaUri) && !stillReferenced.has(mediaUri)) urisToDelete.add(mediaUri);
      }
    }
  }

  let remoteDeletedCount = 0;
  let firstNote: string | undefined;
  for (const uri of urisToDelete) {
    const res = await driver.deleteUri(uri);
    if (res.ok) {
      if (res.value.deleted) remoteDeletedCount += 1;
      else if (!firstNote && res.value.note) firstNote = res.value.note;
    }
  }
  return {
    remoteDeletedCount,
    ...(firstNote ? { remoteCleanupNote: firstNote } : {}),
  };
}
