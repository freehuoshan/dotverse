import { appErr, ok, validateDynamicExternalUrl, type AppError, type Result } from '@research/shared-types';
import {
  checkPsNodeLoginPayload,
  type PsNodeAuthLoginPayload,
  type PsNodeClaimReceipt,
  type PsNodeInfo,
  type PsNodePublication,
  type PsNodePublicationFile,
  type PsNodeSessionInfo,
  type PsNodeSpaceRecord,
  type PsNodeStoredFile,
  type PsNodeUploadState,
} from './ps-node-protocol.js';

export type {
  PsNodeClaimReceipt,
  PsNodeInfo,
  PsNodePublication,
  PsNodePublicationFile,
  PsNodeSessionInfo,
  PsNodeStoredFile,
  PsNodeUploadState,
};

export interface PsNodeClientOptions {
  readonly origin: string;
  /** Strictly false in production; only true in local loopback tests (`V-08` / `VAT-16`). */
  readonly allowInsecureHttp?: boolean;
  readonly readTimeoutMs?: number;
  readonly fetchImpl?: typeof globalThis.fetch;
}

const DEFAULT_READ_TIMEOUT_MS = 4500;

function extractNodeErrorDetail(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { detail?: string; title?: string; code?: string };
    return parsed.detail || parsed.title || parsed.code || raw.slice(0, 180);
  } catch {
    return raw.slice(0, 180);
  }
}

export class PsNodeClient {
  readonly origin: string;
  private readonly allowInsecureHttp: boolean;
  private readonly readTimeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch | undefined;

  constructor(options: PsNodeClientOptions) {
    this.origin = options.origin.trim().replace(/\/+$/, '');
    this.allowInsecureHttp = Boolean(options.allowInsecureHttp);
    this.readTimeoutMs = options.readTimeoutMs ?? DEFAULT_READ_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
  }

  private validateOrigin(): Result<string, AppError> {
    const check = validateDynamicExternalUrl(this.origin, { allowInsecureHttp: this.allowInsecureHttp });
    return check.ok ? ok(check.value.origin) : check;
  }

