import {
  appErr,
  ok,
  validateExternalGatewayUrl,
  type AppError,
  type Result,
} from '@research/shared-types';
import type { ByosHttpConfig, RemoteDeleteOutcome } from './byos-http-transport.js';

/** Safe single-POST limit for Google Apps Script Base64 bridge (~20MB payload after 33% Base64 expansion). */
export const GDRIVE_DIRECT_UPLOAD_MAX_BYTES = 15 * 1024 * 1024;

interface GDriveScriptResponse {
  readonly ok?: boolean;
  readonly id?: string;
  readonly url?: string;
  readonly error?: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x2000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function extractGoogleDriveFileId(uri: string): string | null {
  const clean = uri.trim();
  const lh3 = /lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]{8,})/.exec(clean);
  if (lh3?.[1]) return lh3[1];
  const param = /[?&]id=([a-zA-Z0-9_-]{8,})/.exec(clean);
  if (param?.[1]) return param[1];
  const drivePath = /\/file\/d\/([a-zA-Z0-9_-]{8,})/.exec(clean);
  return drivePath?.[1] ?? null;
}

function resolveAppsScriptUrl(cfg: ByosHttpConfig): Result<string, AppError> {
  const raw = (cfg.uploadEndpoint?.trim() || cfg.gatewayPrefix.trim()).replace(/\/+$/, '');
  const valid = validateExternalGatewayUrl(raw);
  if (!valid.ok) return valid;
  return ok(raw);
}

async function postAppsScript(
  execUrl: string,
  payload: Record<string, unknown>
): Promise<Result<GDriveScriptResponse, AppError>> {
  if (typeof globalThis.fetch !== 'function') {
    return appErr('STORAGE_UPLOAD_FAILED', '当前运行环境不支持外部 HTTP 请求');
  }
  try {
    // CRITICAL: Use text/plain;charset=utf-8 (CORS Simple Request) so browser skips OPTIONS preflight
    const timeoutMs = payload['action'] === 'putBlob' ? 45_000 : 25_000;
    const resp = await globalThis.fetch(execUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify(payload),
      ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(timeoutMs) }
        : {}),
    });
    if (!resp.ok) {
      return appErr(
        'STORAGE_UPLOAD_FAILED',
        `Google Drive Apps Script 返回 HTTP ${resp.status}（请确认 Web 应用权限已设为「所有人」并已发布新版本）`
      );
    }
    const text = await resp.text();
    let body: GDriveScriptResponse;
    try {
      body = JSON.parse(text) as GDriveScriptResponse;
    } catch {
      return appErr(
        'STORAGE_UPLOAD_FAILED',
        'Google Drive Apps Script 未返回有效 JSON（常见原因：部署时「谁可以访问」未设为「所有人」，被重定向到 Google 登录页）'
      );
    }
    if (body.ok === false || body.error) {
      return appErr('STORAGE_UPLOAD_FAILED', `Google Drive 脚本拒绝请求：${body.error ?? '未知错误'}`);
    }
    return ok(body);
  } catch (cause) {
    const isTimeout =
      cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
    return appErr(
      'STORAGE_UPLOAD_FAILED',
      isTimeout
        ? 'Google Drive Apps Script 请求超时，请稍后重试或检查网络连接'
        : `Google Drive Apps Script 网络异常: ${execUrl}`,
      cause
    );
  }
}

export async function uploadJsonToGoogleDrive(
  cfg: ByosHttpConfig,
  objectKey: string,
  serialized: string,
  existingUri?: string
): Promise<Result<string, AppError>> {
  const urlRes = resolveAppsScriptUrl(cfg);
  if (!urlRes.ok) return urlRes;
  // Only reuse existing file ID when it belongs to THIS exact Apps Script deployment
  const sameScript = Boolean(
    existingUri &&
      (existingUri.trim().startsWith(`${urlRes.value}?`) || existingUri.trim().startsWith(`${urlRes.value}/`))
  );
  const existingId = sameScript && existingUri ? extractGoogleDriveFileId(existingUri) : null;
  const postRes = await postAppsScript(urlRes.value, {
    action: 'putJson',
    token: cfg.authorizationToken ?? '',
    key: objectKey,
    content: serialized,
    ...(existingId ? { id: existingId } : {}),
  });
  if (!postRes.ok) return postRes;
  const resolved =
    postRes.value.url ||
    (postRes.value.id ? `${urlRes.value}?id=${encodeURIComponent(postRes.value.id)}` : '');
  return validateExternalGatewayUrl(resolved);
}

export async function uploadBlobToGoogleDrive(
  cfg: ByosHttpConfig,
  objectKey: string,
  cleanName: string,
  mimeType: string,
  bytes: Uint8Array
): Promise<Result<string, AppError>> {
  if (bytes.byteLength > GDRIVE_DIRECT_UPLOAD_MAX_BYTES) {
    const mb = (bytes.byteLength / (1024 * 1024)).toFixed(1);
    return appErr(
      'PAYLOAD_TOO_LARGE',
      `文件大小 ${mb} MB 超过 Google Drive 脚本直传上限（15 MB）。请直接将大视频上传到 Google Drive 网页/App 设为公开后粘贴链接，或在「我的空间 → 存储主权」一键迁移至 Cloudflare R2（支持分片上传 GB 级大视频）。`
    );
  }
  const urlRes = resolveAppsScriptUrl(cfg);
  if (!urlRes.ok) return urlRes;
  const postRes = await postAppsScript(urlRes.value, {
    action: 'putBlob',
    token: cfg.authorizationToken ?? '',
    key: objectKey,
    fileName: cleanName,
    mimeType: mimeType || 'application/octet-stream',
    base64: uint8ToBase64(bytes),
  });
  if (!postRes.ok) return postRes;
  const resolved =
    postRes.value.url ||
    (postRes.value.id
      ? mimeType.startsWith('image/')
        ? `https://lh3.googleusercontent.com/d/${encodeURIComponent(postRes.value.id)}`
        : `${urlRes.value}?id=${encodeURIComponent(postRes.value.id)}`
      : '');
  return validateExternalGatewayUrl(resolved);
}

export async function deleteUriFromGoogleDrive(
  cfg: ByosHttpConfig,
  targetUri: string
): Promise<Result<RemoteDeleteOutcome, AppError>> {
  // Never attempt to trash manually pasted external Google Drive share links (only DotVerse-managed uploads)
  if (targetUri.includes('drive.google.com/file/d/')) {
    return ok({ deleted: false, note: '外部 Google Drive 分享链接，跳过远端清理' });
  }
  const fileId = extractGoogleDriveFileId(targetUri);
  if (!fileId) {
    return ok({ deleted: false, note: '非 Google Drive 文件链接，跳过远端清理' });
  }
  const urlRes = resolveAppsScriptUrl(cfg);
  if (!urlRes.ok) return ok({ deleted: false, note: urlRes.error.message });
  if (targetUri.startsWith('https://script.google.com/') && !targetUri.startsWith(urlRes.value)) {
    return ok({ deleted: false, note: '该对象属于旧 Google Drive 脚本地址，跳过远端清理' });
  }
  const postRes = await postAppsScript(urlRes.value, {
    action: 'delete',
    token: cfg.authorizationToken ?? '',
    id: fileId,
  });
  if (!postRes.ok) {
    return ok({ deleted: false, note: postRes.error.message });
  }
  return ok({ deleted: true });
}
