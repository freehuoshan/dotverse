import { afterEach, describe, expect, it, vi } from 'vitest';
import { createR2Driver, provisionCloudflareR2OneClick } from '../src/index.js';

// Import the real stateless Cloudflare Worker to test the full client <-> worker <-> CF API contract
// @ts-expect-error Plain JS Cloudflare Worker module
import workerModule from '../../../workers/r2-provisioner/worker.js';

describe('Route A: 1-Token One-Click Cloudflare R2 Auto-Provisioner (Client + Real Worker)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs fast 3-step auto-provisioning (zero preflight text/plain + camelCase CORS) through the real Worker', async () => {
    const cfCalls: string[] = [];
    const workerSteps: string[] = [];
    let corsBody: unknown = null;
    const rawToken = 'cfut_test_token_1234567890abcdef_secret_0123456789ab';

    const mockFetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === 'https://dotverse-r2-provisioner.workers.dev/provision-r2') {
        const ct = ((init?.headers ?? {}) as Record<string, string>)['Content-Type'] ?? '';
        expect(ct).toContain('text/plain');
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { step?: string };
        workerSteps.push(parsed.step ?? 'all');
        return await workerModule.fetch(new Request(url, init));
      }

      if (url.startsWith('https://api.cloudflare.com/client/v4')) {
        const path = url.slice('https://api.cloudflare.com/client/v4'.length);
        cfCalls.push(`${method} ${path}`);
        expect(((init?.headers ?? {}) as Record<string, string>)['Authorization']).toBe(`Bearer ${rawToken}`);

        if (path === '/user/tokens/verify') {
          return new Response(JSON.stringify({ success: true, result: { id: 'tok_id_9988776655443322' } }), { status: 200 });
        }
        if (path.startsWith('/accounts?')) {
          return new Response(JSON.stringify({ success: true, result: [{ id: 'acct9988776655443322' }] }), { status: 200 });
        }
        if (path === '/accounts/acct9988776655443322/r2/buckets' && method === 'POST') {
          return new Response(JSON.stringify({ success: true, result: { name: 'dotverse-alice' } }), { status: 200 });
        }
        if (path === '/accounts/acct9988776655443322/r2/buckets/dotverse-alice/domains/managed' && method === 'PUT') {
          return new Response(
            JSON.stringify({ success: true, result: { domain: 'pub-auto1234567890.r2.dev', enabled: true } }),
            { status: 200 }
          );
        }
        if (path === '/accounts/acct9988776655443322/r2/buckets/dotverse-alice/cors' && method === 'PUT') {
          corsBody = JSON.parse(String(init?.body ?? '{}'));
          return new Response(JSON.stringify({ success: true, result: {} }), { status: 200 });
        }
      }

      if (url.startsWith('https://acct9988776655443322.r2.cloudflarestorage.com/dotverse-alice/')) {
        const auth = ((init?.headers ?? {}) as Record<string, string>)['Authorization'] ?? '';
        expect(auth).toContain('AWS4-HMAC-SHA256 Credential=tok_id_9988776655443322/');
        return new Response(null, { status: 200 });
      }
      return new Response('Unexpected URL: ' + url, { status: 404 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const progress: string[] = [];
    const res = await provisionCloudflareR2OneClick({
      apiToken: rawToken,
      provisionerEndpoint: 'https://dotverse-r2-provisioner.workers.dev/provision-r2',
      bucketName: 'dotverse-alice',
      onProgress: (step) => progress.push(step),
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(workerSteps).toEqual(['discover', 'bucket', 'configure']);
    expect(res.value.accountId).toBe('acct9988776655443322');
    expect(res.value.bucketName).toBe('dotverse-alice');
    expect(res.value.settings.publicGatewayPrefix).toBe('https://pub-auto1234567890.r2.dev/');
    expect(res.value.settings.uploadEndpoint).toBe('https://acct9988776655443322.r2.cloudflarestorage.com/dotverse-alice');
    expect(res.value.settings.r2AuthMode).toBe('s3');
    expect(res.value.settings.r2AccessKeyId).toBe('tok_id_9988776655443322');
    expect(res.value.settings.r2SecretAccessKey).toMatch(/^[0-9a-f]{64}$/);
    expect(res.value.settings.r2SecretAccessKey).not.toBe(rawToken);
    expect(progress.length).toBeGreaterThanOrEqual(4);
    expect(cfCalls).toContain('GET /user/tokens/verify');
    expect(cfCalls).toContain('GET /accounts?per_page=10');
    expect(cfCalls).toContain('POST /accounts/acct9988776655443322/r2/buckets');
    expect(cfCalls).toContain('PUT /accounts/acct9988776655443322/r2/buckets/dotverse-alice/domains/managed');
    expect(cfCalls).toContain('PUT /accounts/acct9988776655443322/r2/buckets/dotverse-alice/cors');
    // Cloudflare native REST API requires camelCase exposeHeaders / maxAgeSeconds
    expect(JSON.stringify(corsBody)).toContain('"exposeHeaders":["ETag"]');
    expect(JSON.stringify(corsBody)).toContain('"maxAgeSeconds":86400');

    const driver = createR2Driver(res.value.settings.publicGatewayPrefix, {
      enableNetworkHttp: true,
      ...(res.value.settings.uploadEndpoint ? { uploadEndpoint: res.value.settings.uploadEndpoint } : {}),
      ...(res.value.settings.r2AccessKeyId ? { r2AccessKeyId: res.value.settings.r2AccessKeyId } : {}),
      ...(res.value.settings.r2SecretAccessKey ? { r2SecretAccessKey: res.value.settings.r2SecretAccessKey } : {}),
    });
    const up = await driver.putJson('articles/first.json', { hello: 'one-click-r2' });
    expect(up.ok).toBe(true);
  });

  it('auto-retries a transient timeout, supports cfat_ Account API Tokens, and reuses HTTP 409 buckets', async () => {
    let bucketCalls = 0;
    const acctToken = 'cfat_account_token_1234567890abcdef_secret_01234567';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === 'https://dotverse-r2-provisioner.workers.dev/provision-r2') {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { step?: string };
          if (parsed.step === 'bucket') {
            bucketCalls += 1;
            if (bucketCalls === 1) throw new TypeError('Failed to fetch');
          }
          return await workerModule.fetch(new Request(url, init));
        }
        if (url.endsWith('/user/tokens/verify')) {
          return new Response(JSON.stringify({ success: false, errors: [{ message: 'Not a user token' }] }), { status: 401 });
        }
        if (url.includes('/accounts?per_page=10')) {
          return new Response(JSON.stringify({ success: true, result: [{ id: 'acct112233445566' }] }), { status: 200 });
        }
        if (url.endsWith('/accounts/acct112233445566/tokens/verify')) {
          return new Response(JSON.stringify({ success: true, result: { id: 'acct_tok_id_1122' } }), { status: 200 });
        }
        if (url.endsWith('/r2/buckets')) {
          return new Response(JSON.stringify({ success: false, errors: [{ code: 10004, message: 'Already exists' }] }), { status: 409 });
        }
        if (url.endsWith('/domains/managed')) {
          return new Response(JSON.stringify({ success: true, result: { domain: 'pub-reused.r2.dev' } }), { status: 200 });
        }
        if (url.endsWith('/cors')) {
          return new Response(JSON.stringify({ success: true, result: {} }), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      })
    );

    const res = await provisionCloudflareR2OneClick({
      apiToken: acctToken,
      provisionerEndpoint: 'https://dotverse-r2-provisioner.workers.dev/provision-r2',
      bucketName: 'dotverse-reused',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(bucketCalls).toBe(2);
    expect(res.value.bucketReused).toBe(true);
    expect(res.value.settings.r2AccessKeyId).toBe('acct_tok_id_1122');
  });

  it('rejects non-whitelisted URLs, surfaces 401 cleanly, and never returns CORS-less 500 on malformed tokens', async () => {
    const badHost = await provisionCloudflareR2OneClick({
      apiToken: 'cf_test_token_1234567890abcdef_secret',
      provisionerEndpoint: 'https://evil-attacker.example.com/steal',
    });
    expect(badHost.ok).toBe(false);
    if (!badHost.ok) expect(badHost.error.code).toBe('UNAUTHORIZED_GATEWAY');

    // Direct malformed token into Worker must return JSON 400 WITH CORS headers (never uncaught 500)
    const malformedResp = await workerModule.fetch(
      new Request('https://dotverse-r2-provisioner.workers.dev/provision-r2', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ apiToken: 'bad token 日本語\n1234567890123456' }),
      })
    );
    expect(malformedResp.status).toBe(400);
    expect(malformedResp.headers.get('Access-Control-Allow-Origin')).toBe('*');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === 'https://dotverse-r2-provisioner.workers.dev/provision-r2') {
          return await workerModule.fetch(new Request(url, init));
        }
        return new Response(JSON.stringify({ success: false, errors: [{ message: 'Invalid token' }] }), { status: 401 });
      })
    );
    const badTok = await provisionCloudflareR2OneClick({
      apiToken: 'cf_invalid_token_1234567890',
      provisionerEndpoint: 'https://dotverse-r2-provisioner.workers.dev/provision-r2',
    });
    expect(badTok.ok).toBe(false);
    if (!badTok.ok) expect(badTok.error.message).toContain('Token 无效或已过期');
  });
});
