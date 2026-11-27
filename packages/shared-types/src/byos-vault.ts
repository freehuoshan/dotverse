import { appErr, ok, type AppError, type Result } from './result.js';

/**
 * End-to-End Encrypted BYOS Storage Settings Vault (`v2.1.0` Plan A).
 * Encrypted strictly with 256-bit key from Polkadot Host RFC-0007 `deriveEntropy`
 * (NEVER derived from a public SS58 address). Never stores `ps-node` Bearer tokens.
 */
export interface EncryptedByosVaultV1 {
  readonly v: 1;
  readonly alg: 'AES-256-GCM';
  readonly kdf: 'host-derive-entropy-v1';
  /** 12-byte random nonce encoded as 24 lowercase hex characters. */
  readonly nonceHex: string;
  /** AES-256-GCM ciphertext + auth tag encoded as standard base64. */
  readonly ciphertextBase64: string;
  readonly updatedAt: number;
}

const NONCE_HEX_RE = /^[0-9a-f]{24}$/;

export function validateEncryptedByosVaultV1(
  input: unknown
): Result<EncryptedByosVaultV1, AppError> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return appErr('INVALID_SCHEMA', 'EncryptedByosVaultV1 must be an object');
  }
  const rec = input as Record<string, unknown>;
  if (
    rec['v'] !== 1 ||
    rec['alg'] !== 'AES-256-GCM' ||
    rec['kdf'] !== 'host-derive-entropy-v1' ||
    typeof rec['nonceHex'] !== 'string' ||
    !NONCE_HEX_RE.test(rec['nonceHex']) ||
    typeof rec['ciphertextBase64'] !== 'string' ||
    rec['ciphertextBase64'].length < 24 ||
    typeof rec['updatedAt'] !== 'number' ||
    !Number.isSafeInteger(rec['updatedAt'])
  ) {
    return appErr('INVALID_SCHEMA', 'Malformed EncryptedByosVaultV1 structure');
  }
  return ok(input as EncryptedByosVaultV1);
}
