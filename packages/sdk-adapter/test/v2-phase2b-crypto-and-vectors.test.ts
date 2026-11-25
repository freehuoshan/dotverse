import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as sr25519 from '@scure/sr25519';
import {
  buildManifestStateDigestInput,
  canonicalizeJson,
  type ContentIndexEntryV1,
  type SpaceManifestV1,
} from '@research/shared-types';
import {
  bytesToHex,
  prepareManifestV2ForSr25519,
  signManifestV2Ed25519,
  utf8ToBytes,
  verifyManifestV2,
} from '../src/index.js';

function makeUnsignedManifest(items: readonly ContentIndexEntryV1[]): Omit<SpaceManifestV1, 'signature'> {
  return {
    schemaVersion: 1,
    dotName: 'alice.dotversehub30.dot',
    ownerAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
    personhoodVerified: true,
    profile: {
      displayName: 'Alice 书房 📚',
      bio: 'Local-first sovereignty',
      theme: 'serif-light',
      interests: ['books', 'polkadot'],
    },
    storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://pub-demo.r2.dev/' },
    items,
    circles: [],
    manifestSeq: 3,
    updatedAt: 1764700000000,
  };
}

describe('V2.0 Phase 2B JCS Canonicalization, Test Vectors & Cryptographic Verification (VAT-06 / VAT-07)', () => {
  it('VAT-06a: passes fixed JCS & stateDigest protocol vectors and rejects non-canonical inputs', () => {
    const raw = readFileSync(
      resolve(import.meta.dirname, '../../shared-types/test/fixtures/v2-protocol-vectors.json'),
      'utf8'
    );
    const fixtures = JSON.parse(raw) as {
      jcsCases: Array<{ name: string; input: unknown; expected: string }>;
      stateDigestCases: Array<{ name: string; items: ContentIndexEntryV1[]; expectedInput: string }>;
    };

    for (const c of fixtures.jcsCases) {
      const res = canonicalizeJson(c.input);
      expect(res.ok, c.name).toBe(true);
      if (res.ok) expect(res.value).toBe(c.expected);
    }
    for (const sc of fixtures.stateDigestCases) {
      expect(buildManifestStateDigestInput(sc.items)).toBe(sc.expectedInput);
    }

    // Rejects NaN, floats, Infinity, and unpaired UTF-16 surrogates
    expect(canonicalizeJson({ x: Number.NaN }).ok).toBe(false);
    expect(canonicalizeJson({ x: 1.5 }).ok).toBe(false);
    expect(canonicalizeJson({ x: Number.POSITIVE_INFINITY }).ok).toBe(false);
    expect(canonicalizeJson({ s: '\uD800' }).ok).toBe(false);
  });

  it('VAT-06b & VAT-07: verifies genuine Ed25519 & SR25519 (<Bytes>) V2 manifests, rejects tampering/omission, and grades v1.8.0 as legacy-v1', () => {
    const items: ContentIndexEntryV1[] = [
      {
        id: 'art_1',
        type: 'article',
        title: 'First Essay',
        summary: 'Summary',
        tags: ['books'],
        contentHash: 'sha256:0x1111111111111111111111111111111111111111111111111111111111111111',
        contentUri: 'https://pub-demo.r2.dev/articles/art_1.json',
        visibility: 'public',
        createdAt: 1764700000000,
        updatedAt: 1764700000000,
      },
      {
        id: 'art_2',
        type: 'post',
        title: 'Private Note',
        summary: 'Encrypted',
        tags: ['private'],
        contentHash: 'sha256:0x2222222222222222222222222222222222222222222222222222222222222222',
        contentUri: 'https://pub-demo.r2.dev/posts/art_2.json',
        visibility: 'private',
        createdAt: 1764700000000,
        updatedAt: 1764700000000,
      },
    ];

    // 1. Ed25519 V2 signing & verification
    const seed = new Uint8Array(32).fill(42);
    const signedRes = signManifestV2Ed25519(makeUnsignedManifest(items), seed);
    expect(signedRes.ok).toBe(true);
    if (!signedRes.ok) return;

    const verified = verifyManifestV2(signedRes.value);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.value.level).toBe('verified-v2');
      expect(verified.value.spec).toBe('dotverse-jcs-ed25519-v2');
      expect(verified.value.stateDigestValid).toBe(true);
    }

    // Tamper bio by 1 char -> rejected!
    const tamperedBio: SpaceManifestV1 = {
      ...signedRes.value,
      profile: { ...signedRes.value.profile, bio: 'Local-first sovereignty!' },
    };
    expect(verifyManifestV2(tamperedBio).ok).toBe(false);

    // Silently omit 1 item -> stateDigest catches it immediately!
    const omittedItem: SpaceManifestV1 = { ...signedRes.value, items: [items[0]!] };
    expect(verifyManifestV2(omittedItem).ok).toBe(false);

    // Downgrade visibility from private -> public -> stateDigest catches it!
    const downgradedVis: SpaceManifestV1 = {
      ...signedRes.value,
      items: [items[0]!, { ...items[1]!, visibility: 'public' }],
    };
    expect(verifyManifestV2(downgradedVis).ok).toBe(false);

    // 2. SR25519 (<Bytes> wrapped) V2 signing & verification
    const srSecret = sr25519.secretFromSeed(new Uint8Array(32).fill(9));
    const srPub = sr25519.getPublicKey(srSecret);
    const prep = prepareManifestV2ForSr25519(makeUnsignedManifest(items), bytesToHex(srPub));
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    const wrapped = utf8ToBytes(`<Bytes>${prep.value.signingText}</Bytes>`);
    const srSig = sr25519.sign(srSecret, wrapped);
    const srSignedManifest: SpaceManifestV1 = { ...prep.value.prepared, signature: `0x${bytesToHex(srSig)}` };
    const srVer = verifyManifestV2(srSignedManifest);
    expect(srVer.ok && srVer.value.level === 'verified-v2' && srVer.value.spec === 'dotverse-jcs-sr25519-v2').toBe(true);

    // Unwrapped SR25519 signature MUST be rejected!
    const unwrappedSig = sr25519.sign(srSecret, utf8ToBytes(prep.value.signingText));
    const unwrappedManifest: SpaceManifestV1 = { ...prep.value.prepared, signature: `0x${bytesToHex(unwrappedSig)}` };
    expect(verifyManifestV2(unwrappedManifest).ok).toBe(false);

    // 3. Historical v1.8.0 manifest without signatureSpec grades cleanly as legacy-v1
    const legacyManifest: SpaceManifestV1 = {
      ...makeUnsignedManifest(items),
      signature: `0x${'ab'.repeat(32)}`,
    };
    const legacyVer = verifyManifestV2(legacyManifest);
    expect(legacyVer.ok && legacyVer.value.level === 'legacy-v1').toBe(true);
  });
});
