import {
  appErr,
  ok,
  validateEncryptedByosVaultV1,
  validateStorageUrlOrCanonicalUri,
  type AppError,
  type EncryptedByosVaultV1,
  type Result,
  type StorageDriverType,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';
import { deriveEntropy } from '@parity/product-sdk-host';
import { aesGcmDecrypt, aesGcmEncrypt, bytesToHex, hexToBytes, sha256, utf8ToBytes } from './dotns-utils.js';

const VAULT_CONTEXT_BYTES = utf8ToBytes('dotverse:byos-vault-aes256:v1');
const VALID_DRIVERS: ReadonlySet<StorageDriverType> = new Set(['arweave', 'ipfs', 'r2', 'gdrive', 'ps-node']);
const cachedHostVaultKeys = new Map<string, Uint8Array>();

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Derives a true 32-byte AES-256-GCM vault key exclusively from Polkadot Host RFC-0007 `deriveEntropy`.
 * SECURITY INVARIANT: NEVER falls back to any key derived from a public SS58 address.
 */
export async function deriveStrictHostByosVaultKey(params: {
  readonly address: string;
  readonly isInsideHost: boolean;
  readonly isDevFallback?: boolean;
}): Promise<Result<Uint8Array, AppError>> {
  if (!params.isInsideHost || params.isDevFallback) {
    return appErr('HOST_UNAVAILABLE', '跨设备加密同步仅在真实波卡钱包 Host 环境下可用（拒绝使用公开地址派生密钥）');
  }
  const cached = cachedHostVaultKeys.get(params.address);
  if (cached) return ok(cached);
  try {
    const raw = await Promise.race([
      deriveEntropy(VAULT_CONTEXT_BYTES).then((r) => (r.ok && r.value.length >= 32 ? r.value : null)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
    ]);
    if (!raw) {
      return appErr('HOST_UNAVAILABLE', '当前波卡 Host 未返回真熵 (deriveEntropy)，已跳过跨设备凭据加密');
    }
    const key32 = raw.length === 32 ? raw : sha256(raw);
    cachedHostVaultKeys.set(params.address, key32);
    return ok(key32);
  } catch (cause) {
    return appErr('HOST_UNAVAILABLE', 'Host deriveEntropy 调用失败', cause);
  }
}

export function encryptByosSettingsWithKey(
  settings: UserByosStorageSettingsV1,
  key32: Uint8Array
): Result<EncryptedByosVaultV1, AppError> {
  if (key32.byteLength !== 32) {
    return appErr('INVALID_SCHEMA', 'Vault encryption key must be exactly 32 bytes');
  }
  if (settings.mode !== 'byos') {
    return appErr('INVALID_SCHEMA', 'Only active BYOS settings can be encrypted into the vault');
  }
  const safePayload: UserByosStorageSettingsV1 = {
    driverType: settings.driverType,
    mode: 'byos',
    publicGatewayPrefix: settings.publicGatewayPrefix,
    ...(settings.uploadEndpoint ? { uploadEndpoint: settings.uploadEndpoint } : {}),
    ...(settings.driverType !== 'ps-node' && settings.authorizationToken
      ? { authorizationToken: settings.authorizationToken }
      : {}),
    ...(settings.r2AuthMode ? { r2AuthMode: settings.r2AuthMode } : {}),
    ...(settings.driverType === 'r2' && settings.r2AccessKeyId ? { r2AccessKeyId: settings.r2AccessKeyId } : {}),
    ...(settings.driverType === 'r2' && settings.r2SecretAccessKey
      ? { r2SecretAccessKey: settings.r2SecretAccessKey }
      : {}),
    ...(settings.driverType === 'ps-node' && settings.psNodeSpaceId ? { psNodeSpaceId: settings.psNodeSpaceId } : {}),
    syncVaultAcrossDevices: true,
    updatedAt: settings.updatedAt || Date.now(),
  };
  try {
    const { ciphertext, nonce } = aesGcmEncrypt(utf8ToBytes(JSON.stringify(safePayload)), key32);
    return ok({
      v: 1,
      alg: 'AES-256-GCM',
      kdf: 'host-derive-entropy-v1',
      nonceHex: bytesToHex(nonce).toLowerCase(),
      ciphertextBase64: bytesToBase64(ciphertext),
      updatedAt: safePayload.updatedAt,
    });
  } catch (cause) {
    return appErr('DECRYPTION_FAILED', '加密存储配置保险箱失败', cause);
  }
}

export function decryptByosSettingsWithKey(
  vault: EncryptedByosVaultV1,
  key32: Uint8Array
): Result<UserByosStorageSettingsV1, AppError> {
  if (key32.byteLength !== 32) {
    return appErr('DECRYPTION_FAILED', 'Vault decryption key must be exactly 32 bytes');
  }
  const validVault = validateEncryptedByosVaultV1(vault);
  if (!validVault.ok) return validVault;
  try {
    const plainBytes = aesGcmDecrypt(
      base64ToBytes(validVault.value.ciphertextBase64),
      key32,
      hexToBytes(validVault.value.nonceHex)
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBytes)) as Partial<UserByosStorageSettingsV1>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.mode !== 'byos' ||
      typeof parsed.driverType !== 'string' ||
      !VALID_DRIVERS.has(parsed.driverType as StorageDriverType) ||
      typeof parsed.publicGatewayPrefix !== 'string' ||
      !validateStorageUrlOrCanonicalUri(parsed.publicGatewayPrefix).ok
    ) {
      return appErr('INVALID_SCHEMA', '解密后的存储配置格式无效或网关不合规');
    }
    return ok({
      driverType: parsed.driverType as StorageDriverType,
      mode: 'byos',
      publicGatewayPrefix: parsed.publicGatewayPrefix,
      ...(typeof parsed.uploadEndpoint === 'string' && parsed.uploadEndpoint
        ? { uploadEndpoint: parsed.uploadEndpoint }
        : {}),
      ...(parsed.driverType !== 'ps-node' && typeof parsed.authorizationToken === 'string' && parsed.authorizationToken
        ? { authorizationToken: parsed.authorizationToken }
        : {}),
      ...(parsed.r2AuthMode === 's3' || parsed.r2AuthMode === 'worker' ? { r2AuthMode: parsed.r2AuthMode } : {}),
      ...(typeof parsed.r2AccessKeyId === 'string' && parsed.r2AccessKeyId
        ? { r2AccessKeyId: parsed.r2AccessKeyId }
        : {}),
      ...(typeof parsed.r2SecretAccessKey === 'string' && parsed.r2SecretAccessKey
        ? { r2SecretAccessKey: parsed.r2SecretAccessKey }
        : {}),
      ...(parsed.driverType === 'ps-node' && typeof parsed.psNodeSpaceId === 'string' && parsed.psNodeSpaceId
        ? { psNodeSpaceId: parsed.psNodeSpaceId }
        : {}),
      syncVaultAcrossDevices: true,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : validVault.value.updatedAt,
    });
  } catch (cause) {
    return appErr('DECRYPTION_FAILED', '无法用当前波卡钱包解密跨设备存储配置', cause);
  }
}
