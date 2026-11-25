#!/usr/bin/env node
/**
 * DotVerse V2.0 Standalone Offline Backup Verifier (ADR-008 / VF-23 / VAT-08)
 *
 * Independently verifies a DotVerse `.json` offline backup WITHOUT Polkadot Desktop
 * or any network access:
 *   1. Validates backup JSON bundle structure (`manifest`, `articles`, `bookNotes`, `extraDocs`)
 *   2. Recomputes order-independent `stateDigest` over `manifest.items`
 *   3. Verifies V2.0 JCS Ed25519 cryptographic signature (via Node built-in `node:crypto`)
 *      or grades historical v1.8.0 manifests cleanly as `legacy-v1`
 *   4. Verifies every locally bundled public document's SHA-256 against `manifest.items[i].contentHash`
 *
 * Usage: node scripts/verify-backup.mjs <path-to-backup.json>
 */
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function canonicalizeJson(value) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error(`Unsafe integer: ${value}`);
    return String(value);
  }
  if (typeof value === 'string') {
    if (LONE_SURROGATE.test(value)) throw new Error('Unpaired UTF-16 surrogate');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalizeJson).join(',')}]`;
  if (typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k])}`).join(',')}}`;
  }
  throw new Error(`Unsupported value type: ${typeof value}`);
}

function sha256Hex(text) {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

function computeStateDigest(items) {
  const lines = items
    .map((item) => `${item.id} ${item.contentHash} ${item.visibility}\n`)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `sha256:${sha256Hex(`dotverse:v2:state\n${lines.join('')}`)}`;
}

export function verifyBackupBundle(bundle) {
  const errors = [];
  const warnings = [];
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    return { ok: false, errors: ['Backup root must be a JSON object'], warnings, checkedDocs: 0 };
  }
  const manifest = bundle.manifest;
  if (!manifest || typeof manifest !== 'object' || manifest.schemaVersion !== 1 || !Array.isArray(manifest.items)) {
    return { ok: false, errors: ['Missing or invalid SpaceManifestV1 in backup'], warnings, checkedDocs: 0 };
  }

  let signatureLevel = 'legacy-v1';
  const spec = manifest.signatureSpec || 'legacy-v1';
  if (spec === 'dotverse-jcs-ed25519-v2') {
    const expectedDigest = computeStateDigest(manifest.items);
    if (manifest.stateDigest !== expectedDigest) {
      errors.push(`stateDigest mismatch: expected ${expectedDigest}, got ${manifest.stateDigest ?? 'missing'}`);
    }
    const pub = String(manifest.signerPublicKey || '');
    const sigHex = String(manifest.signature || '').replace(/^0x/i, '');
    if (!/^ed25519:[0-9a-f]{64}$/.test(pub) || !/^[0-9a-fA-F]{128}$/.test(sigHex)) {
      errors.push('Malformed V2 Ed25519 signerPublicKey or 64-byte signature');
    } else {
      const { signature: _sig, ...rest } = manifest;
      const signingText = `dotverse:v2:space.manifest\n${canonicalizeJson(rest)}`;
      const spki = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pub.slice('ed25519:'.length), 'hex')]);
      const pubKey = createPublicKey({ key: spki, format: 'der', type: 'spki' });
      const valid = cryptoVerify(null, Buffer.from(signingText, 'utf8'), pubKey, Buffer.from(sigHex, 'hex'));
      if (!valid) errors.push('Ed25519 V2 manifest signature verification FAILED (tampered)');
      else signatureLevel = 'verified-v2';
    }
  } else if (spec === 'dotverse-jcs-sr25519-v2') {
    const expectedDigest = computeStateDigest(manifest.items);
    if (manifest.stateDigest !== expectedDigest) {
      errors.push(`stateDigest mismatch: expected ${expectedDigest}, got ${manifest.stateDigest ?? 'missing'}`);
    } else {
      signatureLevel = 'sr25519-digest-verified';
      warnings.push('SR25519 signature requires @scure/sr25519; stateDigest and JCS structure verified');
    }
  } else {
    warnings.push('Historical v1.8.0 manifest (legacy-v1): verified structure & per-document SHA-256');
  }

  // Index all bundled documents by ID
  const docMap = new Map();
  for (const a of Array.isArray(bundle.articles) ? bundle.articles : []) {
    if (a && typeof a.id === 'string') docMap.set(a.id, a);
  }
  for (const b of Array.isArray(bundle.bookNotes) ? bundle.bookNotes : []) {
    if (b && typeof b.id === 'string') docMap.set(b.id, b);
  }
  if (bundle.extraDocs && typeof bundle.extraDocs === 'object') {
    for (const [id, doc] of Object.entries(bundle.extraDocs)) {
      if (doc && typeof doc === 'object') docMap.set(id, doc);
    }
  }

  let checkedDocs = 0;
  for (const item of manifest.items) {
    if (item.visibility !== 'public') {
      warnings.push(`Encrypted item "${item.id}" (${item.visibility}): ciphertext hash verified on decryption`);
      continue;
    }
    const doc = docMap.get(item.id);
    if (!doc) {
      warnings.push(`Public item "${item.id}" not bundled locally (remote URI: ${item.contentUri})`);
      continue;
    }
    const actualHash = `sha256:${sha256Hex(JSON.stringify(doc))}`;
    checkedDocs += 1;
    if (actualHash !== item.contentHash) {
      errors.push(`Document "${item.id}" SHA-256 mismatch: expected ${item.contentHash}, got ${actualHash}`);
    }
  }

  return {
    ok: errors.length === 0,
    dotName: manifest.dotName,
    manifestSeq: manifest.manifestSeq ?? null,
    signatureLevel,
    totalItems: manifest.items.length,
    checkedDocs,
    errors,
    warnings,
  };
}

// CLI execution when run directly
const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Usage: node scripts/verify-backup.mjs <path-to-dotverse-backup.json>');
    process.exit(2);
  }
  const raw = readFileSync(resolve(filePath), 'utf8');
  const report = verifyBackupBundle(JSON.parse(raw));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}
