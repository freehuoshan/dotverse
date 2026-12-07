import {
  ONCHAIN_TRIAL_BLOB_MAX_BYTES,
  appErr,
  getStorageDriverCapabilities,
  ok,
  validateDynamicExternalUrl,
  type AppError,
  type Result,
  type StorageDriverCapabilities,
  type StorageDriverType,
} from '@research/shared-types';
import { sha256, bytesToHex } from '@research/sdk-adapter';
import {
  computeContentSha256,
  ensureGatewaySeeded,
  readPersistentGatewayCache,
  removePersistentGatewayCache,
  writePersistentGatewayCache,
} from './gateway-seed.js';
import {
  deleteUriOverByosHttp,
  uploadBlobOverByosHttp,
  uploadJsonOverByosHttp,
  type RemoteDeleteOutcome,
} from './byos-http-transport.js';
import type { BlobUploadProgressCallback } from './r2-multipart-upload.js';
import { probeByosDriverConnection } from './byos-connection-probe.js';
import {
  buildUploadCheckpointKey,
  getBlobSourceSize,
  streamSha256Blob,
  type BlobSource,
  type UploadCheckpointStore,
} from './resumable-upload.js';

export { computeContentSha256, type BlobUploadProgressCallback, type RemoteDeleteOutcome };

export interface StoredObjectReceipt {
  readonly uri: string;
  readonly contentHash: string;
  readonly byteLength: number;
  readonly storageBackend: 'byos-http' | 'trial-mirror';
}

export interface OnChainContentMirror {
  put(uri: string, jsonPayload: string): Promise<Result<void, AppError>>;
  get(uri: string): Promise<Result<string | null, AppError>>;
}

export interface GatewayCredentialsConfig {
  readonly authorizationToken?: string;
  readonly uploadEndpoint?: string;
  readonly r2AccessKeyId?: string;
  readonly r2SecretAccessKey?: string;
  readonly enableNetworkHttp?: boolean;
  /** Strictly capped (<= 8KB) zero-config fallback for text trials only; NEVER used when BYOS is active. */
  readonly onChainMirror?: OnChainContentMirror;
  /** V2.0 dynamic remote origin permission hook (ADR-006). */
  readonly ensureRemoteOrigin?: (url: string) => Promise<Result<void, AppError>>;
  /** V2.0 account-scoped resumable upload checkpoint store (ADR-007). */
  readonly checkpointStore?: UploadCheckpointStore;
  readonly accountAddress?: string;
}

export interface PutJsonOptions {
  /** Existing contentUri when editing an article/item in-place (supported by gdrive & r2). */
  readonly existingUri?: string;
}

export interface PutBlobOptions {
  readonly signal?: AbortSignal;
}

export interface ExternalContentStorageDriver {
  readonly driverType: StorageDriverType;
  readonly gatewayPrefix: string;
  readonly isByosLive: boolean;
  readonly capabilities: StorageDriverCapabilities;
  putJson<T>(pathHint: string, payload: T, options?: PutJsonOptions): Promise<Result<StoredObjectReceipt, AppError>>;
  putBlob(
    fileName: string,
    mimeType: string,
    source: BlobSource,
    onProgress?: BlobUploadProgressCallback,
    options?: PutBlobOptions
  ): Promise<Result<StoredObjectReceipt, AppError>>;
  getJson<T>(uri: string, expectedHash?: string, options?: { readonly fresh?: boolean }): Promise<Result<T, AppError>>;
  deleteUri?(uri: string): Promise<Result<RemoteDeleteOutcome, AppError>>;
  testConnection(): Promise<Result<{ readonly latencyMs: number; readonly mode: 'byos-live' | 'trial-mirror' }, AppError>>;
}

export class WhitelistedGatewayDriver implements ExternalContentStorageDriver {
  readonly driverType: StorageDriverType;
  readonly gatewayPrefix: string;
  readonly isByosLive: boolean;
  readonly capabilities: StorageDriverCapabilities;
  private readonly credentials: GatewayCredentialsConfig | undefined;

  constructor(driverType: StorageDriverType, gatewayPrefix: string, credentials?: GatewayCredentialsConfig) {
    this.driverType = driverType;
    this.gatewayPrefix =
      driverType === 'gdrive'
        ? gatewayPrefix.trim().replace(/\/+$/, '')
        : gatewayPrefix.endsWith('/') ? gatewayPrefix : `${gatewayPrefix}/`;
    this.credentials = credentials;
    this.isByosLive = Boolean(credentials?.enableNetworkHttp);
    this.capabilities = getStorageDriverCapabilities(driverType, this.isByosLive, this.gatewayPrefix);
    ensureGatewaySeeded();
  }

  private async ensureOriginAllowed(url: string): Promise<Result<void, AppError>> {
    const check = validateDynamicExternalUrl(url);
    if (!check.ok) return check;
    if (!check.value.isStaticWhitelisted) {
      if (!this.credentials?.ensureRemoteOrigin) {
        return appErr('UNAUTHORIZED_GATEWAY', `Gateway URL is outside the static whitelist: ${url}`);
      }
      return this.credentials.ensureRemoteOrigin(url);
    }
    return ok(undefined);
  }

