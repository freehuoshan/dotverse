import {
  appErr, getStorageDriverCapabilities, ok, validateDynamicExternalUrl,
  type AppError, type Result, type StorageDriverCapabilities,
} from '@research/shared-types';
import { bytesToHex, sha256, utf8ToBytes, type PsNodeSignatureReceipt } from '@research/sdk-adapter';
import { computeContentSha256, readPersistentGatewayCache, removePersistentGatewayCache, writePersistentGatewayCache } from './gateway-seed.js';
import { PsNodeClient, type PsNodeInfo } from './ps-node-client.js';
import {
  buildPsNodeGenesisRecord, buildPsNodeSigningMessage, evaluatePsNodeDelegation,
  parsePsNodePublicFileUrl, type PsNodeDelegationCheck,
} from './ps-node-protocol.js';
import {
  clearAllPsNodeMemorySessions, clearPsNodeMemorySession, getPsNodeMemorySession,
  publishPsNodeFileAndResolveUrl, setPsNodeMemorySession, uploadBlobToPsNode,
  type PsNodeMemorySession,
} from './ps-node-session.js';
import { getBlobSourceSize, streamSha256Blob, type BlobSource } from './resumable-upload.js';
import type { BlobUploadProgressCallback } from './r2-multipart-upload.js';
import type {
  ExternalContentStorageDriver, PutBlobOptions, PutJsonOptions, RemoteDeleteOutcome, StoredObjectReceipt,
} from './whitelisted-drivers.js';

export {
  clearAllPsNodeMemorySessions,
  clearPsNodeMemorySession,
  getPsNodeMemorySession,
  setPsNodeMemorySession,
  type PsNodeMemorySession,
};

export interface PsNodeSignerBridge {
  readonly getControllerIdentity: () => Result<{ readonly alg: 'sr25519-substrate-bytes' | 'ed25519'; readonly key: string }, AppError>;
  readonly signMessage: (message: string) => Promise<Result<PsNodeSignatureReceipt, AppError>>;
}

export interface PsNodeDriverConfig {
  readonly origin: string;
  readonly spaceId?: string;
  readonly accountAddress?: string;
  readonly ensureRemoteOrigin?: (url: string) => Promise<Result<void, AppError>>;
  /** Dev/test only; production builds MUST keep false (ADR-006). */
  readonly allowInsecureHttp?: boolean;
  readonly readTimeoutMs?: number;
  readonly fetchImpl?: typeof globalThis.fetch;
}

export class PsNodeStorageDriver implements ExternalContentStorageDriver {
  readonly driverType = 'ps-node' as const;
  readonly gatewayPrefix: string;
  readonly isByosLive = true;
  capabilities: StorageDriverCapabilities;
  private readonly origin: string;
  private readonly accountAddress: string | undefined;
  private readonly allowInsecureHttp: boolean;
  private readonly ensureRemoteOrigin: ((url: string) => Promise<Result<void, AppError>>) | undefined;
  private readonly client: PsNodeClient;
  private spaceId: string | undefined;
  private cachedNodeInfo: PsNodeInfo | null = null;
  private delegationCheck: PsNodeDelegationCheck | null = null;
  /** Non-blocking warning populated when a reader accesses a node whose delegation expired (`VF-26`). */
  lastDelegationWarning: string | null = null;

  constructor(config: PsNodeDriverConfig) {
    this.origin = config.origin.trim().replace(/\/+$/, '');
    this.gatewayPrefix = `${this.origin}/`;
    this.accountAddress = config.accountAddress;
    this.allowInsecureHttp = Boolean(config.allowInsecureHttp);
    this.ensureRemoteOrigin = config.ensureRemoteOrigin;
    this.spaceId = config.spaceId?.trim() || getPsNodeMemorySession(config.accountAddress, this.origin)?.spaceId;
    this.capabilities = getStorageDriverCapabilities('ps-node', true, this.gatewayPrefix);
    this.client = new PsNodeClient({
      origin: this.origin,
      allowInsecureHttp: this.allowInsecureHttp,
      ...(config.readTimeoutMs ? { readTimeoutMs: config.readTimeoutMs } : {}),
      ...(config.fetchImpl ? { fetchImpl: config.fetchImpl } : {}),
    });
  }