  private async request(
    path: string,
    init: {
      readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      readonly token?: string;
      readonly headers?: Readonly<Record<string, string>>;
      readonly body?: string | Uint8Array;
      readonly timeoutMs?: number;
      readonly signal?: AbortSignal;
      readonly isRead?: boolean;
    }
  ): Promise<Result<{ readonly status: number; readonly etag: string | null; readonly text: string }, AppError>> {
    const valid = this.validateOrigin();
    if (!valid.ok) return valid;
    if (!this.fetchImpl) {
      return appErr('STORAGE_FETCH_FAILED', '当前运行环境不支持外部 HTTP 请求', undefined, 'err.httpUnsupported');
    }
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (init.token) headers['Authorization'] = `Bearer ${init.token}`;
    const timeoutSignal =
      !init.signal && init.timeoutMs && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(init.timeoutMs)
        : init.signal;
    try {
      const resp = await this.fetchImpl(`${valid.value}${path}`, {
        method: init.method,
        headers,
        ...(init.body !== undefined ? { body: init.body as BodyInit } : {}),
        ...(timeoutSignal ? { signal: timeoutSignal } : {}),
      });
      const text = await resp.text();
      if (!resp.ok) {
        const detail = extractNodeErrorDetail(text);
        if (resp.status === 401 || resp.status === 403) {
          return appErr('STORAGE_UPLOAD_FAILED', `ps-node 认证失效 (HTTP ${resp.status}): ${detail}`, undefined, 'err.psNodeAuthFailed', { status: resp.status });
        }
        return appErr(init.isRead ? 'STORAGE_FETCH_FAILED' : 'STORAGE_UPLOAD_FAILED', `ps-node 返回 HTTP ${resp.status}: ${detail}`);
      }
      return ok({ status: resp.status, etag: resp.headers.get('etag'), text });
    } catch (cause) {
      const host = valid.value.replace(/^https?:\/\//, '');
      return appErr(
        init.isRead ? 'STORAGE_FETCH_FAILED' : 'STORAGE_UPLOAD_FAILED',
        `自托管节点 (${host}) 当前离线或响应超时，请稍后再试`,
        cause,
        'err.psNodeOffline',
        { host }
      );
    }
  }

  private parseJson<T>(text: string, label: string): Result<T, AppError> {
    try {
      return ok(JSON.parse(text) as T);
    } catch (cause) {
      return appErr('INVALID_SCHEMA', `ps-node ${label} 返回非法 JSON`, cause);
    }
  }

  async getNodeInfo(): Promise<Result<PsNodeInfo, AppError>> {
    const res = await this.request('/v1/node', { method: 'GET', timeoutMs: this.readTimeoutMs, isRead: true });
    if (!res.ok) return res;
    const parsed = this.parseJson<PsNodeInfo>(res.value.text, '/v1/node');
    if (!parsed.ok) return parsed;
    if (!Array.isArray(parsed.value.protocol_versions) || !parsed.value.protocol_versions.includes(1)) {
      return appErr('INVALID_SCHEMA', '该 ps-node 节点不支持 protocol_versions v1', undefined, 'err.psNodeUnsupportedVersion');
    }
    const cleanReported = parsed.value.public_origin?.trim().replace(/\/+$/, '');
    if (cleanReported !== this.origin) {
      return appErr('UNAUTHORIZED_GATEWAY', `ps-node 声明的 public_origin (${cleanReported}) 与当前连接地址 (${this.origin}) 不一致`);
    }
    return ok(parsed.value);
  }

  async claimNode(pairingCode: string, records: readonly PsNodeSpaceRecord[]): Promise<Result<PsNodeClaimReceipt, AppError>> {
    const res = await this.request('/v1/setup/claim', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairing_code: pairingCode.trim(), records }), timeoutMs: 15_000,
    });
    return res.ok ? this.parseJson<PsNodeClaimReceipt>(res.value.text, '/v1/setup/claim') : res;
  }

  async requestLoginChallenge(params: {
    readonly spaceId: string; readonly controller: string; readonly productId: string;
  }): Promise<Result<{ readonly challengeId: string; readonly payload: PsNodeAuthLoginPayload }, AppError>> {
    const res = await this.request('/v1/auth/challenges', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ space_id: params.spaceId, controller: params.controller, product_id: params.productId, intent: 'admin.login' }),
      timeoutMs: 10_000,
    });
    if (!res.ok) return res;
    const parsed = this.parseJson<{ challenge_id?: string; payload?: unknown }>(res.value.text, '/v1/auth/challenges');
    if (!parsed.ok) return parsed;
    if (!parsed.value.challenge_id) return appErr('INVALID_SCHEMA', 'ps-node 未返回 challenge_id');
    const checked = checkPsNodeLoginPayload(parsed.value.payload, {
      audience: this.origin, spaceId: params.spaceId, controller: params.controller, productId: params.productId,
    });
    return checked.ok ? ok({ challengeId: parsed.value.challenge_id, payload: checked.value }) : checked;
  }

  async redeemLoginSession(challengeId: string, signatureHex: string): Promise<Result<{ readonly token: string; readonly session: PsNodeSessionInfo }, AppError>> {
    const res = await this.request('/v1/auth/sessions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challenge_id: challengeId, signature: signatureHex.replace(/^0x/i, '').toLowerCase() }),
      timeoutMs: 10_000,
    });
    return res.ok ? this.parseJson<{ token: string; session: PsNodeSessionInfo }>(res.value.text, '/v1/auth/sessions') : res;
  }

  async getSession(token: string): Promise<Result<PsNodeSessionInfo, AppError>> {
    const res = await this.request('/v1/auth/session', { method: 'GET', token, timeoutMs: this.readTimeoutMs, isRead: true });
    return res.ok ? this.parseJson<PsNodeSessionInfo>(res.value.text, '/v1/auth/session') : res;
  }

  async logoutSession(token: string): Promise<Result<void, AppError>> {
    const res = await this.request('/v1/auth/session', { method: 'DELETE', token, timeoutMs: this.readTimeoutMs });
    return res.ok ? ok(undefined) : res;
  }

  async getSpaceRecords(spaceId: string): Promise<Result<{ readonly space_id: string; readonly records: readonly PsNodeSpaceRecord[] }, AppError>> {
    const res = await this.request(`/v1/spaces/${encodeURIComponent(spaceId)}/records`, { method: 'GET', timeoutMs: this.readTimeoutMs, isRead: true });
    return res.ok ? this.parseJson<{ space_id: string; records: readonly PsNodeSpaceRecord[] }>(res.value.text, '/records') : res;
  }

  async uploadSmallBlob(token: string, bytes: Uint8Array, idempotencyKey: string, signal?: AbortSignal): Promise<Result<PsNodeStoredFile, AppError>> {
    const res = await this.request('/v1/admin/blobs', {
      method: 'POST', token,
      headers: { 'Content-Type': 'application/octet-stream', 'Idempotency-Key': idempotencyKey },
      body: bytes, ...(signal ? { signal } : { timeoutMs: 30_000 }),
    });
    return res.ok ? this.parseJson<PsNodeStoredFile>(res.value.text, '/v1/admin/blobs') : res;
  }

  async createResumableUpload(token: string, size: number, expectedHash: string, idempotencyKey: string): Promise<Result<PsNodeUploadState, AppError>> {
    const res = await this.request('/v1/admin/uploads', {
      method: 'POST', token, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ size, expected_hash: expectedHash }), timeoutMs: 15_000,
    });
    return res.ok ? this.parseJson<PsNodeUploadState>(res.value.text, '/v1/admin/uploads') : res;
  }

  async appendResumableChunk(token: string, uploadId: string, offset: number, chunk: Uint8Array, signal?: AbortSignal): Promise<Result<PsNodeUploadState, AppError>> {
    const res = await this.request(`/v1/admin/uploads/${encodeURIComponent(uploadId)}`, {
      method: 'PATCH', token, headers: { 'Content-Type': 'application/octet-stream', 'Upload-Offset': String(offset) },
      body: chunk, ...(signal ? { signal } : { timeoutMs: 60_000 }),
    });
    return res.ok ? this.parseJson<PsNodeUploadState>(res.value.text, 'PATCH upload') : res;
  }

  async completeResumableUpload(token: string, uploadId: string, hash: string): Promise<Result<PsNodeStoredFile, AppError>> {
    const res = await this.request(`/v1/admin/uploads/${encodeURIComponent(uploadId)}/complete`, {
      method: 'POST', token, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash }), timeoutMs: 30_000,
    });
    return res.ok ? this.parseJson<PsNodeStoredFile>(res.value.text, 'complete upload') : res;
  }

  async abortResumableUpload(token: string, uploadId: string): Promise<Result<void, AppError>> {
    const res = await this.request(`/v1/admin/uploads/${encodeURIComponent(uploadId)}`, { method: 'DELETE', token, timeoutMs: 10_000 });
    return res.ok ? ok(undefined) : res;
  }

  async createPublication(
    token: string,
    draft: { readonly kind: 'article' | 'image' | 'video' | 'file'; readonly title: string; readonly files: readonly PsNodePublicationFile[] },
    idempotencyKey: string
  ): Promise<Result<{ readonly publication: PsNodePublication; readonly etag: string }, AppError>> {
    const res = await this.request('/v1/admin/publications', {
      method: 'POST', token, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ visibility: 'public', draft }), timeoutMs: 15_000,
    });
    if (!res.ok) return res;
    const parsed = this.parseJson<PsNodePublication>(res.value.text, 'create publication');
    return parsed.ok ? ok({ publication: parsed.value, etag: res.value.etag ?? '"v1"' }) : parsed;
  }

  async getPublication(token: string, pubId: string): Promise<Result<{ readonly publication: PsNodePublication; readonly etag: string }, AppError>> {
    const res = await this.request(`/v1/admin/publications/${encodeURIComponent(pubId)}`, { method: 'GET', token, timeoutMs: this.readTimeoutMs, isRead: true });
    if (!res.ok) return res;
    const parsed = this.parseJson<PsNodePublication>(res.value.text, 'get publication');
    return parsed.ok ? ok({ publication: parsed.value, etag: res.value.etag ?? '"v1"' }) : parsed;
  }

  async patchPublication(
    token: string, pubId: string, etag: string,
    draft: { readonly kind: 'article' | 'image' | 'video' | 'file'; readonly title: string; readonly files: readonly PsNodePublicationFile[] }
  ): Promise<Result<{ readonly publication: PsNodePublication; readonly etag: string }, AppError>> {
    const res = await this.request(`/v1/admin/publications/${encodeURIComponent(pubId)}`, {
      method: 'PATCH', token, headers: { 'Content-Type': 'application/json', 'If-Match': etag },
      body: JSON.stringify({ draft }), timeoutMs: 15_000,
    });
    if (!res.ok) return res;
    const parsed = this.parseJson<PsNodePublication>(res.value.text, 'patch publication');
    return parsed.ok ? ok({ publication: parsed.value, etag: res.value.etag ?? etag }) : parsed;
  }

  async publishPublication(token: string, pubId: string, etag: string, idempotencyKey: string): Promise<Result<{ readonly publication: PsNodePublication; readonly etag: string }, AppError>> {
    const res = await this.request(`/v1/admin/publications/${encodeURIComponent(pubId)}/publish`, {
      method: 'POST', token, headers: { 'If-Match': etag, 'Idempotency-Key': idempotencyKey }, timeoutMs: 15_000,
    });
    if (!res.ok) return res;
    const parsed = this.parseJson<PsNodePublication>(res.value.text, 'publish publication');
    return parsed.ok ? ok({ publication: parsed.value, etag: res.value.etag ?? etag }) : parsed;
  }

  async withdrawPublication(token: string, pubId: string, etag: string, idempotencyKey: string): Promise<Result<void, AppError>> {
    const res = await this.request(`/v1/admin/publications/${encodeURIComponent(pubId)}/withdraw`, {
      method: 'POST', token, headers: { 'If-Match': etag, 'Idempotency-Key': idempotencyKey }, timeoutMs: 15_000,
    });
    return res.ok ? ok(undefined) : res;
  }

  async getPublicText(fullUrl: string, fresh?: boolean): Promise<Result<string, AppError>> {
    const check = validateDynamicExternalUrl(fullUrl, { allowInsecureHttp: this.allowInsecureHttp });
    if (!check.ok) return check;
    if (!this.fetchImpl) return appErr('STORAGE_FETCH_FAILED', '当前运行环境不支持外部 HTTP 读取', undefined, 'err.httpUnsupported');
    const timeoutSignal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(this.readTimeoutMs) : undefined;
    try {
      const resp = await this.fetchImpl(fullUrl, {
        method: 'GET', headers: { Accept: 'application/json' },
        ...(fresh ? { cache: 'no-store' as RequestCache } : {}),
        ...(timeoutSignal ? { signal: timeoutSignal } : {}),
      });
      if (!resp.ok) return appErr('STORAGE_FETCH_FAILED', `自托管节点读取失败 (HTTP ${resp.status}): ${fullUrl}`);
      return ok(await resp.text());
    } catch (cause) {
      return appErr('STORAGE_FETCH_FAILED', `自托管节点 (${check.value.hostname}) 当前离线，请稍后再试`, cause, 'err.psNodeOffline', { host: check.value.hostname });
    }
  }
}