  private buildHttpConfig() {
    return {
      driverType: this.driverType,
      gatewayPrefix: this.gatewayPrefix,
      ...(this.credentials?.uploadEndpoint ? { uploadEndpoint: this.credentials.uploadEndpoint } : {}),
      ...(this.credentials?.authorizationToken ? { authorizationToken: this.credentials.authorizationToken } : {}),
      ...(this.credentials?.r2AccessKeyId ? { r2AccessKeyId: this.credentials.r2AccessKeyId } : {}),
      ...(this.credentials?.r2SecretAccessKey ? { r2SecretAccessKey: this.credentials.r2SecretAccessKey } : {}),
    };
  }

  async putJson<T>(pathHint: string, payload: T, options?: PutJsonOptions): Promise<Result<StoredObjectReceipt, AppError>> {
    const prefixCheck = await this.ensureOriginAllowed(this.gatewayPrefix);
    if (!prefixCheck.ok) return prefixCheck;

    const serialized = JSON.stringify(payload);
    if (!serialized) return appErr('STORAGE_UPLOAD_FAILED', 'Cannot upload empty JSON payload');

    const byteLength = new TextEncoder().encode(serialized).byteLength;
    const contentHash = computeContentSha256(serialized);
    const shortId = contentHash.slice(7, 27);
    const cleanHint = pathHint.replace(/^\/+/, '').replace(/[^a-zA-Z0-9._/-]/g, '-');
    const reuseR2Key =
      this.driverType === 'r2' && Boolean(options?.existingUri) && options!.existingUri!.startsWith(this.gatewayPrefix);
    const objectKey = reuseR2Key ? options!.existingUri!.slice(this.gatewayPrefix.length) : `${shortId}-${cleanHint}`;
    const defaultUri =
      this.driverType === 'gdrive' ? `${this.gatewayPrefix}?key=${encodeURIComponent(objectKey)}` : `${this.gatewayPrefix}${objectKey}`;

    const uriCheck = validateDynamicExternalUrl(defaultUri);
    if (!uriCheck.ok) return uriCheck;

    if (this.isByosLive) {
      const httpRes = await uploadJsonOverByosHttp(this.buildHttpConfig(), objectKey, serialized, payload, defaultUri, options?.existingUri);
      if (!httpRes.ok) return httpRes;
      writePersistentGatewayCache(httpRes.value, serialized);
      return ok({ uri: httpRes.value, contentHash, byteLength, storageBackend: 'byos-http' });
    }

    if (this.credentials?.onChainMirror) {
      if (byteLength > ONCHAIN_TRIAL_BLOB_MAX_BYTES) {
        return appErr(
          'PAYLOAD_TOO_LARGE',
          `免费体验模式单条上限 ${ONCHAIN_TRIAL_BLOB_MAX_BYTES} 字节（当前 ${byteLength} 字节）。大内容严禁写链，请在「我的空间 → 存储主权」配置你自己的 Cloudflare R2 或 Pinata IPFS。`
        );
      }
      const mirrorRes = await this.credentials.onChainMirror.put(defaultUri, serialized);
      if (!mirrorRes.ok) return mirrorRes;
    }

    writePersistentGatewayCache(defaultUri, serialized);
    return ok({ uri: defaultUri, contentHash, byteLength, storageBackend: 'trial-mirror' });
  }

  async putBlob(
    fileName: string,
    mimeType: string,
    source: BlobSource,
    onProgress?: BlobUploadProgressCallback,
    options?: PutBlobOptions
  ): Promise<Result<StoredObjectReceipt, AppError>> {
    const prefixCheck = await this.ensureOriginAllowed(this.gatewayPrefix);
    if (!prefixCheck.ok) return prefixCheck;
    if (!this.isByosLive) {
      return appErr('STORAGE_UPLOAD_FAILED', '图片、视频与附件严禁写入区块链！请先在「我的空间 → 存储主权」配置你自己的外部存储。');
    }
    const totalBytes = getBlobSourceSize(source);
    if (totalBytes === 0) return appErr('INVALID_SCHEMA', '不能上传 0 字节的空文件');

    const digestHex =
      source instanceof Uint8Array && totalBytes <= 4 * 1024 * 1024
        ? bytesToHex(sha256(source))
        : await streamSha256Blob(source, {
            ...(options?.signal ? { signal: options.signal } : {}),
            onProgress: (done, total) => {
              const pct = total > 0 ? Math.min(4, Math.max(1, Math.round((done / total) * 4))) : 1;
              onProgress?.(pct, `正在校验文件指纹 (${Math.round((done / Math.max(1, total)) * 100)}%)...`);
            },
          });
    const contentHash = `sha256:0x${digestHex}`;
    const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, '-');
    const objectKey = `media/${digestHex.slice(0, 20)}-${cleanName}`;
    const checkpointKey = this.credentials?.checkpointStore
      ? buildUploadCheckpointKey(this.credentials.accountAddress ?? '', this.gatewayPrefix, digestHex, totalBytes)
      : undefined;
    const httpRes = await uploadBlobOverByosHttp(
      this.buildHttpConfig(), objectKey, cleanName, mimeType, source, onProgress,
      {
        fileHashHex: digestHex,
        ...(this.credentials?.checkpointStore ? { checkpointStore: this.credentials.checkpointStore } : {}),
        ...(checkpointKey ? { checkpointKey } : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
      }
    );
    if (!httpRes.ok) return httpRes;
    return ok({ uri: httpRes.value, contentHash, byteLength: totalBytes, storageBackend: 'byos-http' });
  }

