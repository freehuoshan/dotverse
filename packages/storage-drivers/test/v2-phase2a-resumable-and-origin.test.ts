import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getStorageDriverCapabilities,
  validateDynamicExternalUrl,
} from '@research/shared-types';
import {
  MockHostAdapter,
  bytesToHex,
  clearGrantedRemoteOriginsCache,
  ensureRemoteOriginPermission,
  sha256,
} from '@research/sdk-adapter';
import {
  buildUploadCheckpointKey,
  createKvUploadCheckpointStore,
  createR2Driver,
  isMigratableMediaUri,
  streamSha256Blob,
  uploadBlobMultipartToR2S3,
} from '../src/index.js';

describe('V2.0 Phase 2A Acceptance Tests (VAT-01 ~ VAT-05)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearGrantedRemoteOriginsCache();
  });

  it('VAT-01: validateDynamicExternalUrl blocks SSRF private IPs, HTTP, explicit ports, credentials & dangerous schemes', () => {
    const blocked = [
      'http://media.example.com/a.json',
      'https://127.0.0.1/admin',
      'https://localhost/secret',
      'https://192.168.1.1/router',
      'https://10.0.0.1/internal',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/loopback',
      'https://media.example.com:8443/a.json',
      'https://user:pass@media.example.com/a.json',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://mybox.local/file.json',
    ];
    for (const url of blocked) {
      const res = validateDynamicExternalUrl(url);
      expect(res.ok, `Expected ${url} to be blocked`).toBe(false);
    }

    const staticOk = validateDynamicExternalUrl('https://pub-abc123.r2.dev/space-manifest.json');
    expect(staticOk.ok && staticOk.value.isStaticWhitelisted).toBe(true);

    const customOk = validateDynamicExternalUrl('https://media.alice-study.com/space-manifest.json');
    expect(customOk.ok).toBe(true);
    if (customOk.ok) {
      expect(customOk.value.isStaticWhitelisted).toBe(false);
      expect(customOk.value.hostname).toBe('media.alice-study.com');
    }

    // Capabilities reflect dynamic permission need for custom R2 domains
    const capCustom = getStorageDriverCapabilities('r2', true, 'https://media.alice-study.com/');
    expect(capCustom.requiresDynamicHostPermission).toBe(true);
    expect(capCustom.supportsResumableMultipart).toBe(true);
    const capStatic = getStorageDriverCapabilities('r2', true, 'https://pub-abc123.r2.dev/');
    expect(capStatic.requiresDynamicHostPermission).toBe(false);

    // Custom HTTPS source domain media is recognized as migratable while third-party embeds stay preserved
    expect(
      isMigratableMediaUri(
        'https://media.alice-study.com/media/photo.png',
        'https://gateway.pinata.cloud/ipfs/',
        'ipfs',
        'https://media.alice-study.com/',
        'r2'
      )
    ).toBe(true);
    expect(
      isMigratableMediaUri(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://gateway.pinata.cloud/ipfs/',
        'ipfs',
        'https://media.alice-study.com/',
        'r2'
      )
    ).toBe(false);
  });

  it('VAT-02: ensureRemoteOriginPermission passes static whitelist with 0 prompts, caches grants, and handles deny/unavailable', async () => {
    const mockPrompt = vi.fn(async (host: string) => {
      if (host === 'allowed.custom.org') return true;
      if (host === 'denied.custom.org') return false;
      return 'unavailable' as const;
    });

    // 1. Static whitelisted -> 0 prompts
    const rStatic = await ensureRemoteOriginPermission('https://pub-demo.r2.dev/a.json', {
      isInsideHost: true,
      requestPermissionImpl: mockPrompt,
    });
    expect(rStatic.ok && rStatic.value.status === 'static-whitelisted').toBe(true);
    expect(mockPrompt).toHaveBeenCalledTimes(0);

    // 2. Non-whitelisted granted -> prompts ONCE then cached
    const rGrant1 = await ensureRemoteOriginPermission('https://allowed.custom.org/manifest.json', {
      isInsideHost: true,
      requestPermissionImpl: mockPrompt,
    });
    const rGrant2 = await ensureRemoteOriginPermission('https://allowed.custom.org/other.json', {
      isInsideHost: true,
      requestPermissionImpl: mockPrompt,
    });
    expect(rGrant1.ok && rGrant1.value.status === 'granted').toBe(true);
    expect(rGrant2.ok && rGrant2.value.status === 'granted').toBe(true);
    expect(mockPrompt).toHaveBeenCalledTimes(1);

    // 3. Explicit user deny -> PERMISSION_DENIED_BY_USER
    const rDeny = await ensureRemoteOriginPermission('https://denied.custom.org/manifest.json', {
      isInsideHost: true,
      requestPermissionImpl: mockPrompt,
    });
    expect(rDeny.ok).toBe(false);
    if (!rDeny.ok) expect(rDeny.error.code).toBe('PERMISSION_DENIED_BY_USER');

    // 4. Legacy host unavailable -> graceful degradation without throw
    const rUnavail = await ensureRemoteOriginPermission('https://legacy.custom.org/manifest.json', {
      isInsideHost: true,
      requestPermissionImpl: mockPrompt,
    });
    expect(rUnavail.ok && rUnavail.value.status === 'host-unavailable').toBe(true);

    // 5. Host timeout while user reads permission sheet -> PERMISSION_DENIED_BY_USER (never bypass to fetch or cache!)
    const rTimeout = await ensureRemoteOriginPermission('https://slow-dialog.custom.org/manifest.json', {
      isInsideHost: true,
      requestPermissionImpl: async () => 'timeout',
    });
    expect(rTimeout.ok).toBe(false);
    if (!rTimeout.ok) {
      expect(rTimeout.error.code).toBe('PERMISSION_DENIED_BY_USER');
      expect(rTimeout.error.i18nKey).toBe('err.remotePermTimeout');
    }
  });

  it('VAT-04: streamSha256Blob matches full-buffer sha256 exactly, reports progress, and respects AbortSignal', async () => {
    const payload = new Uint8Array(250_000);
    for (let i = 0; i < payload.length; i += 1) payload[i] = (i * 31 + 7) & 0xff;
    const blob = new Blob([payload], { type: 'video/mp4' });

    const progressUpdates: number[] = [];
    const streamedHex = await streamSha256Blob(blob, {
      blockBytes: 64 * 1024,
      onProgress: (done) => progressUpdates.push(done),
    });
    expect(streamedHex).toBe(bytesToHex(sha256(payload)));
    expect(progressUpdates.length).toBeGreaterThanOrEqual(4);
    expect(progressUpdates[progressUpdates.length - 1]).toBe(payload.length);

    // Abort mid-stream
    const ac = new AbortController();
    ac.abort('cancel');
    await expect(streamSha256Blob(blob, { signal: ac.signal })).rejects.toBeDefined();
  });

  it('VAT-05: R2 S3 resumable multipart skips uploaded parts after transient failure, isolates modified files/accounts, and aborts cloud fragments on cancel', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const cpStore = createKvUploadCheckpointStore(adapter.localKv);

    const fileBytes = new Uint8Array(4096);
    for (let i = 0; i < fileBytes.length; i += 1) fileBytes[i] = i % 251;
    const fileHash = bytesToHex(sha256(fileBytes));

    let partPutCalls: number[] = [];
    let abortCalls = 0;
    let completeCalls = 0;
    let failPart3Once = true;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'POST' && url.includes('?uploads=')) {
          return new Response('<InitiateMultipartUploadResult><UploadId>up_v2_resumable</UploadId></InitiateMultipartUploadResult>', { status: 200 });
        }
        if (method === 'PUT' && url.includes('partNumber=')) {
          const pn = Number(/partNumber=(\d+)/.exec(url)?.[1] ?? 0);
          partPutCalls.push(pn);
          if (pn === 3 && failPart3Once) {
            return new Response('Bad Gateway', { status: 502 });
          }
          return new Response(null, { status: 200, headers: { ETag: `"etag-part-${pn}"` } });
        }
        if (method === 'POST' && url.includes('uploadId=')) {
          completeCalls += 1;
          return new Response('<CompleteMultipartUploadResult/>', { status: 200 });
        }
        if (method === 'DELETE' && url.includes('uploadId=')) {
          abortCalls += 1;
          return new Response(null, { status: 204 });
        }
        return new Response('Not Found', { status: 404 });
      })
    );

    const creds = {
      bucketS3Endpoint: 'https://acct99.r2.cloudflarestorage.com/dotverse-v2',
      accessKeyId: 'ak_test',
      secretAccessKey: 'sk_test',
    };
    const cpKeyA = buildUploadCheckpointKey('5AcctA', 'https://media.alice.example/', fileHash, fileBytes.byteLength);
    const cpKeyB = buildUploadCheckpointKey('5AcctB', 'https://media.alice.example/', fileHash, fileBytes.byteLength);
    expect(cpKeyA).not.toBe(cpKeyB); // Account isolation (VF-14)

    // Attempt 1: Parts 1 & 2 succeed, part 3 exhausts 3 retries with 502 -> checkpoint preserved!
    const run1 = await uploadBlobMultipartToR2S3({
      creds,
      objectKey: 'media/clip.mp4',
      mimeType: 'video/mp4',
      source: new Blob([fileBytes]),
      publicUri: 'https://media.alice.example/media/clip.mp4', // Custom domain works too!
      fileHashHex: fileHash,
      chunkSizeBytes: 1024,
      checkpointStore: cpStore,
      checkpointKey: cpKeyA,
    });
    expect(run1.ok).toBe(false);
    const savedCp = await cpStore.load(cpKeyA);
    expect(savedCp?.completedParts.map((p) => p.partNumber)).toEqual([1, 2]);
    expect(await cpStore.load(cpKeyB)).toBeNull(); // Account B cannot see Account A's checkpoint!

    // Attempt 2: Network recovered -> MUST skip parts 1 & 2 and upload ONLY parts 3 & 4!
    partPutCalls = [];
    failPart3Once = false;
    const run2 = await uploadBlobMultipartToR2S3({
      creds,
      objectKey: 'media/clip.mp4',
      mimeType: 'video/mp4',
      source: new Blob([fileBytes]),
      publicUri: 'https://media.alice.example/media/clip.mp4',
      fileHashHex: fileHash,
      chunkSizeBytes: 1024,
      checkpointStore: cpStore,
      checkpointKey: cpKeyA,
    });
    expect(run2.ok).toBe(true);
    expect(partPutCalls).toEqual([3, 4]);
    expect(completeCalls).toBe(1);
    expect(await cpStore.load(cpKeyA)).toBeNull(); // Cleaned after completion

    // Attempt 3: Explicit cancel triggers AbortMultipartUpload (DELETE ?uploadId=) and removes checkpoint (VF-13)
    const cancelAc = new AbortController();
    const cancelCpKey = buildUploadCheckpointKey('5AcctA', 'https://media.alice.example/', `${fileHash}99`, fileBytes.byteLength);
    await cpStore.save(cancelCpKey, {
      schemaVersion: 1,
      uploadId: 'up_to_abort',
      objectKey: 'media/cancel.mp4',
      fileHash,
      fileSize: fileBytes.byteLength,
      partSize: 1024,
      completedParts: [{ partNumber: 1, etag: '"e1"' }],
      createdAt: Date.now(),
    });
    cancelAc.abort('cancel');
    const runCancel = await uploadBlobMultipartToR2S3({
      creds,
      objectKey: 'media/cancel.mp4',
      mimeType: 'video/mp4',
      source: new Blob([fileBytes]),
      publicUri: 'https://media.alice.example/media/cancel.mp4',
      fileHashHex: fileHash,
      chunkSizeBytes: 1024,
      checkpointStore: cpStore,
      checkpointKey: cancelCpKey,
      signal: cancelAc.signal,
    });
    expect(runCancel.ok).toBe(false);
    expect(abortCalls).toBe(1);
    expect(await cpStore.load(cancelCpKey)).toBeNull();

    // Verify driver with custom domain enforces dynamic permission hook
    const deniedDriver = createR2Driver('https://custom-denied.example/', {
      enableNetworkHttp: true,
      ensureRemoteOrigin: () => ensureRemoteOriginPermission('https://custom-denied.example/', {
        isInsideHost: true,
        requestPermissionImpl: async () => false,
      }).then((r) => (r.ok ? { ok: true, value: undefined } : r)),
    });
    const putDenied = await deniedDriver.putJson('test.json', { a: 1 });
    expect(putDenied.ok).toBe(false);
    if (!putDenied.ok) expect(putDenied.error.code).toBe('PERMISSION_DENIED_BY_USER');
  });
});
