import {
  type AppError,
  type ContentIndexEntryV1,
  type ContentVisibility,
  type Result,
  type ShortPostDocumentV1,
  type VideoPostDocumentV1,
} from '@research/shared-types';
import type { CircleRecipientInput } from './circle-crypto.js';
import type { LocalFirstSyncEngine, PublishSnapshotResult } from './local-first-engine.js';

export interface PublishShortPostInput {
  readonly post: ShortPostDocumentV1;
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
  readonly circleRecipients?: readonly CircleRecipientInput[];
  readonly senderPrivateKeyHex?: string;
}

export interface PublishVideoPostInput {
  readonly video: VideoPostDocumentV1;
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
  readonly circleRecipients?: readonly CircleRecipientInput[];
  readonly senderPrivateKeyHex?: string;
}

function summarizeMarkdown(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '[$1]')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[#*`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function publishShortPostToSpace(
  engine: LocalFirstSyncEngine,
  input: PublishShortPostInput
): Promise<Result<PublishSnapshotResult, AppError>> {
  const upRes = await engine.uploadPayloadWithVisibility(
    `posts/${input.post.id}.json`,
    input.post,
    input.visibility,
    input.circleId,
    input.circleRecipients,
    input.senderPrivateKeyHex
  );
  if (!upRes.ok) return upRes;

  const cleanBody = summarizeMarkdown(input.post.bodyMarkdown);
  const firstImage = input.post.mediaItems.find((m) => m.mimeType.startsWith('image/'));
  const hasVideo = input.post.mediaItems.some((m) => m.mimeType.startsWith('video/'));
  const derivedTitle =
    cleanBody.slice(0, 42) ||
    (hasVideo ? '短视频动态' : firstImage ? '图文动态' : '短帖动态');

  const entry: ContentIndexEntryV1 = {
    id: input.post.id,
    type: 'post',
    title: derivedTitle,
    summary: cleanBody.slice(0, 220),
    tags: input.post.tags,
    contentHash: upRes.value.contentHash,
    contentUri: upRes.value.uri,
    ...(firstImage ? { mediaPreviewUri: firstImage.uri } : {}),
    visibility: input.visibility,
    ...(input.visibility === 'circle' && input.circleId ? { circleId: input.circleId } : {}),
    ...(input.visibility === 'private' ? { circleId: 'private-self' } : {}),
    createdAt: input.post.createdAt,
    updatedAt: Date.now(),
  };
  const snap = await engine.appendEntryAndUploadManifest(entry);
  if (snap.ok) await engine.getLocalRepo().upsertExtraDoc(input.post.id, input.post);
  return snap;
}

export async function publishVideoPostToSpace(
  engine: LocalFirstSyncEngine,
  input: PublishVideoPostInput
): Promise<Result<PublishSnapshotResult, AppError>> {
  const upRes = await engine.uploadPayloadWithVisibility(
    `videos/${input.video.id}.json`,
    input.video,
    input.visibility,
    input.circleId,
    input.circleRecipients,
    input.senderPrivateKeyHex
  );
  if (!upRes.ok) return upRes;

  const cleanDesc = summarizeMarkdown(input.video.descriptionMarkdown);
  const entry: ContentIndexEntryV1 = {
    id: input.video.id,
    type: 'video',
    title: input.video.title.trim() || '未命名视频',
    summary: cleanDesc.slice(0, 200) || (input.video.orientation === 'portrait' ? '竖屏短视频' : '横屏视频'),
    tags: input.video.tags,
    contentHash: upRes.value.contentHash,
    contentUri: upRes.value.uri,
    ...(input.video.posterUri ? { mediaPreviewUri: input.video.posterUri } : {}),
    videoOrientation: input.video.orientation,
    visibility: input.visibility,
    ...(input.visibility === 'circle' && input.circleId ? { circleId: input.circleId } : {}),
    ...(input.visibility === 'private' ? { circleId: 'private-self' } : {}),
    createdAt: input.video.createdAt,
    updatedAt: Date.now(),
  };
  const snap = await engine.appendEntryAndUploadManifest(entry);
  if (snap.ok) await engine.getLocalRepo().upsertExtraDoc(input.video.id, input.video);
  return snap;
}
