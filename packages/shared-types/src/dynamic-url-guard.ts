import { appErr, ok, type AppError, type Result } from './result.js';
import type { StorageDriverType } from './schemas.js';

export const ALLOWED_EXTERNAL_GATEWAY_PATTERNS = [
  'https://arweave.net/*',
  'https://*.arweave.net/*',
  'https://uploader.irys.xyz/*',
  'https://*.ipfs.w3s.link/*',
  'https://*.mypinata.cloud/*',
  'https://gateway.pinata.cloud/*',
  'https://api.pinata.cloud/*',
  'https://uploads.pinata.cloud/*',
  'https://*.r2.dev/*',
  'https://*.r2.cloudflarestorage.com/*',
  'https://*.workers.dev/*',
  'https://script.google.com/*',
  'https://script.googleusercontent.com/*',
  'https://lh3.googleusercontent.com/*',
] as const;

const EXACT_ALLOWED_STATIC_HOSTS = new Set([
  'arweave.net',
  'uploader.irys.xyz',
  'gateway.pinata.cloud',
  'api.pinata.cloud',
  'uploads.pinata.cloud',
  'script.google.com',
  'script.googleusercontent.com',
  'lh3.googleusercontent.com',
]);

const ALLOWED_STATIC_HOST_SUFFIXES = [
  '.arweave.net',
  '.ipfs.w3s.link',
  '.mypinata.cloud',
  '.r2.dev',
  '.r2.cloudflarestorage.com',
  '.workers.dev',
] as const;

function isAllowedStaticHttpsHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (EXACT_ALLOWED_STATIC_HOSTS.has(lower)) return true;
  return ALLOWED_STATIC_HOST_SUFFIXES.some(
    (suffix) => lower.endsWith(suffix) && lower.length > suffix.length
  );
}

function validateCanonicalStorageUri(trimmed: string): Result<string, AppError> | null {
  if (
    !trimmed.startsWith('ar://') &&
    !trimmed.startsWith('ipfs://') &&
    !trimmed.startsWith('r2://')
  ) {
    return null;
  }
  const body = trimmed.replace(/^(ar|ipfs|r2):\/\//, '');
  if (body.length > 0 && !body.includes(' ')) return ok(trimmed);
  return appErr('UNAUTHORIZED_GATEWAY', `Malformed canonical URI: ${trimmed}`);
}

/**
 * Enforces the 14-pattern static ExternalRequest fast-lane whitelist (zero-prompt) or canonical URIs.
 */
export function validateExternalGatewayUrl(urlOrUri: string): Result<string, AppError> {
  const trimmed = urlOrUri.trim();
  if (!trimmed) return appErr('UNAUTHORIZED_GATEWAY', 'Empty storage URL or URI');
  const canonical = validateCanonicalStorageUri(trimmed);
  if (canonical) return canonical;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (cause) {
    return appErr('UNAUTHORIZED_GATEWAY', `Invalid URL syntax: ${trimmed}`, cause);
  }
  if (parsed.protocol !== 'https:') {
    return appErr(
      'UNAUTHORIZED_GATEWAY',
      `Only HTTPS gateway URLs are allowed in sandbox, got protocol ${parsed.protocol}`
    );
  }
  if (!isAllowedStaticHttpsHostname(parsed.hostname)) {
    return appErr(
      'UNAUTHORIZED_GATEWAY',
      `Host "${parsed.hostname}" is not in the ExternalRequest whitelist`
    );
  }
  return ok(trimmed);
}

/**
 * Unified manifest & storage URL guard aligned with ADR-006:
 * permits canonical URIs (ar://, ipfs://, r2://), the 14 static fast-lane patterns,
 * AND compliant public HTTPS custom domains validated by `validateDynamicExternalUrl`.
 * Strictly blocks HTTP, private/loopback/raw-IP SSRF hosts, ports, credentials & unsafe schemes.
 */
export function validateStorageUrlOrCanonicalUri(
  urlOrUri: string,
  options: DynamicUrlGuardOptions = {}
): Result<string, AppError> {
  const trimmed = urlOrUri.trim();
  if (!trimmed) return appErr('UNAUTHORIZED_GATEWAY', 'Empty storage URL or URI');
  const canonical = validateCanonicalStorageUri(trimmed);
  if (canonical) return canonical;
  const dynamicCheck = validateDynamicExternalUrl(trimmed, options);
  return dynamicCheck.ok ? ok(trimmed) : dynamicCheck;
}

/**
 * Unified capability metadata declared by every DotVerse storage driver (V2.0).
 * Eliminates scattered `if (driverType === ...)` branches across UI components.
 */
export interface StorageDriverCapabilities {
  readonly supportsMediaUpload: boolean;
  readonly maxSingleBlobBytes: number;
  readonly supportsResumableMultipart: boolean;
  readonly supportsRemoteDelete: boolean;
  readonly supportsInPlaceOverwrite: boolean;
  readonly requiresDynamicHostPermission: boolean;
  readonly supportsPaidSubscriptions?: boolean;
}

export interface DynamicUrlGuardOptions {
  /** Only true in explicit local dev/test mode; production builds MUST keep false. */
  readonly allowInsecureHttp?: boolean;
}

export interface ValidatedDynamicOrigin {
  readonly normalizedUrl: string;
  readonly origin: string;
  readonly hostname: string;
  readonly isStaticWhitelisted: boolean;
}

const VALID_HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

/**
 * Blocks loopback, RFC1918 private networks, link-local metadata IPs (169.254.169.254),
 * IPv6 literals, and `.local` / `.internal` hostnames to prevent SSRF via on-chain URIs (VF-16).
 */
export function isPrivateOrUnsafeHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }
  // Reject raw IPv6 addresses
  if (host.includes(':')) return true;
  // Reject all raw IPv4 addresses (including 127.x, 10.x, 172.16-31.x, 192.168.x, 169.254.x, etc.)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) return true;
  // Also reject decimal/hex/octal obfuscated numeric IPv4 literals (e.g. 2130706433, 0x7f000001)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  return !VALID_HOSTNAME_RE.test(host);
}

