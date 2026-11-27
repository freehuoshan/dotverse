import { describe, expect, it } from 'vitest';
import {
  DotnsBindingService,
  HostSdkAdapter,
  MockHostAdapter,
  SHARED_TEMPLATE_CID,
  computeInterestsBloom,
  computeNamehash,
  createProductAdapter,
  decodeDotnsContenthash,
  encodeDotnsContenthash,
  matchesInterestsBloom,
  validateStandaloneDotLabel,
} from '../src/index.js';
import type { PresenceStateV1, SpaceUpdateSignalV1 } from '@research/shared-types';

describe('@research/sdk-adapter', () => {
  describe('DotNS namehash, contenthash & Bloom filter utilities', () => {
    it('computes deterministic hierarchical namehash and rejects invalid names', () => {
      const n1 = computeNamehash('alice.yourapp.dot');
      const n2 = computeNamehash('ALICE.YOURAPP.DOT');
      expect(n1.ok).toBe(true);
      expect(n1).toEqual(n2);

      const bad = computeNamehash('alice.com');
      expect(bad.ok).toBe(false);
    });

    it('encodes and decodes 0xe301 DotNS contenthash round-trip', () => {
      const encoded = encodeDotnsContenthash(SHARED_TEMPLATE_CID);
      expect(encoded.ok).toBe(true);
      if (encoded.ok) {
        expect(encoded.value.startsWith('0xe301')).toBe(true);
        const decoded = decodeDotnsContenthash(encoded.value);
        expect(decoded).toEqual({ ok: true, value: SHARED_TEMPLATE_CID });
      }
    });

    it('computes interest Bloom filters and matches member tags', () => {
      const bloom = computeInterestsBloom(['Philosophy', 'Polkadot', 'Local-First']);
      expect(matchesInterestsBloom(bloom, 'philosophy')).toBe(true);
      expect(matchesInterestsBloom(bloom, 'polkadot')).toBe(true);
      expect(matchesInterestsBloom(bloom, 'local-first')).toBe(true);
    });

    it('enforces DotNS PopRules standalone label length and trailing digit rules', () => {
      const reserved = validateStandaloneDotLabel('alice.dot');
      expect(reserved.ok).toBe(false);
      const badDigits = validateStandaloneDotLabel('alicespace7.dot');
      expect(badDigits.ok).toBe(false);
      const validOpen = validateStandaloneDotLabel('alicespace30.dot');
      expect(validOpen).toEqual({ ok: true, value: 'alicespace30' });
    });
  });

  describe('MockHostAdapter & StatementStore 512B + ChannelStore', () => {
    it('connects account, stores local KV JSON, and enforces 512B cap on Statement Store', async () => {
      const adapter = createProductAdapter({ mode: 'mock' });
      const conn = await adapter.connectAccount();
      expect(conn.ok).toBe(true);

      await adapter.localKv.setJSON('draft:1', { title: 'Test Draft' });
      const loaded = await adapter.localKv.getJSON<{ title: string }>('draft:1');
      expect(loaded).toEqual({ ok: true, value: { title: 'Test Draft' } });

      // ChannelStore Last-Write-Wins presence
      const changes: PresenceStateV1[] = [];
      const sub = adapter.statementStore.onChannelChange<PresenceStateV1>(
        'global-presence',
        (_key, val) => changes.push(val)
      );

      const pState: PresenceStateV1 = {
        v: 1,
        s: 'reading',
        r: 'The Network State',
        ts: Date.now(),
      };
      const writeRes = await adapter.statementStore.writeChannel(
        'global-presence',
        'presence/alice',
        pState
      );
      expect(writeRes.ok).toBe(true);
      expect(changes).toHaveLength(1);
      expect(
        adapter.statementStore.readChannel<PresenceStateV1>(
          'global-presence',
          'presence/alice'
        )
      ).toEqual({ ok: true, value: pState });

      // Oversized payload > 512 bytes must be rejected
      const hugeRes = await adapter.statementStore.publish('circle:1', {
        text: 'x'.repeat(600),
      });
      expect(hugeRes.ok).toBe(false);
      if (!hugeRes.ok) {
        expect(hugeRes.error.code).toBe('PAYLOAD_TOO_LARGE');
      }

      sub.unsubscribe();
    });

    it('enforces People Chain Proof of Personhood (PoP) on gated circles', async () => {
      const adapter = new MockHostAdapter(false);
      await adapter.connectAccount();
      await adapter.setPersonhoodVerified(false);

      const denied = await adapter.chain.createCircle({
        name: 'Verified Humans Only',
        topicTag: 'books',
        requirePoP: true,
        maxMembers: 30,
      });
      expect(denied.ok).toBe(false);
      if (!denied.ok) {
        expect(denied.error.code).toBe('POP_REQUIRED');
      }

      await adapter.setPersonhoodVerified(true);
      const allowed = await adapter.chain.createCircle({
        name: 'Verified Humans Only',
        topicTag: 'books',
        requirePoP: true,
        maxMembers: 30,
      });
      expect(allowed.ok).toBe(true);
    });
  });

  describe('DotnsBindingService end-to-end subname binding, snapshot publish, and .dot upgrade', () => {
    it('binds alice.yourapp.dot to SHARED_TEMPLATE_CID, broadcasts gossip, and upgrades to alice.dot', async () => {
      const adapter = new MockHostAdapter(false);
      await adapter.connectAccount();
      const service = new DotnsBindingService(adapter);

      const gossips: SpaceUpdateSignalV1[] = [];
      adapter.statementStore.subscribe<SpaceUpdateSignalV1>(
        'discovery-feed',
        (payload) => gossips.push(payload)
      );

      // 1. Bind subname alice.yourapp.dot
      const bindRes = await service.bindSubnameSpace({
        parentDomain: 'yourapp.dot',
        subLabel: 'alice',
        manifestUri: 'https://arweave.net/alice_manifest_v1',
        interests: ['philosophy', 'cryptography'],
      });
      expect(bindRes.ok).toBe(true);

      // Verify contenthash points to SHARED_TEMPLATE_CID
      const subNode = computeNamehash('alice.yourapp.dot');
      expect(subNode.ok).toBe(true);
      if (subNode.ok) {
        const ch = await adapter.chain.getContenthash(subNode.value);
        expect(ch.ok && ch.value !== null).toBe(true);
        if (ch.ok && ch.value) {
          expect(decodeDotnsContenthash(ch.value)).toEqual({
            ok: true,
            value: SHARED_TEMPLATE_CID,
          });
        }
      }

      // 2. Publish snapshot & broadcast discovery signal
      const pubRes = await service.publishSpaceSnapshot({
        dotName: 'alice.yourapp.dot',
        manifestUri: 'https://arweave.net/alice_manifest_v2',
        interests: ['philosophy', 'cryptography', 'ai-agents'],
        gossipTags: ['philosophy', 'ai-agents'],
      });
      expect(pubRes.ok).toBe(true);
      expect(gossips).toHaveLength(1);
      expect(gossips[0]?.cid).toBe('https://arweave.net/alice_manifest_v2');

      // 3. Upgrade to standalone alice.dot
      const upgRes = await service.upgradeToStandaloneDot({
        oldSubname: 'alice.yourapp.dot',
        newDotName: 'alice.dot',
        newManifestUri: 'https://arweave.net/alice_manifest_v3',
        interests: ['philosophy', 'cryptography', 'ai-agents'],
      });
      expect(upgRes.ok).toBe(true);
      if (upgRes.ok) {
        expect(upgRes.value.dotName).toBe('alice.dot');
      }
    });

    it('returns HOST_UNAVAILABLE when HostSdkAdapter is used without a Host container', async () => {
      const hostAdapter = new HostSdkAdapter(null);
      expect(hostAdapter.isInsideHostContainer()).toBe(false);
      const res = await hostAdapter.connectAccount();
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('HOST_UNAVAILABLE');
      }
    });

    it('encodes V1 HostCreateTransactionRequest wire frames (both v0.29 contacts and v0.21 legacy) for Polkadot Desktop Dev compatibility', async () => {
      const { encodeV1CreateTransactionFrame, decodeV1CreateTransactionResponse } = await import(
        '../src/index.js'
      );
      const { decodeWireMessage, scale: S, HostCreateTransactionResponse } = await import(
        '@parity/truapi'
      );
      const txInput = {
        genesisHash: `0x${'11'.repeat(32)}` as `0x${string}`,
        callData: '0xdeadbeef' as `0x${string}`,
        extensions: [{ id: 'CheckNonce', extra: '0x00' as `0x${string}`, additionalSigned: '0x' as `0x${string}` }],
        txExtVersion: 0,
      };
      const frameV29 = encodeV1CreateTransactionFrame('v1tx:1', 'dotversehub30.dot', txInput, true);
      const frameV21 = encodeV1CreateTransactionFrame('v1tx:1', 'dotversehub30.dot', txInput, false);
      expect(frameV29.length).toBe(frameV21.length + 1); // +1 byte for SCALE empty contacts vector 0x00!
      expect(frameV29[frameV29.length - 1]).toBe(0);

      const parsed = decodeWireMessage(frameV29);
      expect(parsed.isOk()).toBe(true);
      if (parsed.isOk()) {
        expect(parsed.value.requestId).toBe('v1tx:1');
        expect(parsed.value.payload.traitId).toBe(13);
        expect(parsed.value.payload.methodId).toBe(0);
        expect(parsed.value.payload.value[0]).toBe(0); // Variant 0 = V1!
      }
      const v1RespCodec = S.Result(
        S.indexedTaggedUnion({ V1: [0, HostCreateTransactionResponse] }),
        S.CallError(S._void)
      );
      const respBytes = v1RespCodec.enc({
        success: true,
        value: { tag: 'V1', value: { transaction: '0xabcd1234' } },
      });
      expect(decodeV1CreateTransactionResponse(respBytes, 'v1-contacts')).toBe('0xabcd1234');
      expect(decodeV1CreateTransactionResponse(respBytes, 'v1-legacy')).toBe('0xabcd1234');
    });

    it('derives RFC-0024 productContext aliases, People Chain standing, and dynamic circle member X25519 public keys (M2 F-07/F-08/F-11)', async () => {
      const {
        DEVNET_TEST_ACCOUNTS,
        deriveRfc0024ProductAlias,
        resolvePeopleChainStanding,
      } = await import('../src/index.js');

      const aliasHub = deriveRfc0024ProductAlias(DEVNET_TEST_ACCOUNTS[0].address, 'dotversehub30.dot');
      const aliasOther = deriveRfc0024ProductAlias(DEVNET_TEST_ACCOUNTS[0].address, 'otherapp.dot');
      expect(aliasHub).toMatch(/^0x[0-9a-f]{32}$/);
      expect(aliasHub).not.toBe(aliasOther);

      const aliceStanding = await resolvePeopleChainStanding(DEVNET_TEST_ACCOUNTS[0].address);
      const daveStanding = await resolvePeopleChainStanding(DEVNET_TEST_ACCOUNTS[3].address);
      expect(aliceStanding.popVerified).toBe(true);
      expect(daveStanding.popVerified).toBe(false);
      expect(daveStanding.popStanding).toBe('NotEnrolled');

      const adapter = new MockHostAdapter(true);
      await adapter.connectAccount();
      const keyMat = await adapter.getEncryptionKeyMaterial();
      expect(keyMat.ok).toBe(true);
      if (!keyMat.ok) return;
      expect(keyMat.value.publicKeyHex).toHaveLength(64);
      expect(keyMat.value.privateKeyHex).toMatch(/^0x[0-9a-f]{64}$/);

      const created = await adapter.chain.createCircle({
        name: 'Cryptographic Reading Group',
        topicTag: 'cryptography',
        requirePoP: true,
        maxMembers: 20,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const members = await adapter.chain.getCircleMembers(created.value.circleId);
      expect(members.ok).toBe(true);
      if (members.ok) {
        expect(members.value.some((m) => m.x25519PublicKeyHex === keyMat.value.publicKeyHex)).toBe(true);
      }

      const { isSameAccountAddress } = await import('../src/index.js');
      const { h160ToSs58, ss58ToH160 } = await import('@parity/product-sdk-address');
      const nativeSs58 = '5Cogp4Y3uXGZD6XaTpCn1C5fnr2X5AbKtLrvEKM9ASnjUp4u';
      const mappedFromRevive = h160ToSs58(ss58ToH160(nativeSs58), 42);
      expect(mappedFromRevive).not.toBe(nativeSs58);
      expect(isSameAccountAddress(mappedFromRevive, nativeSs58)).toBe(true);
      expect(isSameAccountAddress(DEVNET_TEST_ACCOUNTS[0].address, nativeSs58)).toBe(false);
    });

    it('paginates SpaceRegistry listSpaces & listCircles beyond the 50-record boundary', async () => {
      const { HostChainAdapter } = await import('../src/host-chain-adapter.js');
      const { ok } = await import('@research/shared-types');
      const ownerH160 = '0x5F5D5354de3C71042d7a6AE44bFbd19Caef6610A' as `0x${string}`;
      const makeRawSpace = (i: number) => ({
        owner: ownerH160,
        dotNode: `0x${i.toString(16).padStart(64, '0')}` as `0x${string}`,
        dotName: i === 52 ? 'jon2343.dotversehub30.dot' : `space${i}.dotversehub30.dot`,
        manifestUri: `https://pub-demo.r2.dev/space${i}.json`,
        interestsBloom: `0x${'00'.repeat(32)}` as `0x${string}`,
        popVerified: true,
        updatedAt: BigInt(1795000000 + i),
      });
      const makeRawCircle = (i: number) => ({
        circleId: `0x${i.toString(16).padStart(64, '0')}` as `0x${string}`,
        creator: ownerH160,
        name: `Circle ${i}`,
        topicTag: 'books',
        requirePoP: false,
        maxMembers: 20,
        memberCount: 1,
        createdAt: BigInt(1795000000 + i),
      });
      const allSpaces = Array.from({ length: 65 }, (_, i) => makeRawSpace(i));
      const allCircles = Array.from({ length: 55 }, (_, i) => makeRawCircle(i));
      const seenSpaceOffsets: bigint[] = [];
      const fakeRevive = {
        queryContract: async (_addr: string, _abi: unknown, fn: string, args: readonly unknown[]) => {
          const offset = Number(args[0] as bigint);
          const limit = Number(args[1] as bigint);
          if (fn === 'listSpaces') {
            seenSpaceOffsets.push(args[0] as bigint);
            return ok(allSpaces.slice(offset, offset + limit));
          }
          if (fn === 'listCircles') return ok(allCircles.slice(offset, offset + limit));
          return ok([]);
        },
      };
      const chain = new HostChainAdapter(fakeRevive as never, {
        getSession: () => null,
        getTxSigner: async () => null,
      });
      const spacesRes = await chain.listSpaceRecords();
      expect(spacesRes.ok).toBe(true);
      if (spacesRes.ok) {
        expect(spacesRes.value).toHaveLength(65);
        expect(spacesRes.value.some((s) => s.dotName === 'jon2343.dotversehub30.dot')).toBe(true);
      }
      expect(seenSpaceOffsets).toEqual([0n, 50n]);
      const circlesRes = await chain.listCircles();
      expect(circlesRes.ok).toBe(true);
      if (circlesRes.ok) expect(circlesRes.value).toHaveLength(55);
    });

    it('preserves pendingBlobs when submitBatchedCalls fails and clears them only after success', async () => {
      const { HostChainAdapter } = await import('../src/host-chain-adapter.js');
      const { appErr, ok } = await import('@research/shared-types');
      let attempt = 0;
      const submittedCallCounts: number[] = [];
      const fakeRevive = {
        submitBatchedCalls: async (calls: readonly unknown[]) => {
          attempt += 1;
          submittedCallCounts.push(calls.length);
          if (attempt === 1) return appErr('CONTRACT_CALL_FAILED', 'Transaction timed out');
          return ok({ txHash: '0x1234', ok: true, block: { hash: '0x', number: 1, index: 0 }, events: [] });
        },
      };
      const chain = new HostChainAdapter(fakeRevive as never, {
        getSession: () => ({
          address: '5Cogp4Y3uXGZD6XaTpCn1C5fnr2X5AbKtLrvEKM9ASnjUp4u',
          displayName: 'Jon', popVerified: true, contextAlias: '0x00', x25519PublicKeyHex: '00'.repeat(32),
        }),
        getTxSigner: async () => ({} as never),
      });
      await chain.putContentBlob('https://pub-demo.r2.dev/a.json', '{"hello":1}');
      const first = await chain.updateSpacePointer({
        dotNode: `0x${'11'.repeat(32)}`, dotName: 'jon2343.dotversehub30.dot',
        manifestUri: 'https://pub-demo.r2.dev/a.json', interestsBloom: `0x${'00'.repeat(32)}`,
      });
      expect(first.ok).toBe(false);
      const second = await chain.updateSpacePointer({
        dotNode: `0x${'11'.repeat(32)}`, dotName: 'jon2343.dotversehub30.dot',
        manifestUri: 'https://pub-demo.r2.dev/a.json', interestsBloom: `0x${'00'.repeat(32)}`,
      });
      expect(second.ok).toBe(true);
      const third = await chain.updateSpacePointer({
        dotNode: `0x${'11'.repeat(32)}`, dotName: 'jon2343.dotversehub30.dot',
        manifestUri: 'https://pub-demo.r2.dev/a.json', interestsBloom: `0x${'00'.repeat(32)}`,
      });
      expect(third.ok).toBe(true);
      expect(submittedCallCounts).toEqual([2, 2, 1]);
    });

    it('normalizes app.<domain> to canonical root .dot productId so Desktop 0.1.5 signing matches derived account (v2.1.3)', async () => {
      const { toCanonicalProductId } = await import('../src/index.js');
      expect(toCanonicalProductId('app.dotversehub30.dot')).toBe('dotversehub30.dot');
      expect(toCanonicalProductId('APP.DotVerseHub30.dot')).toBe('dotversehub30.dot');
      expect(toCanonicalProductId('dotversehub30.dot')).toBe('dotversehub30.dot');
      expect(toCanonicalProductId('dotversehub30')).toBe('dotversehub30.dot');
    });
  });
});
