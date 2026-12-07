import {
  appErr,
  ok,
  validateDynamicExternalUrl,
  validateExternalGatewayUrl,
  type AppError,
  type Result,
} from '@research/shared-types';

export interface R2S3Credentials {
  readonly bucketS3Endpoint: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

const ENCODER = new TextEncoder();
const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';

function rfc3986Encode(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', ENCODER.encode(text));
  return toHex(digest);
}

async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  const keyBuf = new Uint8Array(key.byteLength);
  keyBuf.set(key);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBuf,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, ENCODER.encode(message));
  return new Uint8Array(sig);
}

function formatAmzDates(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function buildCanonicalUri(pathname: string): string {
  return pathname
    .split('/')
    .map((seg) => rfc3986Encode(decodeURIComponent(seg)))
    .join('/');
}

function buildCanonicalQuery(searchParams: URLSearchParams): string {
  const entries: Array<[string, string]> = [];
  searchParams.forEach((value, key) => {
    entries.push([rfc3986Encode(key), rfc3986Encode(value)]);
  });
  entries.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  return entries.map(([k, v]) => `${k}=${v}`).join('&');
}

export function buildR2S3ObjectUrl(bucketS3Endpoint: string, objectKey: string): string {
  const base = bucketS3Endpoint.trim().replace(/\/+$/, '');
  const cleanKey = objectKey.replace(/^\/+/, '');
  const encodedKey = cleanKey.split('/').map(rfc3986Encode).join('/');
  return `${base}/${encodedKey}`;
}

export async function signR2S3Request(params: {
  readonly method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'HEAD';
  readonly url: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly extraHeaders?: Record<string, string>;
  readonly now?: Date;
}): Promise<Record<string, string>> {
  const parsed = new URL(params.url);
  const { amzDate, dateStamp } = formatAmzDates(params.now ?? new Date());
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalHeaders =
    `host:${parsed.host}\n` +
    `x-amz-content-sha256:${UNSIGNED_PAYLOAD}\n` +
    `x-amz-date:${amzDate}\n`;

  const canonicalRequest = [
    params.method,
    buildCanonicalUri(parsed.pathname),
    buildCanonicalQuery(parsed.searchParams),
    canonicalHeaders,
    signedHeaders,
    UNSIGNED_PAYLOAD,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(ENCODER.encode(`AWS4${params.secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, 'auto');
  const kService = await hmacSha256(kRegion, 's3');
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  return {
    ...(params.extraHeaders ?? {}),
    'x-amz-date': amzDate,
    'x-amz-content-sha256': UNSIGNED_PAYLOAD,
    Authorization:
      `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export function mapR2S3HttpError(status: number): Result<never, AppError> {
  if (status === 401 || status === 403) {
    return appErr(
      'STORAGE_UPLOAD_FAILED',
      `R2 S3 认证被拒 (HTTP ${status})：请核对 Access Key ID、Secret Access Key 与桶名，并确认 API Token 拥有「对象读写 (Object Read & Write)」权限`
    );
  }
  if (status === 404) {
    return appErr(
      'STORAGE_UPLOAD_FAILED',
      'R2 存储桶不存在 (HTTP 404)：请检查 S3 API 地址末尾是否包含正确的存储桶名称'
    );
  }
  return appErr('STORAGE_UPLOAD_FAILED', `R2 S3 直传失败 (HTTP ${status})`);
}

export function isRetriableR2Status(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export const R2_S3_MAX_ATTEMPTS = 6;

export function r2RetryDelayMs(attempt: number): number {
  const delays = [250, 500, 800, 1100, 1500];
  return delays[Math.min(Math.max(0, attempt - 1), delays.length - 1)] ?? 1200;
}

export function r2S3NetworkError(targetUrl: string, cause: unknown): Result<never, AppError> {
  return appErr(
    'STORAGE_UPLOAD_FAILED',
    `R2 S3 直连网络或 CORS 异常 (${targetUrl})：请检查网络连接，并确认已在 R2 桶 Settings → CORS Policy 中粘贴 CORS 规则`,
    cause
  );
}

export async function putObjectToR2S3(params: {
  readonly creds: R2S3Credentials;
  readonly objectKey: string;
  readonly body: string | Uint8Array | Blob;
  readonly contentType: string;
  readonly publicUri: string;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}): Promise<Result<string, AppError>> {
  const targetUrl = buildR2S3ObjectUrl(params.creds.bucketS3Endpoint, params.objectKey);
  const validTarget = validateExternalGatewayUrl(targetUrl);
  if (!validTarget.ok) return validTarget;
  const validPub = validateDynamicExternalUrl(params.publicUri);
  if (!validPub.ok) return validPub;

  // Convert Blob/File to Uint8Array<ArrayBuffer> once so Electron fetch always sends explicit Content-Length (prevents HTTP 411).
  let payload: string | Uint8Array<ArrayBuffer>;
  if (typeof params.body === 'string') {
    payload = params.body;
  } else if (typeof Blob !== 'undefined' && params.body instanceof Blob) {
    payload = new Uint8Array(await params.body.arrayBuffer());
  } else {
    const src = params.body as Uint8Array;
    const copy = new Uint8Array(new ArrayBuffer(src.byteLength));
    copy.set(src);
    payload = copy;
  }

  let lastErr: Result<string, AppError> | null = null;
  for (let attempt = 1; attempt <= R2_S3_MAX_ATTEMPTS; attempt += 1) {
    if (params.signal?.aborted) {
      return appErr('STORAGE_UPLOAD_FAILED', '已取消上传', undefined, 'err.uploadCancelled');
    }
    try {
      const headers = await signR2S3Request({
        method: 'PUT',
        url: targetUrl,
        accessKeyId: params.creds.accessKeyId,
        secretAccessKey: params.creds.secretAccessKey,
        extraHeaders: { 'Content-Type': params.contentType || 'application/octet-stream' },
      });
      const fetchSignal =
        params.signal ??
        (params.timeoutMs && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(params.timeoutMs)
          : undefined);
      const resp = await globalThis.fetch(targetUrl, {
        method: 'PUT',
        headers,
        body: payload,
        ...(fetchSignal ? { signal: fetchSignal } : {}),
      });
      if (resp.ok) return ok(params.publicUri);
      lastErr = mapR2S3HttpError(resp.status);
      if (!isRetriableR2Status(resp.status) || attempt >= R2_S3_MAX_ATTEMPTS) return lastErr;
    } catch (cause) {
      if (params.signal?.aborted) {
        return appErr('STORAGE_UPLOAD_FAILED', '已取消上传', cause, 'err.uploadCancelled');
      }
      lastErr = r2S3NetworkError(targetUrl, cause);
      if (attempt >= R2_S3_MAX_ATTEMPTS) return lastErr;
    }
    await new Promise((r) => setTimeout(r, r2RetryDelayMs(attempt)));
  }
  return lastErr ?? r2S3NetworkError(targetUrl, new Error('R2 S3 PUT failed'));
}

export async function deleteObjectFromR2S3(params: {
  readonly creds: R2S3Credentials;
  readonly objectKey: string;
}): Promise<Result<{ readonly deleted: boolean; readonly note?: string }, AppError>> {
  const targetUrl = buildR2S3ObjectUrl(params.creds.bucketS3Endpoint, params.objectKey);
  const validTarget = validateExternalGatewayUrl(targetUrl);
  if (!validTarget.ok) return ok({ deleted: false, note: validTarget.error.message });
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const headers = await signR2S3Request({
        method: 'DELETE',
        url: targetUrl,
        accessKeyId: params.creds.accessKeyId,
        secretAccessKey: params.creds.secretAccessKey,
      });
      const resp = await globalThis.fetch(targetUrl, { method: 'DELETE', headers });
      if (resp.ok || resp.status === 404) return ok({ deleted: true });
      if (!isRetriableR2Status(resp.status) || attempt >= 3) {
        return ok({ deleted: false, note: `R2 DELETE 返回 HTTP ${resp.status}` });
      }
    } catch {
      if (attempt >= 3) return ok({ deleted: false, note: 'R2 DELETE 网络异常，本地与目录已移除' });
    }
    await new Promise((r) => setTimeout(r, r2RetryDelayMs(attempt)));
  }
  return ok({ deleted: false, note: 'R2 DELETE 网络异常，本地与目录已移除' });
}
