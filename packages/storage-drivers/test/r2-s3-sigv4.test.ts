import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  R2_MULTIPART_THRESHOLD_BYTES,
  buildR2S3ObjectUrl,
  createIpfsDriver,
  createR2Driver,
  putObjectToR2S3,
  signR2S3Request,
  uploadBlobMultipartToR2S3,
} from '../src/index.js';

describe('Cloudflare R2 Zero-Worker Direct S3 (AWS SigV4) & Connection Probe', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('produces valid AWS4-HMAC-SHA256 headers for auto/s3 with UNSIGNED-PAYLOAD', async () => {
    const headers = await signR2S3Request({
      method: 'PUT',
      url: buildR2S3ObjectUrl('https://acct123.r2.cloudflarestorage.com/my-bucket/', 'media/demo clip.mp4'),
      accessKeyId: 'AKIAEXAMPLE123456',
      secretAccessKey: 'super-secret-r2-key-999',
      extraHeaders: { 'Content-Type': 'video/mp4' },
      now: new Date('2026-11-24T14:25:00.000Z'),
    });

    expect(headers['x-amz-date']).toBe('20261124T142500Z');
    expect(headers['x-amz-content-sha256']).toBe('UNSIGNED-PAYLOAD');
    expect(headers['Content-Type']).toBe('video/mp4');
    expect(headers['Authorization']).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE123456\/20261124\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/
    );
  });

  it('uploads JSON, deletes object, and runs write+read+cleanup testConnection via R2 S3 SigV4 without any Worker', async () => {
    const stored = new Map<string, string>();
    const calls: Array<{ method: string; url: string; auth: string }> = [];

    const mockFetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      const auth = hdrs['Authorization'] ?? '';
      calls.push({ method, url, auth });

      if (url.startsWith('https://acct123.r2.cloudflarestorage.com/dotverse-bucket/')) {
        const key = url.slice('https://acct123.r2.cloudflarestorage.com/dotverse-bucket/'.length);
        if (method === 'PUT') {
          stored.set(key, typeof init?.body === 'string' ? init.body : 'bin');
          return new Response(null, { status: 200 });
        }
        if (method === 'DELETE') {
          stored.delete(key);
          return new Response(null, { status: 204 });
        }
      }
      if (url.startsWith('https://pub-s3direct.r2.dev/')) {
        const key = url.slice('https://pub-s3direct.r2.dev/'.length);
        const hit = stored.get(key);
        return hit !== undefined
          ? new Response(hit, { status: 200, headers: { 'content-type': 'application/json' } })
          : new Response('Not Found', { status: 404 });
      }
      return new Response('Bad Request', { status: 400 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const driver = createR2Driver('https://pub-s3direct.r2.dev/', {
      enableNetworkHttp: true,
      uploadEndpoint: 'https://acct123.r2.cloudflarestorage.com/dotverse-bucket',
      r2AccessKeyId: 'r2-ak-123',
      r2SecretAccessKey: 'r2-sk-456',
    });

    const probe = await driver.testConnection();
    expect(probe.ok).toBe(true);
    expect(calls.some((c) => c.method === 'PUT' && c.auth.startsWith('AWS4-HMAC-SHA256'))).toBe(true);
    expect(calls.some((c) => c.method === 'GET' && c.url.startsWith('https://pub-s3direct.r2.dev/'))).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE' && c.auth.startsWith('AWS4-HMAC-SHA256'))).toBe(true);

    const up = await driver.putJson('articles/a1.json', { title: 'Zero-Worker R2' });
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(up.value.uri.startsWith('https://pub-s3direct.r2.dev/')).toBe(true);

    const del = await driver.deleteUri(up.value.uri);
    expect(del.ok && del.value.deleted).toBe(true);
  });

  it('completes native S3 Multipart Upload (>20MB chunks) and reports clear error when CORS omits ExposeHeaders ETag', async () => {
    const seq: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      seq.push(`${method} ${url.split('?')[1] ?? ''}`);
      if (method === 'POST' && url.includes('?uploads=')) {
        return new Response('<InitiateMultipartUploadResult><UploadId>up_s3_999</UploadId></InitiateMultipartUploadResult>', {
          status: 200,
          headers: { 'content-type': 'application/xml' },
        });
      }
      if (method === 'PUT' && url.includes('partNumber=')) {
        const pn = new URL(url).searchParams.get('partNumber');
        return new Response(null, { status: 200, headers: { etag: `"etag-p${pn}"` } });
      }
      if (method === 'POST' && url.includes('uploadId=up_s3_999')) {
        const body = String(init?.body ?? '');
        expect(body).toContain('<PartNumber>1</PartNumber><ETag>"etag-p1"</ETag>');
        expect(body).toContain('<PartNumber>2</PartNumber><ETag>"etag-p2"</ETag>');
        return new Response('<CompleteMultipartUploadResult/>', { status: 200 });
      }
      return new Response('ok', { status: 200 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const progressMarks: number[] = [];
    const res = await uploadBlobMultipartToR2S3({
      creds: {
        bucketS3Endpoint: 'https://acct123.r2.cloudflarestorage.com/dotverse-bucket',
        accessKeyId: 'ak1',
        secretAccessKey: 'sk1',
      },
      objectKey: 'media/big-video.mp4',
      mimeType: 'video/mp4',
      bytes: new Uint8Array(5000).fill(7),
      publicUri: 'https://pub-s3direct.r2.dev/media/big-video.mp4',
      chunkSizeBytes: 3000,
      onProgress: (pct) => progressMarks.push(pct),
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toBe('https://pub-s3direct.r2.dev/media/big-video.mp4');
    expect(seq).toEqual([
      'POST uploads=',
      'PUT partNumber=1&uploadId=up_s3_999',
      'PUT partNumber=2&uploadId=up_s3_999',
      'POST uploadId=up_s3_999',
    ]);
    expect(progressMarks.at(-1)).toBe(100);

    // Missing ETag header (CORS ExposeHeaders missing) -> aborts & returns actionable message
    let aborted = false;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.includes('?uploads=')) {
        return new Response('<InitiateMultipartUploadResult><UploadId>up_bad_cors</UploadId></InitiateMultipartUploadResult>', { status: 200 });
      }
      if (method === 'PUT') return new Response(null, { status: 200 }); // no ETag!
      if (method === 'DELETE' && url.includes('uploadId=up_bad_cors')) {
        aborted = true;
        return new Response(null, { status: 204 });
      }
      return new Response('err', { status: 500 });
    }));

    const badCors = await uploadBlobMultipartToR2S3({
      creds: {
        bucketS3Endpoint: 'https://acct123.r2.cloudflarestorage.com/dotverse-bucket',
        accessKeyId: 'ak1',
        secretAccessKey: 'sk1',
      },
      objectKey: 'media/big-video.mp4',
      mimeType: 'video/mp4',
      bytes: new Uint8Array(4000).fill(3),
      publicUri: 'https://pub-s3direct.r2.dev/media/big-video.mp4',
      chunkSizeBytes: 2000,
    });
    expect(badCors.ok).toBe(false);
    expect(aborted).toBe(true);
    if (!badCors.ok) expect(badCors.error.message).toContain('ExposeHeaders');
  });

  it('verifies Pinata JWT via testAuthentication without creating junk pins', async () => {
    const mockFetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://api.pinata.cloud/data/testAuthentication');
      const auth = ((init?.headers ?? {}) as Record<string, string>)['Authorization'];
      return auth === 'Bearer valid-jwt'
        ? new Response(JSON.stringify({ message: 'Congratulations!' }), { status: 200 })
        : new Response('Unauthorized', { status: 401 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const goodDriver = createIpfsDriver('https://gateway.pinata.cloud/ipfs/', {
      enableNetworkHttp: true,
      authorizationToken: 'valid-jwt',
    });
    expect((await goodDriver.testConnection()).ok).toBe(true);

    const badDriver = createIpfsDriver('https://gateway.pinata.cloud/ipfs/', {
      enableNetworkHttp: true,
      authorizationToken: 'bad-jwt',
    });
    const badRes = await badDriver.testConnection();
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) expect(badRes.error.message).toContain('HTTP 401');
  });

  it('converts Blob/File to Uint8Array in putObjectToR2S3 (prevents Electron HTTP 411) and retries transient network errors on PUT/POST multipart', async () => {
    expect(R2_MULTIPART_THRESHOLD_BYTES).toBe(8 * 1024 * 1024);

    let putAttempts = 0;
    let sawUint8Array = false;
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL, init?: RequestInit) => {
      putAttempts += 1;
      if (init?.body instanceof Uint8Array) sawUint8Array = true;
      if (putAttempts === 1) throw new TypeError('Failed to fetch');
      return new Response(null, { status: 200 });
    }));

    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/mp4' });
    const putRes = await putObjectToR2S3({
      creds: {
        bucketS3Endpoint: 'https://acct123.r2.cloudflarestorage.com/dotverse-bucket',
        accessKeyId: 'ak1',
        secretAccessKey: 'sk1',
      },
      objectKey: 'media/clip.mp4',
      body: blob,
      contentType: 'video/mp4',
      publicUri: 'https://pub-s3direct.r2.dev/media/clip.mp4',
    });
    expect(putRes.ok).toBe(true);
    expect(sawUint8Array).toBe(true);
    expect(putAttempts).toBe(2);

    // Multipart init & complete retry transient network errors cleanly
    let initCalls = 0;
    let completeCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.includes('?uploads=')) {
        initCalls += 1;
        if (initCalls === 1) throw new TypeError('Failed to fetch');
        return new Response('<InitiateMultipartUploadResult><UploadId>up_retry_1</UploadId></InitiateMultipartUploadResult>', { status: 200 });
      }
      if (method === 'PUT' && url.includes('partNumber=')) {
        return new Response(null, { status: 200, headers: { etag: '"e1"' } });
      }
      if (method === 'POST' && url.includes('uploadId=up_retry_1')) {
        completeCalls += 1;
        if (completeCalls === 1) throw new TypeError('Failed to fetch');
        return new Response('<CompleteMultipartUploadResult/>', { status: 200 });
      }
      return new Response('ok', { status: 200 });
    }));

    const mpRes = await uploadBlobMultipartToR2S3({
      creds: {
        bucketS3Endpoint: 'https://acct123.r2.cloudflarestorage.com/dotverse-bucket',
        accessKeyId: 'ak1',
        secretAccessKey: 'sk1',
      },
      objectKey: 'media/big.mp4',
      mimeType: 'video/mp4',
      bytes: new Uint8Array(2048).fill(9),
      publicUri: 'https://pub-s3direct.r2.dev/media/big.mp4',
      chunkSizeBytes: 2048,
    });
    expect(mpRes.ok).toBe(true);
    expect(initCalls).toBe(2);
    expect(completeCalls).toBe(2);
  });
});
