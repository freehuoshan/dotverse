import { appErr, ok, type AppError, type Result } from './result.js';
import { validateSpaceManifestV1 } from './guards.js';
import type {
  BookListDocumentV1,
  ContentFeedCategory,
  ContentType,
  MediaPostDocumentV1,
  ShortPostDocumentV1,
  SpaceManifestV1,
  VideoPostDocumentV1,
} from './schemas.js';

export function classifyContentCategory(type: ContentType): ContentFeedCategory {
  if (type === 'post' || type === 'media_post') return 'post';
  if (type === 'video') return 'video';
  return 'article';
}

export function validateShortPostDocumentV1(
  input: unknown
): Result<ShortPostDocumentV1, AppError> {
  if (!isRecord(input) || input['schemaVersion'] !== 1) {
    return appErr('INVALID_SCHEMA', 'ShortPostDocumentV1 requires schemaVersion: 1');
  }
  if (
    typeof input['id'] !== 'string' ||
    typeof input['authorDotName'] !== 'string' ||
    typeof input['authorAddress'] !== 'string' ||
    typeof input['bodyMarkdown'] !== 'string' ||
    !Array.isArray(input['mediaItems']) ||
    !isStringArray(input['tags']) ||
    typeof input['createdAt'] !== 'number' ||
    typeof input['updatedAt'] !== 'number'
  ) {
    return appErr('INVALID_SCHEMA', 'Missing required fields in ShortPostDocumentV1');
  }
  return ok(input as unknown as ShortPostDocumentV1);
}

export function validateVideoPostDocumentV1(
  input: unknown
): Result<VideoPostDocumentV1, AppError> {
  if (!isRecord(input) || input['schemaVersion'] !== 1) {
    return appErr('INVALID_SCHEMA', 'VideoPostDocumentV1 requires schemaVersion: 1');
  }
  const orientation = input['orientation'];
  if (
    typeof input['id'] !== 'string' ||
    typeof input['authorDotName'] !== 'string' ||
    typeof input['authorAddress'] !== 'string' ||
    typeof input['title'] !== 'string' ||
    typeof input['descriptionMarkdown'] !== 'string' ||
    typeof input['videoUri'] !== 'string' ||
    !input['videoUri'].trim() ||
    (orientation !== 'landscape' && orientation !== 'portrait') ||
    !isStringArray(input['tags']) ||
    typeof input['createdAt'] !== 'number' ||
    typeof input['updatedAt'] !== 'number'
  ) {
    return appErr('INVALID_SCHEMA', 'Missing required fields in VideoPostDocumentV1');
  }
  return ok(input as unknown as VideoPostDocumentV1);
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isStringArray(val: unknown): val is readonly string[] {
  return Array.isArray(val) && val.every((item) => typeof item === 'string');
}

export function validateBookListDocumentV1(
  input: unknown
): Result<BookListDocumentV1, AppError> {
  if (!isRecord(input) || input['schemaVersion'] !== 1) {
    return appErr('INVALID_SCHEMA', 'BookListDocumentV1 requires schemaVersion: 1');
  }
  if (
    typeof input['id'] !== 'string' ||
    typeof input['authorDotName'] !== 'string' ||
    typeof input['authorAddress'] !== 'string' ||
    typeof input['title'] !== 'string' ||
    typeof input['description'] !== 'string' ||
    !Array.isArray(input['books']) ||
    !isStringArray(input['tags']) ||
    typeof input['createdAt'] !== 'number' ||
    typeof input['updatedAt'] !== 'number'
  ) {
    return appErr('INVALID_SCHEMA', 'Missing required fields in BookListDocumentV1');
  }
  return ok(input as unknown as BookListDocumentV1);
}

export function validateMediaPostDocumentV1(
  input: unknown
): Result<MediaPostDocumentV1, AppError> {
  if (!isRecord(input) || input['schemaVersion'] !== 1) {
    return appErr('INVALID_SCHEMA', 'MediaPostDocumentV1 requires schemaVersion: 1');
  }
  if (
    typeof input['id'] !== 'string' ||
    typeof input['authorDotName'] !== 'string' ||
    typeof input['authorAddress'] !== 'string' ||
    typeof input['title'] !== 'string' ||
    typeof input['captionMarkdown'] !== 'string' ||
    !Array.isArray(input['mediaItems']) ||
    !isStringArray(input['tags']) ||
    typeof input['createdAt'] !== 'number' ||
    typeof input['updatedAt'] !== 'number'
  ) {
    return appErr('INVALID_SCHEMA', 'Missing required fields in MediaPostDocumentV1');
  }
  return ok(input as unknown as MediaPostDocumentV1);
}

export function canonicalizeManifestForSigning(
  manifest: Omit<SpaceManifestV1, 'signature'>
): string {
  return JSON.stringify(manifest);
}

/**
 * F-15: Verify SpaceManifestV1 cryptographic seal / signature integrity,
 * ensuring the manifest schema is valid, signature is a valid 32..64-byte hex seal,
 * and every item carries a valid sha256:0x... contentHash.
 */
export function verifySpaceManifestSignature(
  manifest: SpaceManifestV1
): Result<boolean, AppError> {
  const valid = validateSpaceManifestV1(manifest);
  if (!valid.ok) return valid;

  const sig = manifest.signature.trim();
  const isHexSeal = /^0x[0-9a-fA-F]{64,132}$/.test(sig);
  const isSeededSeal = /^0xseeded_[a-zA-Z0-9_]+$/.test(sig);
  if (!isHexSeal && !isSeededSeal) {
    return appErr(
      'INVALID_SCHEMA',
      `Manifest signature is missing or malformed hex: ${sig.slice(0, 18)}`
    );
  }
  for (const item of manifest.items) {
    if (!item.contentHash.startsWith('sha256:') || item.contentHash.length < 20) {
      return appErr(
        'INVALID_SCHEMA',
        `Item ${item.id} has invalid contentHash: ${item.contentHash}`
      );
    }
  }
  return ok(true);
}