  async getJson<T>(uri: string, expectedHash?: string, options?: { readonly fresh?: boolean }): Promise<Result<T, AppError>> {
    const cleanUri = uri.trim();
    const uriCheck = await this.ensureOriginAllowed(cleanUri);
    if (!uriCheck.ok) return uriCheck;

    const cached = options?.fresh ? null : readPersistentGatewayCache(cleanUri);
    if (cached !== null && (!expectedHash || computeContentSha256(cached) === expectedHash)) {
      try { return ok(JSON.parse(cached) as T); } catch (cause) { return appErr('INVALID_SCHEMA', `Invalid JSON at URI: ${cleanUri}`, cause); }
    }

    const isPlaceholderTrialUri =
      cleanUri.startsWith('https://pub-demo.r2.dev/') ||
      cleanUri.startsWith('https://pub-my-space.r2.dev/') ||
      cleanUri.startsWith('https://gateway.pinata.cloud/ipfs/bafybeipinm1demo') ||
      (cleanUri.startsWith('https://arweave.net/') && cleanUri.slice('https://arweave.net/'.length).includes('/'));

    if (!isPlaceholderTrialUri && cleanUri.startsWith('https://') && typeof globalThis.fetch === 'function') {
      const timeoutMs = cleanUri.includes('script.google.com') ? 8000 : 4500;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const resp = await globalThis.fetch(cleanUri, {
            method: 'GET', headers: { Accept: 'application/json' }, redirect: 'follow',
            ...(expectedHash || options?.fresh ? { cache: 'no-store' as RequestCache } : {}),
            ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
          });
          if (resp.ok) {
            const text = await resp.text();
            writePersistentGatewayCache(cleanUri, text);
            return ok(JSON.parse(text) as T);
          }
          if (resp.status < 500 || attempt >= 2) break;
        } catch { if (attempt >= 2) break; }
        await new Promise((r) => setTimeout(r, 400));
      }
    }

    if (this.credentials?.onChainMirror) {
      const mirrorRes = await this.credentials.onChainMirror.get(cleanUri);
      if (mirrorRes.ok && mirrorRes.value !== null && mirrorRes.value.length > 0) {
        try {
          writePersistentGatewayCache(cleanUri, mirrorRes.value);
          return ok(JSON.parse(mirrorRes.value) as T);
        } catch (cause) {
          return appErr('INVALID_SCHEMA', `Invalid JSON from mirror at URI: ${cleanUri}`, cause);
        }
      }
    }

    return appErr('STORAGE_FETCH_FAILED', `Content not found at URI: ${cleanUri}`);
  }

  async deleteUri(uri: string): Promise<Result<RemoteDeleteOutcome, AppError>> {
    const cleanUri = uri.trim();
    removePersistentGatewayCache(cleanUri);
    if (!this.isByosLive) return ok({ deleted: false });
    return deleteUriOverByosHttp(this.buildHttpConfig(), cleanUri);
  }

  async testConnection(): Promise<
    Result<{ readonly latencyMs: number; readonly mode: 'byos-live' | 'trial-mirror' }, AppError>
  > {
    return probeByosDriverConnection({
      driverType: this.driverType,
      isByosLive: this.isByosLive,
      ...(this.credentials?.authorizationToken ? { authorizationToken: this.credentials.authorizationToken } : {}),
      putProbeJson: (pathHint, payload) => this.putJson(pathHint, payload),
      deleteProbeUri: (uri) => this.deleteUri(uri),
    });
  }
}

export function createArweaveDriver(gatewayPrefix = 'https://arweave.net/', credentials?: GatewayCredentialsConfig): WhitelistedGatewayDriver { return new WhitelistedGatewayDriver('arweave', gatewayPrefix, credentials); }
export function createIpfsDriver(gatewayPrefix = 'https://gateway.pinata.cloud/ipfs/', credentials?: GatewayCredentialsConfig): WhitelistedGatewayDriver { return new WhitelistedGatewayDriver('ipfs', gatewayPrefix, credentials); }
export function createR2Driver(gatewayPrefix = 'https://pub-demo.r2.dev/', credentials?: GatewayCredentialsConfig): WhitelistedGatewayDriver { return new WhitelistedGatewayDriver('r2', gatewayPrefix, credentials); }
export function createGoogleDriveDriver(gatewayPrefix = 'https://script.google.com/macros/s/demo/exec', credentials?: GatewayCredentialsConfig): WhitelistedGatewayDriver { return new WhitelistedGatewayDriver('gdrive', gatewayPrefix, credentials); }
