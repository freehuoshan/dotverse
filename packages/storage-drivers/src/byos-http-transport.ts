import {
  appErr, ok, validateDynamicExternalUrl, type AppError, type Result, type StorageDriverType,
} from '@research/shared-types';
import { deleteUriFromGoogleDrive, uploadBlobToGoogleDrive, uploadJsonToGoogleDrive } from './gdrive-http-transport.js';
import { R2_MULTIPART_THRESHOLD_BYTES, uploadBlobMultipartToR2, type BlobUploadProgressCallback } from './r2-multipart-upload.js';
import { deleteObjectFromR2S3, putObjectToR2S3, type R2S3Credentials } from './r2-s3-sigv4.js';
import { uploadBlobMultipartToR2S3 } from './r2-s3-multipart.js';
import {
  getBlobSourceSize,
  readBlobSourceSlice,
  type BlobSource,
  type UploadCheckpointStore,
} from './resumable-upload.js';

export interface ByosHttpConfig {
  readonly driverType: StorageDriverType;
  readonly gatewayPrefix: string;
  readonly uploadEndpoint?: string;
  readonly authorizationToken?: string;
  readonly r2AccessKeyId?: string;
  readonly r2SecretAccessKey?: string;
}

export interface BlobUploadControlOptions {
  readonly fileHashHex?: string;
  readonly checkpointStore?: UploadCheckpointStore;
  readonly checkpointKey?: string;
  readonly signal?: AbortSignal;
}

function timeoutSignal(ms: number): { readonly signal: AbortSignal } | Record<string, never> {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? { signal: AbortSignal.timeout(ms) }
    : {};
}

function resolveR2S3Creds(cfg: ByosHttpConfig): R2S3Credentials | null {
  if (cfg.driverType !== 'r2') return null;
  const ep = cfg.uploadEndpoint?.trim();
  const ak = cfg.r2AccessKeyId?.trim();
  const sk = cfg.r2SecretAccessKey?.trim();
  if (!ep || !ak || !sk) return null;
  return { bucketS3Endpoint: ep, accessKeyId: ak, secretAccessKey: sk };
}

function resolveHttpTarget(uploadEndpoint: string | undefined, objectKey: string, fallbackUri: string): string {
  const ep = uploadEndpoint?.trim();
  if (!ep) return fallbackUri;
  return ep.endsWith('/') ? `${ep}${objectKey}` : ep;
}

async function extractUriFromResponse(resp: Response, gatewayPrefix: string, fallbackUri: string): Promise<string> {
  try {
    const ct = resp.headers.get('content-type') ?? '';
    if (ct.includes('application/json')) {
      const body = (await resp.json()) as { url?: string; uri?: string; IpfsHash?: string; id?: string };
      if (body.url) return body.url;
      if (body.uri) return body.uri;
      if (body.IpfsHash) return `${gatewayPrefix}${body.IpfsHash}`;
      if (body.id) return `${gatewayPrefix}${body.id}`;
    }
  } catch { /* Standard S3/R2 200/201 empty body -> use publicGatewayPrefix + objectKey */ }
  return fallbackUri;
}

export async function uploadJsonOverByosHttp(
  cfg: ByosHttpConfig,
  objectKey: string,
  serialized: string,
  payload: unknown,
  fallbackUri: string,
  existingUri?: string
): Promise<Result<string, AppError>> {
  if (typeof globalThis.fetch !== 'function') {
    return appErr('STORAGE_UPLOAD_FAILED', '当前运行环境不支持外部 HTTP 上传');
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.authorizationToken) {
    headers['Authorization'] = `Bearer ${cfg.authorizationToken}`;
  }

  if (cfg.driverType === 'gdrive') {
    return uploadJsonToGoogleDrive(cfg, objectKey, serialized, existingUri);
  }
  const s3Creds = resolveR2S3Creds(cfg);
  if (s3Creds) {
    return putObjectToR2S3({
      creds: s3Creds, objectKey, body: serialized, contentType: 'application/json', publicUri: fallbackUri, timeoutMs: 25_000,
    });
  }

  if (cfg.driverType === 'ipfs') {
    const endpoint = cfg.uploadEndpoint || 'https://api.pinata.cloud/pinning/pinJSONToIPFS';
    const check = validateDynamicExternalUrl(endpoint);
    if (!check.ok) return check;
    try {
      const resp = await globalThis.fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ pinataContent: payload, pinataMetadata: { name: objectKey } }),
        ...timeoutSignal(25_000),
      });
      if (!resp.ok) {
        return appErr('STORAGE_UPLOAD_FAILED', `Pinata IPFS 上传失败 (HTTP ${resp.status})`);
      }
      const resolved = await extractUriFromResponse(resp, cfg.gatewayPrefix, fallbackUri);
      const valid = validateDynamicExternalUrl(resolved);
      return valid.ok ? ok(resolved) : valid;
    } catch (cause) {
      return appErr('STORAGE_UPLOAD_FAILED', `Pinata IPFS 上传网络异常: ${endpoint}`, cause);
    }
  }

  const uploadTarget = resolveHttpTarget(cfg.uploadEndpoint, objectKey, fallbackUri);
  const check = validateDynamicExternalUrl(uploadTarget);
  if (!check.ok) return check;
  try {
    const method = uploadTarget.includes('uploader.irys.xyz') ? 'POST' : 'PUT';
    const resp = await globalThis.fetch(uploadTarget, {
      method,
      headers,
      body: serialized,
      ...timeoutSignal(25_000),
    });
    if (!resp.ok) {
      return appErr('STORAGE_UPLOAD_FAILED', `Gateway HTTP ${method} returned ${resp.status}`);
    }
    const resolved = await extractUriFromResponse(resp, cfg.gatewayPrefix, fallbackUri);
    const valid = validateDynamicExternalUrl(resolved);
    return valid.ok ? ok(resolved) : valid;
  } catch (cause) {
    return appErr('STORAGE_UPLOAD_FAILED', `Failed HTTP upload to ${uploadTarget}`, cause);
  }
}