  getActiveSession(): PsNodeMemorySession | null { return getPsNodeMemorySession(this.accountAddress, this.origin); }
  getDelegationStatus(): PsNodeDelegationCheck | null { return this.delegationCheck; }
  getSpaceId(): string | undefined { return this.spaceId ?? this.cachedNodeInfo?.space_id ?? this.getActiveSession()?.spaceId; }

  private async ensureOriginReady(url: string): Promise<Result<void, AppError>> {
    const check = validateDynamicExternalUrl(url, { allowInsecureHttp: this.allowInsecureHttp });
    if (!check.ok) return check;
    if (!check.value.isStaticWhitelisted && !this.allowInsecureHttp) {
      if (!this.ensureRemoteOrigin) return appErr('UNAUTHORIZED_GATEWAY', `ps-node 域名尚未获得 Host Remote 权限: ${url}`);
      return this.ensureRemoteOrigin(url);
    }
    return ok(undefined);
  }

  async probeNode(): Promise<Result<{ readonly info: PsNodeInfo; readonly delegation: PsNodeDelegationCheck | null }, AppError>> {
    const perm = await this.ensureOriginReady(this.origin);
    if (!perm.ok) return perm;
    const infoRes = await this.client.getNodeInfo();
    if (!infoRes.ok) return infoRes;
    this.cachedNodeInfo = infoRes.value;
    if (infoRes.value.space_id) this.spaceId = infoRes.value.space_id;
    this.capabilities = {
      ...this.capabilities,
      maxSingleBlobBytes: infoRes.value.limits.max_file_size,
      supportsPaidSubscriptions: Boolean(infoRes.value.capabilities?.subscriptions),
    };
    let delegation: PsNodeDelegationCheck | null = null;
    if (infoRes.value.claimed && this.spaceId) {
      const recRes = await this.client.getSpaceRecords(this.spaceId);
      if (recRes.ok) {
        delegation = evaluatePsNodeDelegation(recRes.value.records, infoRes.value.node_key);
        this.delegationCheck = delegation;
        this.lastDelegationWarning =
          delegation.status === 'expired'
            ? '该自托管节点委托已过期（内容仍可只读浏览，但作者需续期委托后方可继续发布）'
            : null;
      }
    }
    return ok({ info: infoRes.value, delegation });
  }

  async claimAndLogin(params: {
    readonly pairingCode: string; readonly signer: PsNodeSignerBridge; readonly productId: string; readonly validityDays?: number;
  }): Promise<Result<PsNodeMemorySession, AppError>> {
    const probe = await this.probeNode();
    if (!probe.ok) return probe;
    const identity = params.signer.getControllerIdentity();
    if (!identity.ok) return identity;
    const unsigned = buildPsNodeGenesisRecord({
      controllerKey: identity.value.key, controllerAlg: identity.value.alg,
      productId: params.productId, nodeKey: probe.value.info.node_key,
      origin: this.origin, ...(params.validityDays ? { validityDays: params.validityDays } : {}),
    });
    const msg = buildPsNodeSigningMessage(unsigned as unknown as Record<string, unknown> & { readonly type: string });
    if (!msg.ok) return msg;
    const sig = await params.signer.signMessage(msg.value);
    if (!sig.ok) return sig;
    const claim = await this.client.claimNode(params.pairingCode, [
      { ...unsigned, sig: { alg: sig.value.alg, key: sig.value.key, value: sig.value.signatureHex } },
    ]);
    if (!claim.ok) return claim;
    this.spaceId = claim.value.space_id;
    return this.loginWithChallenge({ spaceId: claim.value.space_id, signer: params.signer, productId: params.productId });
  }

