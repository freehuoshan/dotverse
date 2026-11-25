import {
  appErr,
  ok,
  type AppError,
  type ArticleDocumentV1,
  type BookListDocumentV1,
  type CircleMembershipEntryV1,
  type ContentIndexEntryV1,
  type ContentVisibility,
  type MediaPostDocumentV1,
  type Result,
} from '@research/shared-types';
import type { CircleRecipientInput } from './circle-crypto.js';
import type { LocalFirstSyncEngine, PublishSnapshotResult } from './local-first-engine.js';

export interface ParsedMarkdownNote {
  readonly title: string;
  readonly tags: readonly string[];
  readonly visibility: ContentVisibility;
  readonly markdownBody: string;
  readonly summary: string;
}

export interface MarkdownNoteImportInput {
  readonly fileName: string;
  readonly rawMarkdown: string;
}

export interface PublishBookListInput {
  readonly bookList: BookListDocumentV1; readonly visibility: ContentVisibility;
  readonly circleId?: string; readonly circleRecipients?: readonly CircleRecipientInput[];
  readonly senderPrivateKeyHex?: string;
}

export interface PublishMediaPostInput {
  readonly mediaPost: MediaPostDocumentV1; readonly visibility: ContentVisibility;
  readonly circleId?: string; readonly circleRecipients?: readonly CircleRecipientInput[];
  readonly senderPrivateKeyHex?: string;
}

/**
 * F-12: Parse Obsidian / standard Markdown note with optional YAML frontmatter
 * (`title`, `tags`, `visibility`) and `# Heading` extraction.
 */
