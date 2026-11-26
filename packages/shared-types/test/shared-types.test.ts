import { describe, expect, it } from 'vitest';
import {
  FlightRecorder,
  STATEMENT_MAX_BYTES,
  assertStatementSize,
  getUtf8ByteLength,
  mapResult,
  ok,
  redactSensitiveValue,
  unwrapOr,
  validateArticleDocumentV1,
  validateBookNoteDocumentV1,
  validateExternalGatewayUrl,
  validateSpaceManifestV1,
  validateStorageUrlOrCanonicalUri,
  type CircleChatStatementV1,
  type PresenceStateV1,
  type SpaceManifestV1,
  type SpaceUpdateSignalV1,
} from '../src/index.js';

describe('@research/shared-types', () => {
  describe('Result helpers', () => {
    it('maps ok results and unwraps fallbacks', () => {
      const res = ok(21);
      const doubled = mapResult(res, (n) => n * 2);
      expect(doubled).toEqual({ ok: true, value: 42 });
      expect(unwrapOr(doubled, 0)).toBe(42);
    });
  });

  describe('Statement Store 512-byte guard (Invariant 3)', () => {
    it('accepts a payload of exactly 512 bytes', () => {
      // {"pad":"..."} -> 10 bytes overhead + 502 'a' chars = 512 bytes
      const payload = { pad: 'a'.repeat(502) };
      expect(getUtf8ByteLength(payload)).toBe(STATEMENT_MAX_BYTES);
      const res = assertStatementSize(payload);
      expect(res).toEqual({ ok: true, value: 512 });
    });

    it('rejects a payload of 513 bytes with PAYLOAD_TOO_LARGE', () => {
      const payload = { pad: 'a'.repeat(503) };
      expect(getUtf8ByteLength(payload)).toBe(513);
      const res = assertStatementSize(payload);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('PAYLOAD_TOO_LARGE');
      }
    });

    it('validates realistic PresenceStateV1, SpaceUpdateSignalV1, and CircleChatStatementV1', () => {
      const presence: PresenceStateV1 = {
        v: 1,
        s: 'reading',
        r: 'Thinking, Fast and Slow',
        ts: 1763347200000,
      };
      const signal: SpaceUpdateSignalV1 = {
        v: 1,
        dot: 'alice.yourapp.dot',
        cid: 'ar://tx_9876543210abcdef',
        tags: ['cognitive-science', 'philosophy', 'polkadot'],
        ts: 1763347200000,
      };
      const chat: CircleChatStatementV1 = {
        v: 1,
        id: 'msg_01JCH9A2',
        text: 'Has anyone finished Chapter 4 yet? The framing effect examples are great.',
        ts: 1763347205000,
      };

      expect(assertStatementSize(presence).ok).toBe(true);
      expect(assertStatementSize(signal).ok).toBe(true);
      expect(assertStatementSize(chat).ok).toBe(true);
    });
  });

  describe('ExternalRequest Gateway Whitelist Guard (Invariant 2)', () => {
    it('allows whitelisted HTTPS gateways and canonical URIs', () => {
      const validUrls = [
        'https://arweave.net/tx_12345',
        'https://g8way.arweave.net/tx_12345',
        'https://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi.ipfs.w3s.link/space-manifest.json',
        'https://my-space.mypinata.cloud/ipfs/QmHash',
        'https://pub-987654321.r2.dev/books/notes.json',
        'ar://tx_12345',
        'ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi',
        'r2://user-bucket/article-1.json',
      ];

      for (const u of validUrls) {
        const res = validateExternalGatewayUrl(u);
        expect(res.ok, `Expected ${u} to be allowed`).toBe(true);
      }
    });

    it('rejects non-whitelisted domains and non-HTTPS URLs with UNAUTHORIZED_GATEWAY', () => {
      const invalidUrls = [
        'https://alice-home-nas.local/video.mp4',
        'https://evil.example.com/arweave.net/fake',
        'http://arweave.net/insecure-http',
        'https://r2.dev/missing-subdomain',
        'ftp://files.mypinata.cloud/test',
        '',
      ];

      for (const u of invalidUrls) {
        const res = validateExternalGatewayUrl(u);
        expect(res.ok, `Expected ${u} to be rejected`).toBe(false);
        if (!res.ok) {
          expect(res.error.code).toBe('UNAUTHORIZED_GATEWAY');
        }
      }
    });
  });

  describe('Schema Validators', () => {
    const validManifest: SpaceManifestV1 = {
      schemaVersion: 1,
      dotName: 'alice.yourapp.dot',
      ownerAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      personhoodVerified: true,
      personhoodContextAlias: '0x1234abcd',
      profile: {
        displayName: 'Alice',
        bio: 'Curating systems thinking & decentralized tech notes.',
        theme: 'serif-light',
        interests: ['systems', 'cryptography', 'philosophy'],
        readingNow: ['The Sovereign Individual'],
      },
      storageConfig: {
        primaryDriver: 'arweave',
        publicGatewayPrefix: 'https://arweave.net/',
      },
      items: [
        {
          id: 'art_1',
          type: 'article',
          title: 'Why Local-First Matters in the AI Era',
          summary: 'Exploring how personal AI agents and verifiable human circles reshape social networks.',
          tags: ['local-first', 'ai-agents'],
          contentHash: 'sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          contentUri: 'https://arweave.net/art_1_tx',
          visibility: 'public',
          createdAt: 1763340000000,
          updatedAt: 1763340000000,
        },
      ],
      circles: [
        {
          circleId: 'circle_readers_1',
          name: 'Deep Readers Club',
          role: 'owner',
          joinedAt: 1763340000000,
        },
      ],
      updatedAt: 1763347200000,
      signature: '0xdeadbeef',
    };

    it('validates a well-formed SpaceManifestV1', () => {
      const res = validateSpaceManifestV1(validManifest);
      expect(res.ok).toBe(true);
    });

    it('accepts a SpaceManifestV1 on a compliant custom public HTTPS domain (ADR-006)', () => {
      const customManifest = {
        ...validManifest,
        storageConfig: {
          primaryDriver: 'r2' as const,
          publicGatewayPrefix: 'https://media.alice-study.com/',
        },
        items: [
          {
            ...validManifest.items[0]!,
            contentUri: 'https://media.alice-study.com/articles/art_1.json',
          },
        ],
      };
      expect(validateStorageUrlOrCanonicalUri('https://media.alice-study.com/').ok).toBe(true);
      expect(validateStorageUrlOrCanonicalUri('ipfs://bafybeigdyrzt5sfp7udm7').ok).toBe(true);
      const res = validateSpaceManifestV1(customManifest);
      expect(res.ok).toBe(true);
    });

    it('rejects a SpaceManifestV1 with unsafe HTTP, private SSRF, port, or credential gateway URLs', () => {
      const unsafeUrls = [
        'http://media.alice-study.com/',
        'https://127.0.0.1/',
        'https://192.168.1.10/',
        'https://mybox.local/',
        'https://media.alice-study.com:8443/',
        'https://user:pass@media.alice-study.com/',
      ];
      for (const badUrl of unsafeUrls) {
        const tamperedPrefix = {
          ...validManifest,
          storageConfig: {
            primaryDriver: 'r2' as const,
            publicGatewayPrefix: badUrl,
          },
        };
        const resPrefix = validateSpaceManifestV1(tamperedPrefix);
        expect(resPrefix.ok, `Expected prefix ${badUrl} to be rejected`).toBe(false);
        if (!resPrefix.ok) expect(resPrefix.error.code).toBe('INVALID_SCHEMA');

        const tamperedItem = {
          ...validManifest,
          items: [{ ...validManifest.items[0]!, contentUri: `${badUrl}art_1.json` }],
        };
        const resItem = validateSpaceManifestV1(tamperedItem);
        expect(resItem.ok, `Expected contentUri ${badUrl} to be rejected`).toBe(false);
      }
    });

    it('validates ArticleDocumentV1 and BookNoteDocumentV1', () => {
      const articleRes = validateArticleDocumentV1({
        schemaVersion: 1,
        id: 'art_1',
        authorDotName: 'alice.yourapp.dot',
        authorAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
        title: 'Notes on Polkadot Products',
        tags: ['polkadot'],
        markdownBody: '# Hello World',
        createdAt: 1763340000000,
        updatedAt: 1763340000000,
      });
      expect(articleRes.ok).toBe(true);

      const bookRes = validateBookNoteDocumentV1({
        schemaVersion: 1,
        id: 'book_1',
        authorDotName: 'alice.yourapp.dot',
        authorAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
        bookIdentifier: 'ISBN:9780374533557',
        bookTitle: 'Thinking, Fast and Slow',
        bookAuthor: 'Daniel Kahneman',
        rating: 5,
        highlights: [{ quote: 'Nothing in life is as important as you think it is, while you are thinking about it.' }],
        markdownReview: 'Essential reading on System 1 vs System 2.',
        tags: ['psychology'],
        createdAt: 1763340000000,
        updatedAt: 1763340000000,
      });
      expect(bookRes.ok).toBe(true);
    });
  });

  describe('Redacted FlightRecorder Diagnostics (EC-09)', () => {
    it('redacts tokens, JWTs, secrets, and query params while capping ring buffer size', async () => {
      const rec = new FlightRecorder(20);
      for (let i = 0; i < 25; i++) {
        rec.record({
          action: `op.${i}`,
          ok: true,
          message: `Bearer cfut_super_secret_token_1234567890abcdef at https://script.google.com/exec?token=abc123&id=file9`,
          meta: {
            apiToken: 'cfut_raw_secret_value_1234567890',
            r2SecretAccessKey: 'deadbeef'.repeat(8),
            jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.signature',
            safeField: 'pub-123.r2.dev',
          },
        });
      }
      expect(rec.getEvents().length).toBe(20);
      const snap = rec.exportSnapshot({ authorizationToken: 'should-redact', mode: 'byos' });
      const dumped = JSON.stringify(snap);
      expect(dumped).not.toContain('cfut_');
      expect(dumped).not.toContain('deadbeef');
      expect(dumped).not.toContain('eyJhbGci');
      expect(dumped).not.toContain('abc123');
      expect(dumped).not.toContain('should-redact');
      expect(dumped).toContain('pub-123.r2.dev');
      expect(redactSensitiveValue('https://x.com?key=secret99')).toBe('https://x.com?key=[REDACTED]');
    });
  });
});