export async function uploadBlobOverByosHttp(
  cfg: ByosHttpConfig,
  objectKey: string,
  cleanName: string,
  mimeType: string,
  source: BlobSource,
  onProgress?: BlobUploadProgressCallback,
  ctrl?: BlobUploadControlOptions
): Promise<Result<string, AppError>> {
  if (typeof globalThis.fetch !== 'function') {
    return appErr('STORAGE_UPLOAD_FAILED', '当前运行环境不支持外部 HTTP 上传');
  }
  const totalBytes = getBlobSourceSize(source);
  const fallbackUri = `${cfg.gatewayPrefix}${objectKey}`;
  const s3Creds = resolveR2S3Creds(cfg);
  if (s3Creds) {
    if (totalBytes > R2_MULTIPART_THRESHOLD_BYTES) {
      return uploadBlobMultipartToR2S3({
        creds: s3Creds, objectKey, mimeType, source, publicUri: fallbackUri,
        ...(onProgress ? { onProgress } : {}),
        ...(ctrl?.fileHashHex ? { fileHashHex: ctrl.fileHashHex } : {}),
        ...(ctrl?.checkpointStore ? { checkpointStore: ctrl.checkpointStore } : {}),
        ...(ctrl?.checkpointKey ? { checkpointKey: ctrl.checkpointKey } : {}),
        ...(ctrl?.signal ? { signal: ctrl.signal } : {}),
      });
    }
    onProgress?.(20, '正在直传文件至自有存储...');
    const putRes = await putObjectToR2S3({
      creds: s3Creds, objectKey, body: source, contentType: mimeType || 'application/octet-stream', publicUri: fallbackUri,
      ...(ctrl?.signal ? { signal: ctrl.signal } : {}),
    });
    if (putRes.ok) onProgress?.(100, '上传完成！');
    return putRes;
  }

  const bytes = source instanceof Uint8Array ? source : await readBlobSourceSlice(source, 0, totalBytes);
  if (cfg.driverType === 'gdrive') {
    return uploadBlobToGoogleDrive(cfg, objectKey, cleanName, mimeType, bytes);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  if (cfg.driverType === 'ipfs') {
    const rawEp = cfg.uploadEndpoint?.trim();
    const endpoint = rawEp
      ? rawEp.replace(/\/pinJSONToIPFS$/i, '/pinFileToIPFS')
      : 'https://api.pinata.cloud/pinning/pinFileToIPFS';
    const check = validateDynamicExternalUrl(endpoint);
    if (!check.ok) return check;
    try {
      const form = new FormData();
      form.append('file', new Blob([copy], { type: mimeType }), cleanName);
      const headers: Record<string, string> = {};
      if (cfg.authorizationToken) headers['Authorization'] = `Bearer ${cfg.authorizationToken}`;
      const resp = await globalThis.fetch(endpoint, {
        method: 'POST', headers, body: form, ...timeoutSignal(45_000),
      });
      if (!resp.ok) {
        return appErr('STORAGE_UPLOAD_FAILED', `Pinata 文件上传失败 (HTTP ${resp.status})`);
      }
      const resolved = await extractUriFromResponse(resp, cfg.gatewayPrefix, '');
      const valid = validateDynamicExternalUrl(resolved);
      return valid.ok ? ok(resolved) : valid;
    } catch (cause) {
      return appErr('STORAGE_UPLOAD_FAILED', 'IPFS 媒体上传网络失败', cause);
    }
  }

  const target = resolveHttpTarget(cfg.uploadEndpoint, objectKey, fallbackUri);
  const check = validateDynamicExternalUrl(target);
  if (!check.ok) return check;
  if (cfg.driverType === 'r2' && bytes.byteLength > R2_MULTIPART_THRESHOLD_BYTES) {
    const mpRes = await uploadBlobMultipartToR2({
      cfg, targetUrl: target, mimeType, bytes, fallbackUri, ...(onProgress ? { onProgress } : {}),
    });
    if (!mpRes.ok) return mpRes;
    if (mpRes.value.usedMultipart) return ok(mpRes.value.uri);
  }
  try {
    onProgress?.(20, '正在直传文件至自有存储...');
    const headers: Record<string, string> = { 'Content-Type': mimeType || 'application/octet-stream' };
    if (cfg.authorizationToken) headers['Authorization'] = `Bearer ${cfg.authorizationToken}`;
    const resp = await globalThis.fetch(target, {
      method: 'PUT', headers, body: copy, ...timeoutSignal(45_000),
    });
    if (!resp.ok) {
      return appErr('STORAGE_UPLOAD_FAILED', `自有存储文件上传失败 (HTTP ${resp.status})`);
    }
    const resolved = await extractUriFromResponse(resp, cfg.gatewayPrefix, fallbackUri);
    const valid = validateDynamicExternalUrl(resolved);
    if (valid.ok) onProgress?.(100, '上传完成！');
    return valid.ok ? ok(resolved) : valid;
  } catch (cause) {
    return appErr('STORAGE_UPLOAD_FAILED', `自有存储文件上传异常: ${target}`, cause);
  }
}

export interface RemoteDeleteOutcome {
  readonly deleted: boolean;
  readonly note?: string;
}

export function extractIpfsCidFromUri(uri: string): string | null {
  const clean = uri.trim();
  const pathMatch = /\/ipfs\/([a-zA-Z0-9]{16,})/.exec(clean);
  if (pathMatch?.[1]) return pathMatch[1];
  const schemeMatch = /^ipfs:\/\/([a-zA-Z0-9]{16,})/.exec(clean);
  return schemeMatch?.[1] ?? null;
}

export async function deleteUriOverByosHttp(
  cfg: ByosHttpConfig,
  targetUri: string
): Promise<Result<RemoteDeleteOutcome, AppError>> {
  if (typeof globalThis.fetch !== 'function') {
    return ok({ deleted: false, note: '当前环境不支持远端清理请求' });
  }
  const cleanUri = targetUri.trim();
  if (!cleanUri) return ok({ deleted: false });

  if (cfg.driverType === 'arweave') {
    return ok({ deleted: false, note: 'Arweave 为永久不可变存储，仅已从目录索引移除' });
  }

  if (cfg.driverType === 'gdrive') {
    return deleteUriFromGoogleDrive(cfg, cleanUri);
  }

  const headers: Record<string, string> = {};
  if (cfg.authorizationToken) {
    headers['Authorization'] = `Bearer ${cfg.authorizationToken}`;
  }

  if (cfg.driverType === 'ipfs') {
    const cid = extractIpfsCidFromUri(cleanUri);
    if (!cid) return ok({ deleted: false, note: '非标准 IPFS CID，跳过远端 unpin' });
    const endpoint = `https://api.pinata.cloud/pinning/unpin/${cid}`;
    const check = validateDynamicExternalUrl(endpoint);
    if (!check.ok) return ok({ deleted: false, note: check.error.message });
    try {
      const resp = await globalThis.fetch(endpoint, { method: 'DELETE', headers });
      if (resp.ok || resp.status === 404) return ok({ deleted: true });
      if (resp.status === 401 || resp.status === 403) return ok({ deleted: false, note: `Pinata JWT 未开启 unpin 权限 (HTTP ${resp.status})` });
      return ok({ deleted: false, note: `Pinata unpin 返回 HTTP ${resp.status}` });
    } catch { return ok({ deleted: false, note: 'Pinata unpin 网络异常，本地与目录已移除' }); }
  }

  const normalizedPrefix = cfg.gatewayPrefix.endsWith('/') ? cfg.gatewayPrefix : `${cfg.gatewayPrefix}/`;
  if (!cleanUri.startsWith(normalizedPrefix) || !cfg.uploadEndpoint) return ok({ deleted: false, note: '该对象不属于当前 R2 网关前缀，跳过远端清理' });
  const objectKey = cleanUri.slice(normalizedPrefix.length);
  const s3Creds = resolveR2S3Creds(cfg);
  if (s3Creds) return deleteObjectFromR2S3({ creds: s3Creds, objectKey });
  const deleteUrl = resolveHttpTarget(cfg.uploadEndpoint, objectKey, cleanUri);
  const check = validateDynamicExternalUrl(deleteUrl);
  if (!check.ok) return ok({ deleted: false, note: check.error.message });
  try {
    const resp = await globalThis.fetch(deleteUrl, { method: 'DELETE', headers });
    if (resp.ok || resp.status === 404) return ok({ deleted: true });
    return ok({ deleted: false, note: `R2 DELETE 返回 HTTP ${resp.status}` });
  } catch { return ok({ deleted: false, note: 'R2 DELETE 网络异常，本地与目录已移除' }); }
}
