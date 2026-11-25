import {
  appErr,
  buildDomainSigningInput,
  buildManifestStateDigestInput,
  ok,
  validateSpaceManifestV1,
  verifySpaceManifestSignature,
  type AppError,
  type ContentIndexEntryV1,
  type ManifestSignatureSpec,
  type Result,
  type SpaceManifestV1,
} from '@research/shared-types';
import { ed25519 } from '@noble/curves/ed25519';
import { deriveEntropy } from '@parity/product-sdk-host';
import * as sr25519 from '@scure/sr25519';
import { bytesToHex, hexToBytes, nacl, sha256, utf8ToBytes } from './dotns-utils.js';

const cachedV2ManifestSeeds = new Map<string, Uint8Array>();

/**
 * Derives a deterministic 32-byte Ed25519 signing seed for V2 manifests (0 wallet popups).
 * Inside Polkadot Host uses `deriveEntropy('dotverse:manifest-ed25519:v2')`; in dev/mock uses
 * an account-scoped SHA-256 seed so verifyManifestV2 & verify-backup.mjs work identically.
 */
export async function signManifestV2WithHostOrSeed(
  unsigned: Omit<SpaceManifestV1, 'signature'>,
  params: { readonly address: string; readonly isInsideHost: boolean; readonly isDevFallback?: boolean }
): Promise<Result<SpaceManifestV1, AppError>> {
  let seed = cachedV2ManifestSeeds.get(params.address);
  if (!seed) {
    if (params.isInsideHost && !params.isDevFallback) {
      try {
        const hostSeed = await Promise.race([
          deriveEntropy(utf8ToBytes(`dotverse:manifest-ed25519:v2:${params.address}`)).then((r) =>
            r.ok && r.value.length >= 32 ? r.value.slice(0, 32) : null
          ),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
        ]);
        if (hostSeed) seed = hostSeed;
      } catch {
        // Fall through to deterministic account seed
      }
    }
    if (!seed) {
      seed = sha256(utf8ToBytes(`dotverse:manifest-ed25519-local:v2:${params.address}`));
    }
    cachedV2ManifestSeeds.set(params.address, seed);
  }
  return signManifestV2Ed25519(unsigned, seed);
}

const ED25519_KEY_RE = /^ed25519:[0-9a-f]{64}$/;
const SR25519_KEY_RE = /^sr25519:[0-9a-f]{64}$/;
const SIG_HEX_RE = /^(?:0x)?([0-9a-fA-F]{128})$/;
const WRAP_OPEN = utf8ToBytes('<Bytes>');
const WRAP_CLOSE = utf8ToBytes('</Bytes>');

export interface ManifestVerificationReceipt {
  readonly level: 'verified-v2' | 'legacy-v1';
  readonly spec: ManifestSignatureSpec;
  readonly signerPublicKey?: string;
  readonly stateDigestValid: boolean;
}

/** Computes the order-independent SHA-256 `stateDigest` over all manifest items (VF-21). */
export function computeManifestStateDigest(
  items: readonly ContentIndexEntryV1[]
): string {
  const input = buildManifestStateDigestInput(items);
  return `sha256:${bytesToHex(sha256(utf8ToBytes(input)))}`;
}

/**
 * Signs an unsigned SpaceManifestV1 using V2.0 JCS canonicalization + Ed25519 (ADR-008).
 * Automatically populates `stateDigest`, `signatureSpec`, and `signerPublicKey`.
 */
export function signManifestV2Ed25519(
  unsigned: Omit<SpaceManifestV1, 'signature'>,
  ed25519Seed32: Uint8Array
): Result<SpaceManifestV1, AppError> {
  if (ed25519Seed32.byteLength !== 32) {
    return appErr('INVALID_SCHEMA', 'Ed25519 seed must be exactly 32 bytes');
  }
  const kp = nacl.sign.keyPair.fromSeed(ed25519Seed32);
  const signerPublicKey = `ed25519:${bytesToHex(kp.publicKey)}`;
  const stateDigest = computeManifestStateDigest(unsigned.items);
  const prepared: Omit<SpaceManifestV1, 'signature'> = {
    ...unsigned,
    manifestSeq: unsigned.manifestSeq ?? 1,
    stateDigest,
    signatureSpec: 'dotverse-jcs-ed25519-v2',
    signerPublicKey,
  };
  const signingInput = buildDomainSigningInput(
    'space.manifest',
    prepared as unknown as Record<string, unknown>
  );
  if (!signingInput.ok) return signingInput;

  const sigBytes = nacl.sign.detached(utf8ToBytes(signingInput.value), kp.secretKey);
  return ok({ ...prepared, signature: `0x${bytesToHex(sigBytes)}` });
}

/**
 * Builds the canonical V2 signing message for a manifest prepared for SR25519 (`signRaw`) signing.
 */