/**
 * Strict V2 dynamic external URL guard (ADR-006 / VF-16 / VAT-01).
 * Static 14-pattern whitelisted URLs pass immediately with `isStaticWhitelisted: true`.
 * Non-whitelisted custom HTTPS domains are validated against SSRF, ports, credentials, and unsafe schemes.
 */
export function validateDynamicExternalUrl(
  rawUrl: string,
  options: DynamicUrlGuardOptions = {}
): Result<ValidatedDynamicOrigin, AppError> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return appErr('UNAUTHORIZED_GATEWAY', '外部网关地址不能为空', undefined, 'err.urlInvalid');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return appErr('UNAUTHORIZED_GATEWAY', `无效的外部网关地址: ${trimmed}`, undefined, 'err.urlInvalid');
  }

  if (parsed.username || parsed.password) {
    return appErr('UNAUTHORIZED_GATEWAY', '外部网关地址禁止包含用户名或密码', undefined, 'err.urlUnsafe');
  }

  const allowHttp = Boolean(options.allowInsecureHttp);
  if (parsed.protocol === 'https:') {
    if (parsed.port) {
      return appErr('UNAUTHORIZED_GATEWAY', '正式 HTTPS 外部域名禁止指定非标准端口', undefined, 'err.urlPortBlocked');
    }
    if (isPrivateOrUnsafeHostname(parsed.hostname)) {
      return appErr(
        'UNAUTHORIZED_GATEWAY',
        `禁止访问内网或非法主机名: ${parsed.hostname}`,
        undefined,
        'err.urlPrivateBlocked'
      );
    }
  } else if (parsed.protocol === 'http:' && allowHttp) {
    // Explicit local test/dev opt-in only
  } else {
    return appErr(
      'UNAUTHORIZED_GATEWAY',
      `外部存储地址必须使用 https:// 协议 (收到 ${parsed.protocol})`,
      undefined,
      'err.urlHttpsOnly'
    );
  }

  const staticCheck = validateExternalGatewayUrl(trimmed);
  return ok({
    normalizedUrl: parsed.toString(),
    origin: parsed.origin,
    hostname: parsed.hostname.toLowerCase(),
    isStaticWhitelisted: staticCheck.ok,
  });
}

/** Returns default capability metadata for a built-in DotVerse storage driver. */
export function getStorageDriverCapabilities(
  driverType: StorageDriverType,
  isByosLive: boolean,
  gatewayPrefix: string
): StorageDriverCapabilities {
  const dynamicCheck = validateDynamicExternalUrl(gatewayPrefix);
  const requiresDynamicHostPermission =
    dynamicCheck.ok && !dynamicCheck.value.isStaticWhitelisted;

  if (!isByosLive) {
    return {
      supportsMediaUpload: false,
      maxSingleBlobBytes: 8 * 1024,
      supportsResumableMultipart: false,
      supportsRemoteDelete: false,
      supportsInPlaceOverwrite: false,
      requiresDynamicHostPermission: false,
    };
  }

  switch (driverType) {
    case 'r2':
      return {
        supportsMediaUpload: true,
        maxSingleBlobBytes: 5 * 1024 * 1024 * 1024, // 5 GiB via S3 multipart
        supportsResumableMultipart: true,
        supportsRemoteDelete: true,
        supportsInPlaceOverwrite: true,
        requiresDynamicHostPermission,
      };
    case 'ipfs':
      return {
        supportsMediaUpload: true,
        maxSingleBlobBytes: 100 * 1024 * 1024,
        supportsResumableMultipart: false,
        supportsRemoteDelete: true,
        supportsInPlaceOverwrite: false,
        requiresDynamicHostPermission,
      };
    case 'gdrive':
      return {
        supportsMediaUpload: true,
        maxSingleBlobBytes: 15 * 1024 * 1024,
        supportsResumableMultipart: false,
        supportsRemoteDelete: true,
        supportsInPlaceOverwrite: true,
        requiresDynamicHostPermission: false,
      };
    case 'arweave':
      return {
        supportsMediaUpload: true,
        maxSingleBlobBytes: 50 * 1024 * 1024,
        supportsResumableMultipart: false,
        supportsRemoteDelete: false,
        supportsInPlaceOverwrite: false,
        requiresDynamicHostPermission,
      };
    case 'ps-node':
      return {
        supportsMediaUpload: true,
        maxSingleBlobBytes: 8 * 1024 * 1024 * 1024, // 8 GiB default; overridden by GET /v1/node limits
        supportsResumableMultipart: true,
        supportsRemoteDelete: true,
        supportsInPlaceOverwrite: true,
        requiresDynamicHostPermission: true,
        supportsPaidSubscriptions: false,
      };
  }
}
