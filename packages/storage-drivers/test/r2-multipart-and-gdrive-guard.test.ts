import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GDRIVE_DIRECT_UPLOAD_MAX_BYTES,
  createGoogleDriveDriver,
  uploadBlobMultipartToR2,
} from '../src/index.js';

describe('R2 Multipart Video Upload & Google Drive 15MB Pre-Flight Guard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uploads large videos via R2 multipart chunks with progress callbacks and cleans up via abort on failure', async () => {
    const calls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);

      if (method === 'POST' && url.includes('mp=create')) {
        return new Response(JSON.stringify({ ok: true, uploadId: 'mp_test_001' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'PUT' && url.includes('mp=part')) {
        const num = new URL(url).searchParams.get('partNumber');
        return new Response(JSON.stringify({ ok: true, partNumber: Number(num), etag: `etag_${num}` }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'POST' && url.includes('mp=complete')) {
        const body = JSON.parse(String(init?.body)) as { parts: { partNumber: number; etag: string }[] };
        expect(body.parts).toHaveLength(3);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (method === 'DELETE' && url.includes('mp=abort')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });

    const progressEvents: number[] = [];
    const bytes = new Uint8Array(5000); // 3 chunks at 2048 bytes each
    const res = await uploadBlobMultipartToR2({
      cfg: {
        driverType: 'r2',
        gatewayPrefix: 'https://pub-my-space.r2.dev/',
        uploadEndpoint: 'https://my-r2-uploader.workers.dev/',
        authorizationToken: 'secret-token',
      },
      targetUrl: 'https://my-r2-uploader.workers.dev/media/big-video.mp4',
      mimeType: 'video/mp4',
      bytes,
      fallbackUri: 'https://pub-my-space.r2.dev/media/big-video.mp4',
      chunkSizeBytes: 2048,
      onProgress: (pct) => progressEvents.push(pct),
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.usedMultipart).toBe(true);
      expect(res.value.uri).toBe('https://pub-my-space.r2.dev/media/big-video.mp4');
    }
    expect(progressEvents[0]).toBe(2);
    expect(progressEvents[progressEvents.length - 1]).toBe(100);
    expect(calls.filter((c) => c.includes('mp=part'))).toHaveLength(3);
    expect(fetchSpy).toHaveBeenCalledTimes(5); // create + 3 parts + complete

    // Failure on part 2 triggers automatic DELETE ?mp=abort cleanup
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (url.includes('mp=create')) {
        return new Response(JSON.stringify({ ok: true, uploadId: 'mp_fail_002' }), { status: 200 });
      }
      if (url.includes('partNumber=1')) {
        return new Response(JSON.stringify({ ok: true, partNumber: 1, etag: 'etag_1' }), { status: 200 });
      }
      if (url.includes('partNumber=2')) {
        return new Response('Simulated failure', { status: 500 });
      }
      if (url.includes('mp=abort')) {
        return new Response(JSON.stringify({ ok: true, aborted: 'mp_fail_002' }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });

    const failRes = await uploadBlobMultipartToR2({
      cfg: { driverType: 'r2', gatewayPrefix: 'https://pub-my-space.r2.dev/' },
      targetUrl: 'https://my-r2-uploader.workers.dev/media/broken.mp4',
      mimeType: 'video/mp4',
      bytes,
      fallbackUri: 'https://pub-my-space.r2.dev/media/broken.mp4',
      chunkSizeBytes: 2048,
    });
    expect(failRes.ok).toBe(false);
    expect(calls.some((c) => c.includes('DELETE') && c.includes('mp=abort&uploadId=mp_fail_002'))).toBe(true);
  });

  it('rejects > 15MB video uploads on Google Drive Apps Script immediately with zero network fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const driver = createGoogleDriveDriver('https://script.google.com/macros/s/AKfycbTest/exec', {
      enableNetworkHttp: true,
      uploadEndpoint: 'https://script.google.com/macros/s/AKfycbTest/exec',
      authorizationToken: 'tok',
    });

    const bigVideo = new Uint8Array(GDRIVE_DIRECT_UPLOAD_MAX_BYTES + 1024);
    const res = await driver.putBlob('large-vlog.mp4', 'video/mp4', bigVideo);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('PAYLOAD_TOO_LARGE');
      expect(res.error.message).toContain('Cloudflare R2');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
