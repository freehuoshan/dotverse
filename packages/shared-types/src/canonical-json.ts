import { appErr, ok, type AppError, type Result } from './result.js';
import type { ContentIndexEntryV1 } from './schemas.js';

export type ManifestSignatureSpec =
  | 'dotverse-jcs-ed25519-v2'
  | 'dotverse-jcs-sr25519-v2'
  | 'legacy-v1';

export type SigningObjectDomain =
  | 'space.manifest'
  | 'space.backup'
  | 'space.rotation';

const LONE_SURROGATE_RE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function canonicalizeInner(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`JCS only permits safe integers, got: ${String(value)}`);
    }
    return String(value);
  }
  if (typeof value === 'string') {
    if (LONE_SURROGATE_RE.test(value)) {
      throw new Error('JCS string contains an unpaired UTF-16 surrogate');
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeInner(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort();
    const parts: string[] = [];
    for (const k of keys) {
      if (LONE_SURROGATE_RE.test(k)) {
        throw new Error('JCS object key contains an unpaired UTF-16 surrogate');
      }
      parts.push(`${JSON.stringify(k)}:${canonicalizeInner(record[k])}`);
    }
    return `{${parts.join(',')}}`;
  }
  throw new Error(`Unsupported JCS value type: ${typeof value}`);
}

/**
 * Restricted RFC 8785 JSON Canonicalization Scheme (JCS) subset for DotVerse V2.0 (ADR-008 / VAT-06).
 * Pure, deterministic, zero environment side effects.
 */
export function canonicalizeJson(value: unknown): Result<string, AppError> {
  try {
    return ok(canonicalizeInner(value));
  } catch (cause) {
    return appErr(
      'INVALID_SCHEMA',
      cause instanceof Error ? cause.message : 'Failed to canonicalize JSON',
      cause
    );
  }
}

/**
 * Domain-separated canonical signing text:
 *   M(domain, payloadWithoutSig) = "dotverse:v2:" + domain + "\n" + canonicalizeJson(payloadWithoutSig)
 */
export function buildDomainSigningInput(
  domain: SigningObjectDomain,
  payload: Record<string, unknown>
): Result<string, AppError> {
  const { signature: _sig, ...rest } = payload;
  const jcs = canonicalizeJson(rest);
  if (!jcs.ok) return jcs;
  return ok(`dotverse:v2:${domain}\n${jcs.value}`);
}

/**
 * Deterministic, order-independent input string for SpaceManifestV1 `stateDigest` (VF-21).
 * Any silent omission, insertion, hash tampering, or visibility downgrade immediately changes the digest.
 */
export function buildManifestStateDigestInput(
  items: readonly ContentIndexEntryV1[]
): string {
  const lines = items
    .map((item) => `${item.id} ${item.contentHash} ${item.visibility}\n`)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `dotverse:v2:state\n${lines.join('')}`;
}
