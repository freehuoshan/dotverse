import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockHostAdapter } from '@research/sdk-adapter';
import {
  ONCHAIN_TRIAL_BLOB_MAX_BYTES,
  type ArticleDocumentV1,
  type BookNoteDocumentV1,
} from '@research/shared-types';
import {
  LocalFirstSyncEngine,
  WhitelistedGatewayDriver,
  createArweaveDriver,
  createGoogleDriveDriver,
  createR2Driver,
  createIpfsDriver,
  decryptFromCircle,
  deriveX25519PublicKeyFromPrivate,
  encryptForCircle,
  publishVideoPostToSpace,
} from '../src/index.js';

describe('@research/storage-drivers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  describe('CircleCrypto (X25519-AES-256-GCM E2EE)', () => {
    it('encrypts for authorized circle members and rejects unauthorized keys', async () => {
      const alicePriv = '0x1111111111111111111111111111111111111111111111111111111111111111';
      const bobPriv = '0x2222222222222222222222222222222222222222222222222222222222222222';
      const malloryPriv = '0x9999999999999999999999999999999999999999999999999999999999999999';

      const alicePub = deriveX25519PublicKeyFromPrivate(alicePriv);
      const bobPub = deriveX25519PublicKeyFromPrivate(bobPriv);

      const secretNote = JSON.stringify({
        title: 'Private Circle Chapter 5 Notes',
        body: 'Only verified members of circle_readers_1 can read this.',
      });

      const encRes = await encryptForCircle({
        circleId: 'circle_readers_1',
        plaintext: secretNote,
        senderPrivateKeyHex: alicePriv,
        recipients: [
          { address: '5Alice', x25519PubKeyHex: alicePub },
          { address: '5Bob', x25519PubKeyHex: bobPub },
        ],
      });
      expect(encRes.ok).toBe(true);
      if (!encRes.ok) return;

      // Bob can decrypt
      const bobDec = await decryptFromCircle({
        envelope: encRes.value,
        recipientAddress: '5Bob',
        recipientPrivateKeyHex: bobPriv,
      });
      expect(bobDec).toEqual({ ok: true, value: secretNote });

      // Mallory (wrong private key / not in circle) fails with DECRYPTION_FAILED
      const malloryDec = await decryptFromCircle({
        envelope: encRes.value,
        recipientAddress: '5Bob',
        recipientPrivateKeyHex: malloryPriv,
      });
      expect(malloryDec.ok).toBe(false);
      if (!malloryDec.ok) {
        expect(malloryDec.error.code).toBe('DECRYPTION_FAILED');
      }
    });
  });

  describe('WhitelistedGatewayDriver (ExternalRequest Invariant 2)', () => {
    it('blocks uploads and fetches to non-whitelisted gateway prefixes', async () => {
      const badDriver = new WhitelistedGatewayDriver(
        'r2',
        'https://my-private-unlisted-nas.org/'
      );
      const putRes = await badDriver.putJson('test.json', { hello: 'world' });
      expect(putRes.ok).toBe(false);
      if (!putRes.ok) {
        expect(putRes.error.code).toBe('UNAUTHORIZED_GATEWAY');
      }

      const goodDriver = createArweaveDriver();
      const badFetch = await goodDriver.getJson('https://evil.com/data.json');
      expect(badFetch.ok).toBe(false);
      if (!badFetch.ok) {
        expect(badFetch.error.code).toBe('UNAUTHORIZED_GATEWAY');
      }
    });
  });

  describe('LocalFirstSyncEngine end-to-end authoring & manifest publishing', () => {
    it('saves drafts locally, publishes public articles & circle-encrypted book notes, and exports local backup', async () => {
      const adapter = new MockHostAdapter(true);
      const sessionRes = await adapter.connectAccount();
      expect(sessionRes.ok).toBe(true);
      if (!sessionRes.ok) return;

      const arweaveDriver = createArweaveDriver();
      const engine = new LocalFirstSyncEngine(adapter, arweaveDriver);

      const initRes = await engine.initOrUpdateSpaceManifest({
        dotName: 'alice.yourapp.dot',
        profile: {
          displayName: 'Alice',
          bio: 'Independent researcher & book curator',
          theme: 'serif-light',
          interests: ['philosophy', 'polkadot', 'local-first'],
          readingNow: ['Antifragile'],
        },
        storageConfig: {
          primaryDriver: 'arweave',
          publicGatewayPrefix: 'https://arweave.net/',
        },
      });
      expect(initRes.ok).toBe(true);

      const article: ArticleDocumentV1 = {
        schemaVersion: 1,
        id: 'art_local_1',
        authorDotName: 'alice.yourapp.dot',
        authorAddress: sessionRes.value.address,
        title: 'Local-First Knowledge Curation on Polkadot',
        tags: ['polkadot', 'local-first'],
        markdownBody: 'Full Markdown content stored on Arweave without 14-day Bulletin renewal.',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const pubArtRes = await engine.publishArticle({
        article,
        summary: 'Why user-owned manifests beat algorithmic feeds.',
        visibility: 'public',
      });
      expect(pubArtRes.ok).toBe(true);
      if (!pubArtRes.ok) return;

      // Verify manifest on Arweave contains the published article
      const fetchedManifest = await arweaveDriver.getJson(pubArtRes.value.manifestUri);
      expect(fetchedManifest.ok).toBe(true);

      // Publish a circle-encrypted book note
      const privKey = '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
      const pubKey = deriveX25519PublicKeyFromPrivate(privKey);
      const bookNote: BookNoteDocumentV1 = {
        schemaVersion: 1,
        id: 'bn_circle_1',
        authorDotName: 'alice.yourapp.dot',
        authorAddress: sessionRes.value.address,
        bookIdentifier: 'ISBN:9780812979688',
        bookTitle: 'Antifragile',
        bookAuthor: 'Nassim Nicholas Taleb',
        rating: 5,
        highlights: [{ quote: 'Wind extinguishes a candle and energizes fire.' }],
        markdownReview: 'Shared privately with our reading circle.',
        tags: ['philosophy'],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const pubBookRes = await engine.publishBookNote({
        bookNote,
        visibility: 'circle',
        circleId: '0xcircle_readers01',
        senderPrivateKeyHex: privKey,
        circleRecipients: [
          { address: sessionRes.value.address, x25519PubKeyHex: pubKey },
        ],
      });
      expect(pubBookRes.ok).toBe(true);

      const backupRes = await engine.exportLocalBackup();
      expect(backupRes.ok).toBe(true);
      if (backupRes.ok) {
        expect(backupRes.value.articles).toHaveLength(1);
        expect(backupRes.value.bookNotes).toHaveLength(1);
        expect(backupRes.value.manifest?.items).toHaveLength(2);
      }
    });
  });

  describe('User-Owned BYOS Storage, 8KB Trial Cap, Account Isolation & One-Click Migration', () => {
    it('enforces 8KB trial cap and blocks binary media uploads when BYOS is not configured', async () => {
      const adapter = new MockHostAdapter(true);
      await adapter.connectAccount();
      const trialDriver = createR2Driver('https://pub-demo.r2.dev/', {
        onChainMirror: adapter.chain,
      });

      const oversized = { text: 'A'.repeat(ONCHAIN_TRIAL_BLOB_MAX_BYTES + 256) };
      const bigRes = await trialDriver.putJson('too-big.json', oversized);
      expect(bigRes.ok).toBe(false);
      if (!bigRes.ok) {
        expect(bigRes.error.code).toBe('PAYLOAD_TOO_LARGE');
      }

      const binRes = await trialDriver.putBlob('photo.png', new Uint8Array([137, 80, 78, 71]), 'image/png');
      expect(binRes.ok).toBe(false);
      if (!binRes.ok) {
        expect(binRes.error.code).toBe('STORAGE_UPLOAD_FAILED');
      }
    });

    it('uploads JSON & binary media via real BYOS HTTP (zero chain blobs), isolates accounts, and migrates R2 -> Pinata IPFS', async () => {
      const remoteStore = new Map<string, { body: string | Uint8Array; contentType: string }>();
      const deletedUrls: string[] = [];
      let ipfsSeq = 0;
      vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (method === 'DELETE') {
          deletedUrls.push(url);
          if (url.startsWith('https://api.pinata.cloud/pinning/unpin/')) {
            const cid = url.slice('https://api.pinata.cloud/pinning/unpin/'.length);
            remoteStore.delete(`https://gateway.pinata.cloud/ipfs/${cid}`);
            return new Response('OK', { status: 200 });
          }
          if (url.startsWith('https://my-r2-upload.workers.dev/')) {
            const path = url.slice('https://my-r2-upload.workers.dev/'.length);
            remoteStore.delete(`https://pub-user.r2.dev/${path}`);
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
        }
        if (method === 'PUT' && url.startsWith('https://my-r2-upload.workers.dev/')) {
          const path = url.slice('https://my-r2-upload.workers.dev/'.length);
          const publicUrl = `https://pub-user.r2.dev/${path}`;
          const ct = (init?.headers as Record<string, string>)?.['Content-Type'] ?? 'application/octet-stream';
          const body = typeof init?.body === 'string' ? init.body : new Uint8Array(init?.body as Uint8Array);
          remoteStore.set(publicUrl, { body, contentType: ct });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === 'POST' && url === 'https://api.pinata.cloud/pinning/pinJSONToIPFS') {
          ipfsSeq += 1;
          const cid = `bafybeimigrated00000000000000000000000000000000000000000${ipfsSeq}`;
          const parsed = JSON.parse(String(init?.body)) as { pinataContent: unknown };
          remoteStore.set(`https://gateway.pinata.cloud/ipfs/${cid}`, {
            body: JSON.stringify(parsed.pinataContent),
            contentType: 'application/json',
          });
          return new Response(JSON.stringify({ IpfsHash: cid }), { status: 200 });
        }
        if (method === 'GET' && remoteStore.has(url)) {
          const stored = remoteStore.get(url)!;
          return new Response(stored.body as BodyInit, {
            status: 200,
            headers: { 'Content-Type': stored.contentType },
          });
        }
        return new Response('Not Found', { status: 404 });
      });

      const adapter = new MockHostAdapter(true);
      const alice = await adapter.connectAccount();
      expect(alice.ok).toBe(true);
      if (!alice.ok) return;

      const putBlobSpy = vi.spyOn(adapter.chain, 'putContentBlob');
      const r2Driver = createR2Driver('https://pub-user.r2.dev/', {
        enableNetworkHttp: true,
        uploadEndpoint: 'https://my-r2-upload.workers.dev/',
        authToken: 'r2-secret-token',
        onChainMirror: adapter.chain,
      });
      const engine = new LocalFirstSyncEngine(adapter, r2Driver);

      await engine.initOrUpdateSpaceManifest({
        dotName: 'alice.dot',
        profile: { displayName: 'Alice', bio: 'Own my data', theme: 'serif-light', interests: ['polkadot'] },
        storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://pub-user.r2.dev/' },
      });

      // Upload a PNG attachment directly to R2
      const imgRes = await engine.uploadAttachment('cover.png', 'image/png', new Uint8Array([137, 80, 78, 71, 13, 10]));
      expect(imgRes.ok).toBe(true);
      if (!imgRes.ok) return;
      expect(imgRes.value.uri.startsWith('https://pub-user.r2.dev/')).toBe(true);

      // Publish an article > 8KB directly to R2 with ZERO on-chain blob writes!
      const artRes = await engine.publishArticle({
        article: {
          schemaVersion: 1,
          id: 'art_byos_1',
          authorDotName: 'alice.dot',
          authorAddress: alice.value.address,
          title: 'True User-Owned Storage',
          tags: ['polkadot'],
          markdownBody: `# Owned by Alice\n\n![cover](${imgRes.value.uri})\n\n${'Data '.repeat(2500)}`,
          attachments: [imgRes.value],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        summary: 'Stored 100% in user R2 bucket.',
        visibility: 'public',
      });
      expect(artRes.ok).toBe(true);
      expect(putBlobSpy).not.toHaveBeenCalled();

      // Account isolation: Bob sees empty local manifest, never Alice's
      await adapter.connectAccount('5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty');
      const bobLocal = await engine.getLocalManifest();
      expect(bobLocal.ok && bobLocal.value).toBeNull();

      // Switch back to Alice and migrate ALL content from R2 -> Pinata IPFS!
      await adapter.connectAccount(alice.value.address);
      const pinataDriver = createIpfsDriver('https://gateway.pinata.cloud/ipfs/', {
        enableNetworkHttp: true,
        uploadEndpoint: 'https://api.pinata.cloud/pinning/pinJSONToIPFS',
        authToken: 'pinata-jwt-token',
        onChainMirror: adapter.chain,
      });

      const migRes = await engine.migrateAllContentToDriver(pinataDriver, {
        primaryDriver: 'ipfs',
        publicGatewayPrefix: 'https://gateway.pinata.cloud/ipfs/',
      });
      expect(migRes.ok).toBe(true);
      if (!migRes.ok) return;
      expect(migRes.value.migratedCount).toBe(1);
      expect(migRes.value.manifestUri.startsWith('https://gateway.pinata.cloud/ipfs/')).toBe(true);
      expect(migRes.value.manifest.items[0]?.contentUri.startsWith('https://gateway.pinata.cloud/ipfs/')).toBe(true);
      expect(putBlobSpy).not.toHaveBeenCalled();

      // Export backup -> Delete item (auto-unpins on Pinata!) -> Import backup restores item cleanly
      const backup = await engine.exportLocalBackup();
      expect(backup.ok).toBe(true);
      if (!backup.ok) return;
      const delRes = await engine.deleteContentItem('art_byos_1');
      expect(delRes.ok && delRes.value.manifest.items).toHaveLength(0);
      expect(delRes.ok && (delRes.value.remoteDeletedCount ?? 0)).toBeGreaterThanOrEqual(1);
      expect(deletedUrls.some((u) => u.startsWith('https://api.pinata.cloud/pinning/unpin/'))).toBe(true);

      // Verify R2 DELETE cleanup works on the previously uploaded PNG
      const r2Del = await r2Driver.deleteUri(imgRes.value.uri);
      expect(r2Del.ok && r2Del.value.deleted).toBe(true);
      expect(deletedUrls.some((u) => u.startsWith('https://my-r2-upload.workers.dev/'))).toBe(true);

      const impRes = await engine.importLocalBackup(backup.value);
      expect(impRes.ok && impRes.value.manifest?.items).toHaveLength(1);
    });

    it('supports Google Drive (Apps Script bridge) JSON upload, image upload (lh3 CDN), public GET, and remote Trash delete', async () => {
      const execUrl = 'https://script.google.com/macros/s/AKfycbTestBridge12345/exec';
      const driveFiles = new Map<string, string>();
      const deletedIds: string[] = [];
      let seq = 0;

      vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (method === 'POST' && url === execUrl) {
          const hdrs = (init?.headers ?? {}) as Record<string, string>;
          expect(hdrs['Content-Type']).toBe('text/plain;charset=utf-8');
          expect(hdrs['Authorization']).toBeUndefined();
          const body = JSON.parse(String(init?.body)) as {
            action: string;
            token: string;
            id?: string;
            content?: string;
            mimeType?: string;
          };
          expect(body.token).toBe('gdrive-my-secret');
          if (body.action === 'delete' && body.id) {
            deletedIds.push(body.id);
            driveFiles.delete(body.id);
            return new Response(JSON.stringify({ ok: true, deleted: body.id }), { status: 200 });
          }
          if (body.action === 'putJson' && body.id && driveFiles.has(body.id)) {
            driveFiles.set(body.id, body.content ?? '{}');
            return new Response(
              JSON.stringify({ ok: true, id: body.id, url: `${execUrl}?id=${body.id}`, updated: true }),
              { status: 200 }
            );
          }
          seq += 1;
          const fileId = `GDriveFileId_${seq}_abcdef1234`;
          if (body.action === 'putBlob') {
            return new Response(
              JSON.stringify({ ok: true, id: fileId, url: `https://lh3.googleusercontent.com/d/${fileId}` }),
              { status: 200 }
            );
          }
          driveFiles.set(fileId, body.content ?? '{}');
          return new Response(
            JSON.stringify({ ok: true, id: fileId, url: `${execUrl}?id=${fileId}` }),
            { status: 200 }
          );
        }
        if (method === 'GET' && url.startsWith(`${execUrl}?id=`)) {
          const id = url.slice(`${execUrl}?id=`.length);
          const content = driveFiles.get(id);
          if (content) return new Response(content, { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not Found', { status: 404 });
      });

      const adapter = new MockHostAdapter(true);
      const alice = await adapter.connectAccount();
      expect(alice.ok).toBe(true);
      if (!alice.ok) return;

      const gdrive = createGoogleDriveDriver(execUrl, {
        enableNetworkHttp: true,
        uploadEndpoint: execUrl,
        authorizationToken: 'gdrive-my-secret',
      });
      const engine = new LocalFirstSyncEngine(adapter, gdrive);

      await engine.initOrUpdateSpaceManifest({
        dotName: 'alicegdrive.dot',
        profile: { displayName: 'Alice Drive', bio: 'Google Drive sovereignty', theme: 'serif-light', interests: ['gdrive'] },
        storageConfig: { primaryDriver: 'gdrive', publicGatewayPrefix: execUrl },
      });

      const imgRes = await engine.uploadAttachment('photo.png', 'image/png', new Uint8Array([137, 80, 78, 71]));
      expect(imgRes.ok).toBe(true);
      if (!imgRes.ok) return;
      expect(imgRes.value.uri).toMatch(/^https:\/\/lh3\.googleusercontent\.com\/d\/GDriveFileId_/);

      const pubRes = await engine.publishArticle({
        article: {
          schemaVersion: 1,
          id: 'art_gdrive_1',
          authorDotName: 'alicegdrive.dot',
          authorAddress: alice.value.address,
          title: 'Stored on My Google Drive',
          tags: ['gdrive'],
          markdownBody: `# Google Drive\n\n![img](${imgRes.value.uri})`,
          attachments: [imgRes.value],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        summary: 'Saved directly to personal Google Drive folder.',
        visibility: 'public',
      });
      expect(pubRes.ok).toBe(true);
      if (!pubRes.ok) return;
      expect(pubRes.value.contentUri).toContain(`${execUrl}?id=`);

      const freshReader = createGoogleDriveDriver(execUrl);
      const readRes = await freshReader.getJson<{ title: string }>(pubRes.value.contentUri);
      expect(readRes.ok && readRes.value.title).toBe('Stored on My Google Drive');

      // In-place edit on Google Drive -> reuses SAME fileId & URL, ZERO delete/trash calls, and cache-busted getJson reads updated title!
      const editRes = await engine.publishArticle({
        article: {
          schemaVersion: 1,
          id: 'art_gdrive_1',
          authorDotName: 'alicegdrive.dot',
          authorAddress: alice.value.address,
          title: 'Edited In-Place on Google Drive',
          tags: ['gdrive'],
          markdownBody: `# Edited In-Place\n\n![img](${imgRes.value.uri})`,
          attachments: [imgRes.value],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        summary: 'Updated in-place without creating duplicate files.',
        visibility: 'public',
      });
      expect(editRes.ok).toBe(true);
      if (!editRes.ok) return;
      expect(editRes.value.contentUri).toBe(pubRes.value.contentUri);
      expect(deletedIds).toHaveLength(0);
      const updatedEntry = editRes.value.manifest.items.find((i) => i.id === 'art_gdrive_1')!;
      const readEdited = await freshReader.getJson<{ title: string }>(
        updatedEntry.contentUri,
        updatedEntry.contentHash
      );
      expect(readEdited.ok && readEdited.value.title).toBe('Edited In-Place on Google Drive');

      // Delete article -> auto-trashes BOTH article JSON and exclusive lh3 image in Google Drive!
      const delRes = await engine.deleteContentItem('art_gdrive_1');
      expect(delRes.ok).toBe(true);
      if (delRes.ok) {
        expect(delRes.value.remoteDeletedCount).toBe(2);
      }
      expect(deletedIds).toHaveLength(2);
    });

    it('deletes video JSON, poster PNG, AND video MP4 blob on R2 when deleting a video post', async () => {
      const deletedUrls: string[] = [];
      const mockFetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (method === 'DELETE') {
          deletedUrls.push(url);
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      });
      vi.stubGlobal('fetch', mockFetch);

      const adapter = new MockHostAdapter(true);
      const alice = await adapter.connectAccount();
      expect(alice.ok).toBe(true);
      if (!alice.ok) return;

      const r2Driver = createR2Driver('https://pub-r2cleanup.r2.dev/', {
        enableNetworkHttp: true,
        uploadEndpoint: 'https://r2cleanup.workers.dev/',
        authorizationToken: 'tok-clean',
      });
      const engine = new LocalFirstSyncEngine(adapter, r2Driver);
      await engine.initOrUpdateSpaceManifest({
        dotName: 'r2clean.dotversehub30.dot',
        profile: { displayName: 'Alice', bio: 'Video creator', theme: 'serif-light', interests: ['video'] },
        storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://pub-r2cleanup.r2.dev/' },
      });

      const videoUri = 'https://pub-r2cleanup.r2.dev/media/abc123-clip.mp4';
      const posterUri = 'https://pub-r2cleanup.r2.dev/media/def456-cover.png';
      const pubRes = await publishVideoPostToSpace(engine, {
        video: {
          schemaVersion: 1,
          id: 'vid_r2_clean_1',
          authorDotName: 'r2clean.dotversehub30.dot',
          authorAddress: alice.value.address,
          title: 'Big Video Cleanup Test',
          descriptionMarkdown: 'Testing remote MP4 deletion',
          videoUri,
          posterUri,
          orientation: 'landscape',
          tags: ['video'],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        visibility: 'public',
      });
      expect(pubRes.ok).toBe(true);

      const delRes = await engine.deleteContentItem('vid_r2_clean_1');
      expect(delRes.ok).toBe(true);
      if (delRes.ok) {
        expect(delRes.value.remoteDeletedCount).toBe(3);
      }
      expect(deletedUrls.some((u) => u.includes('videos/vid_r2_clean_1.json'))).toBe(true);
      expect(deletedUrls.some((u) => u.endsWith('/media/abc123-clip.mp4'))).toBe(true);
      expect(deletedUrls.some((u) => u.endsWith('/media/def456-cover.png'))).toBe(true);
    });
  });
});
