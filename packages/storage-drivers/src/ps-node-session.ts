import { appErr, ok, type AppError, type Result } from '@research/shared-types';
import type { PsNodeClient } from './ps-node-client.js';
import {
  buildPsNodePublicFileUrl,
  parsePsNodePublicFileUrl,
  type PsNodeSessionInfo,
  type PsNodeStoredFile,
} from './ps-node-protocol.js';
import { readBlobSourceSlice, type BlobSource } from './resumable-upload.js';
import type { BlobUploadProgressCallback } from './r2-multipart-upload.js';

export interface PsNodeMemorySession {
  readonly token: string;
  readonly spaceId: string;
  readonly session: PsNodeSessionInfo;
  readonly origin: string;
}

/**
 * Strictly IN-MEMORY session store (`authentication.md` §3.1 / `VAT-16`).
 * Bearer tokens NEVER touch LocalKvStore, localStorage, or FlightRecorder.
 */
const psNodeMemorySessions = new Map<string, PsNodeMemorySession>();

function sessionKey(accountAddress: string | undefined, origin: string): string {
  return `${accountAddress || 'anon'}::${origin.trim().replace(/\/+$/, '').toLowerCase()}`;
}

export function getPsNodeMemorySession(accountAddress: string | undefined, origin: string): PsNodeMemorySession | null {
  return psNodeMemorySessions.get(sessionKey(accountAddress, origin)) ?? null;
}

export function setPsNodeMemorySession(accountAddress: string | undefined, origin: string, session: PsNodeMemorySession): void {
  psNodeMemorySessions.set(sessionKey(accountAddress, origin), session);
}

export function clearPsNodeMemorySession(accountAddress: string | undefined, origin: string): void {
  psNodeMemorySessions.delete(sessionKey(accountAddress, origin));
}

export function clearAllPsNodeMemorySessions(): void {
  psNodeMemorySessions.clear();
}

export async function uploadBlobToPsNode(params: {
  readonly client: PsNodeClient;
  readonly token: string;
  readonly source: BlobSource;
  readonly digestHex: string;
  readonly totalBytes: number;
  readonly smallUploadMax: number;
  readonly chunkSizeMax: number;
  readonly onProgress?: BlobUploadProgressCallback;
  readonly signal?: AbortSignal;
}): Promise<Result<PsNodeStoredFile, AppError>> {
  const idemp = `dv-${params.digestHex.slice(0, 16)}-${Date.now()}`;
  if (params.totalBytes <= params.smallUploadMax) {
    const raw = params.source instanceof Uint8Array ? params.source : await readBlobSourceSlice(params.source, 0, params.totalBytes);
    params.onProgress?.(40, '正在直传文件至自有存储...');
    const res = await params.client.uploadSmallBlob(params.token, raw, idemp, params.signal);
    if (res.ok) params.onProgress?.(100, '上传完成！');
    return res;
  }
  const chunkMax = Math.min(1024 * 1024, Math.max(4096, params.chunkSizeMax));
  const expectedHash = `sha256:${params.digestHex}`;
  const created = await params.client.createResumableUpload(params.token, params.totalBytes, expectedHash, idemp);
  if (!created.ok) return created;
  let offset = created.value.offset;
  while (offset < params.totalBytes) {
    if (params.signal?.aborted) {
      await params.client.abortResumableUpload(params.token, created.value.upload_id).catch(() => null);
      return appErr('STORAGE_UPLOAD_FAILED', '已取消上传并清理云端未合并分片', undefined, 'err.uploadCancelled');
    }
    const end = Math.min(offset + chunkMax, params.totalBytes);
    const chunk = await readBlobSourceSlice(params.source, offset, end);
    const patched = await params.client.appendResumableChunk(params.token, created.value.upload_id, offset, chunk, params.signal);
    if (!patched.ok) return patched;
    offset = patched.value.offset;
    const pct = Math.min(95, Math.max(5, Math.round((offset / params.totalBytes) * 95)));
    params.onProgress?.(pct, `正在分片上传至自托管节点 (${pct}%)...`);
  }
  const done = await params.client.completeResumableUpload(params.token, created.value.upload_id, expectedHash);
  if (done.ok) params.onProgress?.(100, '上传完成！');
  return done;
}

function makeIdempotencyKey(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

export async function publishPsNodeFileAndResolveUrl(params: {
  readonly client: PsNodeClient;
  readonly origin: string;
  readonly token: string;
  readonly spaceId: string;
  readonly kind: 'article' | 'image' | 'video' | 'file';
  readonly title: string;
  readonly fileName: string;
  readonly blobHash: string;
  readonly existingUri?: string;
}): Promise<Result<string, AppError>> {
  const parsedExisting = params.existingUri ? parsePsNodePublicFileUrl(params.existingUri) : null;
  if (parsedExisting && parsedExisting.origin === params.origin && parsedExisting.spaceId === params.spaceId) {
    const cur = await params.client.getPublication(params.token, parsedExisting.pubId);
    if (cur.ok) {
      const updateDraft = {
        kind: params.kind,
        title: params.title.slice(0, 120) || 'DotVerse Object',
        files: [{ file_id: parsedExisting.fileId, role: 'main' as const, name: params.fileName, hash: params.blobHash }],
      };
      const patched = await params.client.patchPublication(params.token, parsedExisting.pubId, cur.value.etag, updateDraft);
      if (patched.ok) {
        const patchedFid = patched.value.publication.draft?.files?.[0]?.file_id ?? parsedExisting.fileId;
        const pub = await params.client.publishPublication(params.token, parsedExisting.pubId, patched.value.etag, makeIdempotencyKey('pub'));
        if (pub.ok) {
          const fid = pub.value.publication.published?.files?.[0]?.file_id ?? patchedFid;
          return ok(buildPsNodePublicFileUrl(params.origin, params.spaceId, parsedExisting.pubId, fid));
        }
      }
    }
  }
  const createDraft = {
    kind: params.kind,
    title: params.title.slice(0, 120) || 'DotVerse Object',
    files: [{ role: 'main' as const, name: params.fileName, hash: params.blobHash }],
  };
  const created = await params.client.createPublication(params.token, createDraft, makeIdempotencyKey('cre'));
  if (!created.ok) return created;
  const createdFid = created.value.publication.draft?.files?.[0]?.file_id;
  const pub = await params.client.publishPublication(params.token, created.value.publication.pub_id, created.value.etag, makeIdempotencyKey('pub'));
  if (!pub.ok) return pub;
  const fid = pub.value.publication.published?.files?.[0]?.file_id ?? createdFid;
  if (!fid) return appErr('STORAGE_UPLOAD_FAILED', 'ps-node 未返回已发布文件 file_id');
  return ok(buildPsNodePublicFileUrl(params.origin, params.spaceId, created.value.publication.pub_id, fid));
}