export function prepareManifestV2ForSr25519(
  unsigned: Omit<SpaceManifestV1, 'signature'>,
  sr25519PublicKeyHex: string
): Result<{ readonly prepared: Omit<SpaceManifestV1, 'signature'>; readonly signingText: string }, AppError> {
  const cleanPub = sr25519PublicKeyHex.trim().replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanPub)) {
    return appErr('INVALID_SCHEMA', 'SR25519 public key must be 32-byte lowercase hex');
  }
  const prepared: Omit<SpaceManifestV1, 'signature'> = {
    ...unsigned,
    manifestSeq: unsigned.manifestSeq ?? 1,
    stateDigest: computeManifestStateDigest(unsigned.items),
    signatureSpec: 'dotverse-jcs-sr25519-v2',
    signerPublicKey: `sr25519:${cleanPub}`,
  };
  const signingInput = buildDomainSigningInput(
    'space.manifest',
    prepared as unknown as Record<string, unknown>
  );
  if (!signingInput.ok) return signingInput;
  return ok({ prepared, signingText: signingInput.value });
}

/**
 * Verifies a SpaceManifestV1 with strict V2.0 cryptographic checks (`ed25519` or Substrate `<Bytes>` `sr25519`)
 * and seamless backwards-compatible grading for `v1.8.0` legacy manifests (ADR-008 / VAT-06 / VAT-07).
 */
export function verifyManifestV2(
  manifest: SpaceManifestV1
): Result<ManifestVerificationReceipt, AppError> {
  const schemaOk = validateSpaceManifestV1(manifest);
  if (!schemaOk.ok) return schemaOk;

  const spec = manifest.signatureSpec ?? 'legacy-v1';
  if (spec === 'legacy-v1') {
    const legacyOk = verifySpaceManifestSignature(manifest);
    if (!legacyOk.ok) return legacyOk;
    return ok({ level: 'legacy-v1', spec: 'legacy-v1', stateDigestValid: true });
  }

  // V2.0 strict stateDigest check (catches silent item removal/addition/visibility tampering)
  const expectedDigest = computeManifestStateDigest(manifest.items);
  if (!manifest.stateDigest || manifest.stateDigest !== expectedDigest) {
    return appErr('INVALID_SCHEMA', 'Manifest stateDigest mismatch — items may have been tampered with');
  }

  const sigMatch = SIG_HEX_RE.exec(manifest.signature.trim());
  if (!sigMatch?.[1]) {
    return appErr('INVALID_SCHEMA', 'V2 manifest signature must be a 64-byte hex string');
  }
  const sigBytes = hexToBytes(sigMatch[1]);
  const signingInput = buildDomainSigningInput(
    'space.manifest',
    manifest as unknown as Record<string, unknown>
  );
  if (!signingInput.ok) return signingInput;
  const msgBytes = utf8ToBytes(signingInput.value);

  const pubStr = manifest.signerPublicKey?.trim() ?? '';
  if (spec === 'dotverse-jcs-ed25519-v2') {
    if (!ED25519_KEY_RE.test(pubStr)) {
      return appErr('INVALID_SCHEMA', 'Invalid Ed25519 signerPublicKey format');
    }
    const pubBytes = hexToBytes(pubStr.slice('ed25519:'.length));
    let valid = false;
    try {
      valid = ed25519.verify(sigBytes, msgBytes, pubBytes, { zip215: false });
    } catch {
      valid = false;
    }
    if (!valid) return appErr('INVALID_SCHEMA', 'Ed25519 V2 manifest signature verification failed');
    return ok({ level: 'verified-v2', spec, signerPublicKey: pubStr, stateDigestValid: true });
  }

  if (spec === 'dotverse-jcs-sr25519-v2') {
    if (!SR25519_KEY_RE.test(pubStr)) {
      return appErr('INVALID_SCHEMA', 'Invalid SR25519 signerPublicKey format');
    }
    const pubBytes = hexToBytes(pubStr.slice('sr25519:'.length));
    const wrapped = new Uint8Array(WRAP_OPEN.length + msgBytes.length + WRAP_CLOSE.length);
    wrapped.set(WRAP_OPEN, 0);
    wrapped.set(msgBytes, WRAP_OPEN.length);
    wrapped.set(WRAP_CLOSE, WRAP_OPEN.length + msgBytes.length);
    let valid = false;
    try {
      valid = sr25519.verify(wrapped, sigBytes, pubBytes);
    } catch {
      valid = false;
    }
    if (!valid) return appErr('INVALID_SCHEMA', 'SR25519 V2 manifest signature verification failed');
    return ok({ level: 'verified-v2', spec, signerPublicKey: pubStr, stateDigestValid: true });
  }

  return appErr('INVALID_SCHEMA', `Unsupported manifest signatureSpec: ${String(spec)}`);
}