  async loginWithChallenge(params: {
    readonly spaceId?: string; readonly signer: PsNodeSignerBridge; readonly productId: string;
  }): Promise<Result<PsNodeMemorySession, AppError>> {
    const perm = await this.ensureOriginReady(this.origin);
    if (!perm.ok) return perm;
    let sid = params.spaceId ?? this.getSpaceId();
    if (!sid) {
      const probe = await this.probeNode();
      if (!probe.ok) return probe;
      sid = this.getSpaceId();
    }
    if (!sid) return appErr('INVALID_SCHEMA', '该 ps-node 尚未认领（缺少 space_id），请先使用配对码认领');
    const identity = params.signer.getControllerIdentity();
    if (!identity.ok) return identity;
    const chal = await this.client.requestLoginChallenge({ spaceId: sid, controller: identity.value.key, productId: params.productId });
    if (!chal.ok) return chal;
    const msg = buildPsNodeSigningMessage(chal.value.payload as unknown as Record<string, unknown> & { readonly type: string });
    if (!msg.ok) return msg;
    const sig = await params.signer.signMessage(msg.value);
    if (!sig.ok) return sig;
    const redeemed = await this.client.redeemLoginSession(chal.value.challengeId, sig.value.signatureHex);
    if (!redeemed.ok) return redeemed;
    const mem: PsNodeMemorySession = { token: redeemed.value.token, spaceId: sid, session: redeemed.value.session, origin: this.origin };
    this.spaceId = sid;
    setPsNodeMemorySession(this.accountAddress, this.origin, mem);
    return ok(mem);
  }

  async logout(): Promise<Result<void, AppError>> {
    const active = this.getActiveSession();
    clearPsNodeMemorySession(this.accountAddress, this.origin);
    if (!active) return ok(undefined);
    return this.client.logoutSession(active.token);
  }

  private async ensureWritableSession(): Promise<Result<{ readonly token: string; readonly spaceId: string }, AppError>> {
    const perm = await this.ensureOriginReady(this.origin);
    if (!perm.ok) return perm;
    const mem = this.getActiveSession();
    if (!mem) {
      return appErr('STORAGE_UPLOAD_FAILED', '请先在「存储主权 → 高级自托管节点」完成挑战登录后再发布内容', undefined, 'err.psNodeLoginRequired');
    }
    if (!this.cachedNodeInfo || !this.delegationCheck) {
      const probe = await this.probeNode();
      if (!probe.ok) return probe;
    }
    if (this.delegationCheck?.status === 'expired') {
      return appErr('STORAGE_UPLOAD_FAILED', '该 ps-node 节点委托已过期，已阻止写入；请先续期节点委托后再发布', undefined, 'err.psNodeDelegationExpired');
    }
    return ok({ token: mem.token, spaceId: mem.spaceId });
  }

  async putJson<T>(pathHint: string, payload: T, options?: PutJsonOptions): Promise<Result<StoredObjectReceipt, AppError>> {
    const sess = await this.ensureWritableSession();
    if (!sess.ok) return sess;
    const serialized = JSON.stringify(payload);
    if (!serialized) return appErr('STORAGE_UPLOAD_FAILED', 'Cannot upload empty JSON payload');
    const bytes = utf8ToBytes(serialized);
    const digestHex = bytesToHex(sha256(bytes));
    const uploaded = await uploadBlobToPsNode({
      client: this.client, token: sess.value.token, source: bytes, digestHex, totalBytes: bytes.byteLength,
      smallUploadMax: this.cachedNodeInfo?.limits.small_upload_max ?? 4 * 1024 * 1024,
      chunkSizeMax: this.cachedNodeInfo?.limits.chunk_size_max ?? 1024 * 1024,
    });
    if (!uploaded.ok) return uploaded;
    const cleanName = pathHint.split('/').pop()?.replace(/[^a-zA-Z0-9._-]/g, '-') || 'document.json';
    const urlRes = await publishPsNodeFileAndResolveUrl({
      client: this.client, origin: this.origin, token: sess.value.token, spaceId: sess.value.spaceId,
      kind: 'file', title: cleanName, fileName: cleanName, blobHash: uploaded.value.hash,
      ...(options?.existingUri ? { existingUri: options.existingUri } : {}),
    });
    if (!urlRes.ok) return urlRes;
    writePersistentGatewayCache(urlRes.value, serialized);
    return ok({ uri: urlRes.value, contentHash: computeContentSha256(serialized), byteLength: bytes.byteLength, storageBackend: 'byos-http' });
  }

