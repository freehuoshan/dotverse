import { appErr, ok, type AppError, type Result } from './result.js';
import {
  ALLOWED_EXTERNAL_GATEWAY_PATTERNS,
  validateExternalGatewayUrl,
  validateStorageUrlOrCanonicalUri,
} from './dynamic-url-guard.js';
import type {
  ArticleDocumentV1,
  BookNoteDocumentV1,
  ContentIndexEntryV1,
  SpaceManifestV1,
  SpaceTheme,
  StorageDriverType,
} from './schemas.js';

export { ALLOWED_EXTERNAL_GATEWAY_PATTERNS, validateExternalGatewayUrl };

export const STATEMENT_MAX_BYTES = 512;

/** Hard cap for temporary zero-config trial JSON blobs on Asset Hub (media/large docs MUST use BYOS). */
export const ONCHAIN_TRIAL_BLOB_MAX_BYTES = 8192;

const VALID_THEMES: ReadonlySet<SpaceTheme> = new Set([
  'serif-light',
  'minimal-dark',
  'forest',
]);

const VALID_DRIVERS: ReadonlySet<StorageDriverType> = new Set([
  'arweave',
  'ipfs',
  'r2',
  'gdrive',
  'ps-node',
]);

export function getUtf8ByteLength(payload: unknown): number {
  const serialized = JSON.stringify(payload);
  if (serialized === undefined) {
    return 0;
  }
  return new TextEncoder().encode(serialized).byteLength;
}

export function assertStatementSize(payload: unknown): Result<number, AppError> {
  const serialized = JSON.stringify(payload);
  if (serialized === undefined) {
    return appErr('INVALID_SCHEMA', 'Statement payload is not JSON-serializable');
  }
  const bytes = new TextEncoder().encode(serialized).byteLength;
  if (bytes > STATEMENT_MAX_BYTES) {
    return appErr(
      'PAYLOAD_TOO_LARGE',
      `Statement payload exceeds ${STATEMENT_MAX_BYTES} bytes: got ${bytes} bytes`
    );
  }
  return ok(bytes);
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isStringArray(val: unknown): val is readonly string[] {
  return Array.isArray(val) && val.every((item) => typeof item === 'string');
}

function isValidContentItem(val: unknown): val is ContentIndexEntryV1 {
  if (!isRecord(val)) return false;
  const validTypes = new Set(['post', 'article', 'video', 'book_note', 'book_list', 'media_post']);
  const validVis = new Set(['public', 'circle', 'private']);
  return (
    typeof val['id'] === 'string' &&
    val['id'].length > 0 &&
    typeof val['type'] === 'string' &&
    validTypes.has(val['type']) &&
    typeof val['title'] === 'string' &&
    typeof val['summary'] === 'string' &&
    isStringArray(val['tags']) &&
    typeof val['contentHash'] === 'string' &&
    typeof val['contentUri'] === 'string' &&
    validateStorageUrlOrCanonicalUri(val['contentUri']).ok &&
    typeof val['visibility'] === 'string' &&
    validVis.has(val['visibility']) &&
    typeof val['createdAt'] === 'number' &&
    typeof val['updatedAt'] === 'number'
  );
}

export function validateSpaceManifestV1(
  input: unknown
): Result<SpaceManifestV1, AppError> {
  if (!isRecord(input)) {
    return appErr('INVALID_SCHEMA', 'Manifest must be an object');
  }
  if (input['schemaVersion'] !== 1) {
    return appErr('INVALID_SCHEMA', 'Unsupported or missing schemaVersion');
  }
  if (typeof input['dotName'] !== 'string' || !input['dotName'].endsWith('.dot')) {
    return appErr('INVALID_SCHEMA', 'dotName must be a valid .dot name');
  }
  if (typeof input['ownerAddress'] !== 'string' || input['ownerAddress'].length < 8) {
    return appErr('INVALID_SCHEMA', 'ownerAddress must be a non-empty SS58 string');
  }
  if (typeof input['personhoodVerified'] !== 'boolean') {
    return appErr('INVALID_SCHEMA', 'personhoodVerified must be boolean');
  }

  const profile = input['profile'];
  if (
    !isRecord(profile) ||
    typeof profile['displayName'] !== 'string' ||
    typeof profile['bio'] !== 'string' ||
    typeof profile['theme'] !== 'string' ||
    !VALID_THEMES.has(profile['theme'] as SpaceTheme) ||
    !isStringArray(profile['interests'])
  ) {
    return appErr('INVALID_SCHEMA', 'Invalid profile structure in SpaceManifestV1');
  }

  const storageConfig = input['storageConfig'];
  if (
    !isRecord(storageConfig) ||
    typeof storageConfig['primaryDriver'] !== 'string' ||
    !VALID_DRIVERS.has(storageConfig['primaryDriver'] as StorageDriverType) ||
    typeof storageConfig['publicGatewayPrefix'] !== 'string' ||
    !validateStorageUrlOrCanonicalUri(storageConfig['publicGatewayPrefix']).ok
  ) {
    return appErr(
      'INVALID_SCHEMA',
      'Invalid storageConfig or unauthorized publicGatewayPrefix'
    );
  }

  if (!Array.isArray(input['items']) || !input['items'].every(isValidContentItem)) {
    return appErr('INVALID_SCHEMA', 'Invalid items array in SpaceManifestV1');
  }
  if (!Array.isArray(input['circles'])) {
    return appErr('INVALID_SCHEMA', 'circles must be an array');
  }
  if (typeof input['updatedAt'] !== 'number' || typeof input['signature'] !== 'string') {
    return appErr('INVALID_SCHEMA', 'Missing updatedAt or signature');
  }

  return ok(input as unknown as SpaceManifestV1);
}

export function validateArticleDocumentV1(
  input: unknown
): Result<ArticleDocumentV1, AppError> {
  if (!isRecord(input) || input['schemaVersion'] !== 1) {
    return appErr('INVALID_SCHEMA', 'ArticleDocumentV1 requires schemaVersion: 1');
  }
  if (
    typeof input['id'] !== 'string' ||
    typeof input['authorDotName'] !== 'string' ||
    typeof input['authorAddress'] !== 'string' ||
    typeof input['title'] !== 'string' ||
    !isStringArray(input['tags']) ||
    typeof input['markdownBody'] !== 'string' ||
    typeof input['createdAt'] !== 'number' ||
    typeof input['updatedAt'] !== 'number'
  ) {
    return appErr('INVALID_SCHEMA', 'Missing required fields in ArticleDocumentV1');
  }
  return ok(input as unknown as ArticleDocumentV1);
}

export function validateBookNoteDocumentV1(
  input: unknown
): Result<BookNoteDocumentV1, AppError> {
  if (!isRecord(input) || input['schemaVersion'] !== 1) {
    return appErr('INVALID_SCHEMA', 'BookNoteDocumentV1 requires schemaVersion: 1');
  }
  if (
    typeof input['id'] !== 'string' ||
    typeof input['authorDotName'] !== 'string' ||
    typeof input['authorAddress'] !== 'string' ||
    typeof input['bookIdentifier'] !== 'string' ||
    typeof input['bookTitle'] !== 'string' ||
    typeof input['bookAuthor'] !== 'string' ||
    !Array.isArray(input['highlights']) ||
    typeof input['markdownReview'] !== 'string' ||
    !isStringArray(input['tags']) ||
    typeof input['createdAt'] !== 'number' ||
    typeof input['updatedAt'] !== 'number'
  ) {
    return appErr('INVALID_SCHEMA', 'Missing required fields in BookNoteDocumentV1');
  }
  return ok(input as unknown as BookNoteDocumentV1);
}
