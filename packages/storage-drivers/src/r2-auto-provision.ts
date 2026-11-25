import {
  appErr,
  ok,
  validateExternalGatewayUrl,
  type AppError,
  type Result,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';

export interface R2AutoProvisionInput {
  readonly apiToken: string;
  readonly provisionerEndpoint: string;
  readonly bucketName?: string;
  readonly onProgress?: (step: string) => void;
}

export interface R2AutoProvisionResult {
  readonly accountId: string;
  readonly bucketName: string;
  readonly bucketReused: boolean;
  readonly settings: UserByosStorageSettingsV1;
}

interface ProvisionerApiResponse {
  readonly ok?: boolean;
  readonly step?: string;
  readonly accountId?: string;
  readonly bucketName?: string;
  readonly bucketReused?: boolean;
  readonly publicGatewayPrefix?: string;
  readonly s3Endpoint?: string;
  readonly accessKeyId?: string;
  readonly errorCode?: string;
  readonly error?: string;
}

const STEP_TIMEOUT_MS = 9_500;
const MAX_STEP_ATTEMPTS = 2;

async function sha256HexLocal(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const arr = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < arr.length; i += 1) {
    hex += arr[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

function mapProvisionerError(status: number, body: ProvisionerApiResponse): Result<never, AppError> {
  if (body.errorCode === 'INVALID_TOKEN' || status === 401) {
    return appErr('STORAGE_UPLOAD_FAILED', 'Cloudflare API Token 无效或已过期，请通过上方快捷链接重新生成');
  }
  if (body.errorCode === 'MISSING_ACCOUNT_READ') {
    return appErr('STORAGE_UPLOAD_FAILED', 'Token 缺少 Account Settings: Read 权限，请点击上方预填链接重新生成');
  }
  if (body.errorCode === 'BUCKET_CREATE_FAILED') {
    return appErr(
      'STORAGE_UPLOAD_FAILED',
      `自动创建 R2 存储桶失败：${body.error ?? '请确认 Cloudflare 账号已激活 R2 服务并授予 Workers R2 Storage: Edit 权限'}`
    );
  }
  if (body.errorCode === 'CF_UPSTREAM_TIMEOUT' || status === 504) {
    return appErr('STORAGE_UPLOAD_FAILED', 'Cloudflare API 响应超时，请稍后重试一键自动配置');
  }
  return appErr(
    'STORAGE_UPLOAD_FAILED',
    `R2 一键自动配置失败 (HTTP ${status})：${body.error ?? '请检查配置中转 Worker 地址是否可访问'}`
  );
}

/**
 * Posts one fast idempotent step to the provisioner Worker using CORS Simple Request
 * (text/plain) to skip OPTIONS preflight and retries once on transient timeout/network hiccups.
 */
async function postProvisionerStep(
  endpoint: string,
  payload: Record<string, unknown>
): Promise<Result<ProvisionerApiResponse, AppError>> {
  let lastError: Result<ProvisionerApiResponse, AppError> | null = null;
  for (let attempt = 1; attempt <= MAX_STEP_ATTEMPTS; attempt += 1) {
    try {
      const resp = await globalThis.fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payload),
        ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? { signal: AbortSignal.timeout(STEP_TIMEOUT_MS) }
          : {}),
      });
      const body = (await resp.json().catch(() => ({}))) as ProvisionerApiResponse;
      if (resp.ok && body.ok) return ok(body);

      const retriableHttp = resp.status === 502 || resp.status === 503 || resp.status === 504 || body.errorCode === 'CF_UPSTREAM_TIMEOUT';
      lastError = mapProvisionerError(resp.status, body);
      if (!retriableHttp || attempt >= MAX_STEP_ATTEMPTS) return lastError;
    } catch (cause) {
      const isTimeout =
        typeof cause === 'object' &&
        cause !== null &&
        'name' in cause &&
        ((cause as { name?: string }).name === 'TimeoutError' || (cause as { name?: string }).name === 'AbortError');
      lastError = isTimeout
        ? appErr('STORAGE_UPLOAD_FAILED', 'Cloudflare API 响应超时，请稍后重试一键自动配置', cause)
        : appErr('STORAGE_UPLOAD_FAILED', `Failed HTTP upload to ${endpoint}`, cause);
      if (attempt >= MAX_STEP_ATTEMPTS) return lastError;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return lastError ?? appErr('STORAGE_UPLOAD_FAILED', `Failed HTTP upload to ${endpoint}`);
}

/**
 * Calls a stateless, whitelisted Cloudflare R2 provisioner Worker in 3 fast idempotent steps
 * (staying safely under Polkadot Desktop's ~10s ExternalRequest timeout):
 * 1) verify token & resolve Account ID, 2) create/reuse R2 bucket, 3) enable public *.r2.dev URL & CORS.
 * Backward-compatible with older single-call self-hosted Workers.
 * The S3 Secret Access Key (= SHA-256(apiToken)) is derived locally in the browser and never sent over HTTP.
 */
export async function provisionCloudflareR2OneClick(
  input: R2AutoProvisionInput
): Promise<Result<R2AutoProvisionResult, AppError>> {
  const cleanToken = input.apiToken.trim();
  if (cleanToken.length < 16) {
    return appErr('INVALID_SCHEMA', '请粘贴完整的 Cloudflare API Token（至少 16 位字符）');
  }
  if (!/^[\x21-\x7E]{16,256}$/.test(cleanToken)) {
    return appErr('STORAGE_UPLOAD_FAILED', 'Cloudflare API Token 无效或已过期，请通过上方快捷链接重新生成');
  }
  const cleanEndpoint = input.provisionerEndpoint.trim();
  const epCheck = validateExternalGatewayUrl(cleanEndpoint);
  if (!epCheck.ok) return epCheck;
  if (typeof globalThis.fetch !== 'function') {
    return appErr('STORAGE_UPLOAD_FAILED', '当前运行环境不支持外部 HTTP 上传');
  }

  const bucketHint = input.bucketName?.trim() || undefined;

  input.onProgress?.('1/4 正在验证 Cloudflare Token 与账号...');
  const step1 = await postProvisionerStep(cleanEndpoint, {
    step: 'discover',
    apiToken: cleanToken,
    ...(bucketHint ? { bucketName: bucketHint } : {}),
  });
  if (!step1.ok) return step1;

  let accountId = step1.value.accountId ?? '';
  let accessKeyId = step1.value.accessKeyId ?? '';
  let bucketName = step1.value.bucketName ?? '';
  let bucketReused = Boolean(step1.value.bucketReused);
  let publicGatewayPrefix = step1.value.publicGatewayPrefix ?? '';
  let s3Endpoint = step1.value.s3Endpoint ?? '';

  // Legacy single-call self-hosted Workers return all fields in step 1; skip steps 2 & 3 if already complete
  if (!publicGatewayPrefix || !s3Endpoint || !bucketName) {
    if (!accountId || !accessKeyId) {
      return appErr('INVALID_SCHEMA', '配置中转返回字段不完整，请升级 R2 Provisioner Worker');
    }

    input.onProgress?.('2/4 正在自动创建或复用 R2 存储桶...');
    const step2 = await postProvisionerStep(cleanEndpoint, {
      step: 'bucket',
      apiToken: cleanToken,
      accountId,
      ...(bucketHint ? { bucketName: bucketHint } : {}),
    });
    if (!step2.ok) return step2;
    bucketName = step2.value.bucketName ?? '';
    bucketReused = Boolean(step2.value.bucketReused);
    if (!bucketName) {
      return appErr('INVALID_SCHEMA', '配置中转返回字段不完整，请升级 R2 Provisioner Worker');
    }

    input.onProgress?.('3/4 正在开启 *.r2.dev 公开域名并写入 CORS...');
    const step3 = await postProvisionerStep(cleanEndpoint, {
      step: 'configure',
      apiToken: cleanToken,
      accountId,
      bucketName,
    });
    if (!step3.ok) return step3;
    publicGatewayPrefix = step3.value.publicGatewayPrefix ?? '';
    s3Endpoint = step3.value.s3Endpoint ?? '';
  }

  if (!publicGatewayPrefix || !s3Endpoint || !accessKeyId || !accountId || !bucketName) {
    return appErr('INVALID_SCHEMA', '配置中转返回字段不完整，请升级 R2 Provisioner Worker');
  }
  const pubCheck = validateExternalGatewayUrl(publicGatewayPrefix);
  if (!pubCheck.ok) return pubCheck;
  const s3Check = validateExternalGatewayUrl(s3Endpoint);
  if (!s3Check.ok) return s3Check;

  input.onProgress?.('4/4 正在本机派生 R2 S3 密钥（绝不上链、绝不回传）...');
  const r2SecretAccessKey = await sha256HexLocal(cleanToken);

  const settings: UserByosStorageSettingsV1 = {
    driverType: 'r2',
    mode: 'byos',
    publicGatewayPrefix: publicGatewayPrefix.endsWith('/') ? publicGatewayPrefix : `${publicGatewayPrefix}/`,
    uploadEndpoint: s3Endpoint.replace(/\/+$/, ''),
    r2AuthMode: 's3',
    r2AccessKeyId: accessKeyId,
    r2SecretAccessKey,
    updatedAt: Date.now(),
  };

  return ok({
    accountId,
    bucketName,
    bucketReused,
    settings,
  });
}