export function parseMarkdownNoteWithFrontmatter(
  fileName: string,
  rawMarkdown: string
): ParsedMarkdownNote {
  let body = rawMarkdown.replace(/\r\n/g, '\n').trim();
  let fmTitle = '';
  let fmTags: string[] = [];
  let fmVis: ContentVisibility = 'public';

  if (body.startsWith('---\n')) {
    const closeIdx = body.indexOf('\n---\n', 4);
    if (closeIdx !== -1) {
      const fmBlock = body.slice(4, closeIdx);
      body = body.slice(closeIdx + 5).trim();
      for (const line of fmBlock.split('\n')) {
        const [rawKey, ...rest] = line.split(':');
        if (!rawKey || rest.length === 0) continue;
        const key = rawKey.trim().toLowerCase();
        const val = rest.join(':').trim().replace(/^["']|["']$/g, '');
        if (key === 'title' && val) fmTitle = val;
        if (key === 'tags' && val) {
          fmTags = val
            .replace(/^\[|\]$/g, '')
            .split(/[,，\s]+/)
            .map((t) => t.replace(/^#/, '').trim().toLowerCase())
            .filter((t) => t.length > 0);
        }
        if (key === 'visibility' && (val === 'public' || val === 'circle' || val === 'private')) {
          fmVis = val;
        }
      }
    }
  }

  let headingTitle = '';
  const headingMatch = /^#\s+(.+)$/m.exec(body);
  if (headingMatch?.[1]) {
    headingTitle = headingMatch[1].trim();
  }
  const cleanFileTitle = fileName.replace(/\.(md|markdown|txt)$/i, '').trim() || 'Untitled Note';
  const title = fmTitle || headingTitle || cleanFileTitle;

  const inlineTags = Array.from(body.matchAll(/(?:^|\s)#([a-zA-Z0-9_-]{2,24})/g)).map((m) =>
    (m[1] ?? '').toLowerCase()
  );
  const mergedTags = Array.from(new Set([...fmTags, ...inlineTags])).filter((t) => t.length > 0);
  const tags = mergedTags.length > 0 ? mergedTags.slice(0, 6) : ['obsidian', 'notes'];
  const summary = body.replace(/^#+\s+/gm, '').slice(0, 180);

  return {
    title,
    tags,
    visibility: fmVis,
    markdownBody: body || `# ${title}`,
    summary,
  };
}

/**
 * F-12: Batch-import multiple local Markdown / Obsidian notes into the user's space
 * in a single manifest update (0 chain content blobs when BYOS is active).
 */
export function batchImportMarkdownNotesToSpace(params: {
  readonly engine: LocalFirstSyncEngine;
  readonly notes: readonly MarkdownNoteImportInput[];
  readonly authorDotName: string;
  readonly authorAddress: string;
  readonly defaultVisibility?: ContentVisibility;
  readonly circleId?: string;
  readonly circleRecipients?: readonly CircleRecipientInput[];
  readonly senderPrivateKeyHex?: string;
}): Promise<Result<{ snapshot: PublishSnapshotResult; importedCount: number }, AppError>> {
  return params.engine.runSerialized(async () => {
    if (params.notes.length === 0) {
      return appErr('INVALID_SCHEMA', '未选择任何 Markdown 笔记文件');
    }
    const manifestRes = await params.engine.getLocalManifest();
    if (!manifestRes.ok || !manifestRes.value) {
      return appErr('INVALID_SCHEMA', '请先在「我的空间」绑定域名并激活空间');
    }

    const stagedArticles: ArticleDocumentV1[] = [];
    const newEntries: ContentIndexEntryV1[] = [];
    let lastUri = '';

    for (let i = 0; i < params.notes.length; i++) {
      const item = params.notes[i];
      if (!item) continue;
      const parsed = parseMarkdownNoteWithFrontmatter(item.fileName, item.rawMarkdown);
      const vis = params.defaultVisibility ?? parsed.visibility;
      const now = Date.now() + i;
      const article: ArticleDocumentV1 = {
        schemaVersion: 1,
        id: `art_import_${now}_${i}`,
        authorDotName: params.authorDotName,
        authorAddress: params.authorAddress,
        title: parsed.title,
        tags: parsed.tags,
        markdownBody: parsed.markdownBody,
        createdAt: now,
        updatedAt: now,
      };
      const upRes = await params.engine.uploadPayloadWithVisibility(
        `articles/${article.id}.json`,
        article,
        vis,
        params.circleId,
        params.circleRecipients,
        params.senderPrivateKeyHex
      );
      if (!upRes.ok) return upRes;
      stagedArticles.push(article);
      lastUri = upRes.value.uri;
      newEntries.push({
        id: article.id,
        type: 'article',
        title: article.title,
        summary: parsed.summary,
        tags: article.tags,
        contentHash: upRes.value.contentHash,
        contentUri: upRes.value.uri,
        visibility: vis,
        ...(vis === 'circle' && params.circleId ? { circleId: params.circleId } : {}),
        ...(vis === 'private' ? { circleId: 'private-self' } : {}),
        createdAt: now,
        updatedAt: now,
      });
    }

    const mergedItems = [...newEntries, ...manifestRes.value.items];
    const mergedInterests = Array.from(
      new Set([
        ...manifestRes.value.profile.interests,
        ...newEntries.flatMap((e) => e.tags).slice(0, 6),
      ])
    );
    const snapRes = await params.engine.signAndUploadManifest(
      {
        ...manifestRes.value,
        profile: { ...manifestRes.value.profile, interests: mergedInterests },
        items: mergedItems,
        updatedAt: Date.now(),
      },
      lastUri
    );
    if (!snapRes.ok) return snapRes;
    for (const art of stagedArticles) {
      await params.engine.saveArticleDraft(art);
    }
    return ok({ snapshot: snapRes.value, importedCount: newEntries.length });
  });
}

export async function publishBookListToSpace(
  engine: LocalFirstSyncEngine,
  input: PublishBookListInput
): Promise<Result<PublishSnapshotResult, AppError>> {
  const upRes = await engine.uploadPayloadWithVisibility(
    `book-lists/${input.bookList.id}.json`,
    input.bookList,
    input.visibility,
    input.circleId,
    input.circleRecipients,
    input.senderPrivateKeyHex
  );
  if (!upRes.ok) return upRes;
  const bookTitles = input.bookList.books.map((b) => `《${b.title}》`).join('、');
  const entry: ContentIndexEntryV1 = {
    id: input.bookList.id,
    type: 'book_list',
    title: input.bookList.title,
    summary: `${input.bookList.description} (${input.bookList.books.length} 本：${bookTitles})`.slice(0, 200),
    tags: input.bookList.tags,
    contentHash: upRes.value.contentHash,
    contentUri: upRes.value.uri,
    visibility: input.visibility,
    ...(input.visibility === 'circle' && input.circleId ? { circleId: input.circleId } : {}),
    ...(input.visibility === 'private' ? { circleId: 'private-self' } : {}),
    createdAt: input.bookList.createdAt,
    updatedAt: Date.now(),
  };
  const snap = await engine.appendEntryAndUploadManifest(entry);
  if (snap.ok) await engine.getLocalRepo().upsertExtraDoc(input.bookList.id, input.bookList);
  return snap;
}

export async function publishMediaPostToSpace(
  engine: LocalFirstSyncEngine,
  input: PublishMediaPostInput
): Promise<Result<PublishSnapshotResult, AppError>> {
  const upRes = await engine.uploadPayloadWithVisibility(
    `media-posts/${input.mediaPost.id}.json`,
    input.mediaPost,
    input.visibility,
    input.circleId,
    input.circleRecipients,
    input.senderPrivateKeyHex
  );
  if (!upRes.ok) return upRes;
  const entry: ContentIndexEntryV1 = {
    id: input.mediaPost.id,
    type: 'media_post',
    title: input.mediaPost.title,
    summary: input.mediaPost.captionMarkdown.slice(0, 200),
    tags: input.mediaPost.tags,
    contentHash: upRes.value.contentHash,
    contentUri: upRes.value.uri,
    visibility: input.visibility,
    ...(input.visibility === 'circle' && input.circleId ? { circleId: input.circleId } : {}),
    ...(input.visibility === 'private' ? { circleId: 'private-self' } : {}),
    createdAt: input.mediaPost.createdAt,
    updatedAt: Date.now(),
  };
  const snap = await engine.appendEntryAndUploadManifest(entry);
  if (snap.ok) await engine.getLocalRepo().upsertExtraDoc(input.mediaPost.id, input.mediaPost);
  return snap;
}

/** F-15: Synchronize circle membership into SpaceManifestV1.circles and re-sign manifest. */
export function syncCircleMembershipToManifest(
  engine: LocalFirstSyncEngine,
  entry: CircleMembershipEntryV1
): Promise<Result<PublishSnapshotResult | null, AppError>> {
  return engine.runSerialized(async () => {
    const manifestRes = await engine.getLocalManifest();
    if (!manifestRes.ok || !manifestRes.value) return ok(null);
    const existing = manifestRes.value.circles.filter((c) => c.circleId !== entry.circleId);
    return engine.signAndUploadManifest(
      { ...manifestRes.value, circles: [entry, ...existing], updatedAt: Date.now() },
      ''
    );
  });
}

/** F-06: Stamp redirectTo onto an existing SpaceManifestV1 when upgrading to a standalone .dot domain. */
export function stampRedirectTargetOnManifest(
  engine: LocalFirstSyncEngine,
  redirectTo: string
): Promise<Result<PublishSnapshotResult, AppError>> {
  return engine.runSerialized(async () => {
    const manifestRes = await engine.getLocalManifest();
    if (!manifestRes.ok || !manifestRes.value) return appErr('INVALID_SCHEMA', '尚未初始化个人空间，无法配置重定向目标');
    const cleanTarget = redirectTo.trim().toLowerCase();
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.dot$/.test(cleanTarget)) return appErr('INVALID_SCHEMA', '重定向目标必须是有效的 .dot 域名');
    if (cleanTarget === manifestRes.value.dotName.trim().toLowerCase()) return appErr('INVALID_SCHEMA', '重定向目标不能指向当前空间自身');
    return engine.signAndUploadManifest({ ...manifestRes.value, redirectTo: cleanTarget, updatedAt: Date.now() }, '');
  });
}