  async putBlob(
    fileName: string, _mimeType: string, source: BlobSource,
    onProgress?: BlobUploadProgressCallback, options?: PutBlobOptions
  ): Promise<Result<StoredObjectReceipt, AppError>> {
    const sess = await this.ensureWritableSession();
    if (!sess.ok) return sess;
    const totalBytes = getBlobSourceSize(source);
    if (totalBytes === 0) return appErr('INVALID_SCHEMA', '不能上传 0 字节的空文件');
    const digestHex = source instanceof Uint8Array && totalBytes <= 4 * 1024 * 1024
      ? bytesToHex(sha256(source))
      : await streamSha256Blob(source, { ...(options?.signal ? { signal: options.signal } : {}) });
    const uploaded = await uploadBlobToPsNode({
      client: this.client, token: sess.value.token, source, digestHex, totalBytes,
      smallUploadMax: this.cachedNodeInfo?.limits.small_upload_max ?? 4 * 1024 * 1024,
      chunkSizeMax: this.cachedNodeInfo?.limits.chunk_size_max ?? 1024 * 1024,
      ...(onProgress ? { onProgress } : {}), ...(options?.signal ? { signal: options.signal } : {}),
    });
    if (!uploaded.ok) return uploaded;
    const sniffed = uploaded.value.media_type || '';
    const kind = sniffed.startsWith('image/') ? 'image' : sniffed.startsWith('video/') ? 'video' : 'file';
    const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, '-') || 'asset.bin';
    const urlRes = await publishPsNodeFileAndResolveUrl({
      client: this.client, origin: this.origin, token: sess.value.token, spaceId: sess.value.spaceId,
      kind, title: cleanName, fileName: cleanName, blobHash: uploaded.value.hash,
    });
    if (!urlRes.ok) return urlRes;
    return ok({ uri: urlRes.value, contentHash: `sha256:0x${digestHex}`, byteLength: totalBytes, storageBackend: 'byos-http' });
  }

  async getJson<T>(uri: string, expectedHash?: string, options?: { readonly fresh?: boolean }): Promise<Result<T, AppError>> {
    const cleanUri = uri.trim();
    const perm = await this.ensureOriginReady(cleanUri);
    if (!perm.ok) return perm;
    const cached = options?.fresh ? null : readPersistentGatewayCache(cleanUri);
    if (cached !== null && (!expectedHash || computeContentSha256(cached) === expectedHash)) {
      try { return ok(JSON.parse(cached) as T); } catch { /* re-fetch */ }
    }
    const textRes = await this.client.getPublicText(cleanUri, Boolean(expectedHash || options?.fresh));
    if (!textRes.ok) return textRes;
    try {
      const parsed = JSON.parse(textRes.value) as T;
      writePersistentGatewayCache(cleanUri, textRes.value);
      return ok(parsed);
    } catch (cause) {
      return appErr('INVALID_SCHEMA', `Invalid JSON from ps-node URI: ${cleanUri}`, cause);
    }
  }

  async deleteUri(uri: string): Promise<Result<RemoteDeleteOutcome, AppError>> {
    const cleanUri = uri.trim();
    removePersistentGatewayCache(cleanUri);
    const parsed = parsePsNodePublicFileUrl(cleanUri);
    const mem = this.getActiveSession();
    if (!parsed || parsed.origin !== this.origin || !mem) return ok({ deleted: false, note: 'ps-node 未登录或链接不属于当前节点，已跳过远端撤回' });
    const cur = await this.client.getPublication(mem.token, parsed.pubId);
    if (!cur.ok) return ok({ deleted: false, note: cur.error.message });
    const wd = await this.client.withdrawPublication(mem.token, parsed.pubId, cur.value.etag, `wd-${Date.now()}`);
    return wd.ok ? ok({ deleted: true }) : ok({ deleted: false, note: wd.error.message });
  }

  async testConnection(): Promise<Result<{ readonly latencyMs: number; readonly mode: 'byos-live' | 'trial-mirror' }, AppError>> {
    const t0 = Date.now();
    const probe = await this.probeNode();
    if (!probe.ok) return probe;
    const mem = this.getActiveSession();
    if (mem) {
      const sessRes = await this.client.getSession(mem.token);
      if (!sessRes.ok) clearPsNodeMemorySession(this.accountAddress, this.origin);
    }
    return ok({ latencyMs: Math.max(1, Date.now() - t0), mode: 'byos-live' });
  }
}

export function createPsNodeDriver(config: PsNodeDriverConfig): PsNodeStorageDriver {
  return new PsNodeStorageDriver(config);
}
