// DotVerse Stateless Cloudflare R2 One-Click Provisioner Worker
// Zero database, zero secret storage, zero logging.
// Supports fast idempotent steps ('discover' | 'bucket' | 'configure') to stay well under
// Polkadot Desktop's ~10s ExternalRequest timeout, plus legacy single-call mode (no step).
// Secret Access Key (= SHA-256(apiToken)) is derived locally in the user's browser and never returned here.

const CF_API = 'https://api.cloudflare.com/client/v4';
const CF_TIMEOUT_MS = 7500;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResp(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function sanitizeBucketName(raw, accountId) {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  if (clean.length >= 3) return clean;
  return `dotverse-${String(accountId).toLowerCase().slice(0, 10)}`;
}

async function cfFetch(path, apiToken, init = {}) {
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(CF_TIMEOUT_MS)
      : undefined;
  try {
    const resp = await fetch(`${CF_API}${path}`, {
      ...init,
      ...(signal ? { signal } : {}),
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });
    const data = await resp
      .json()
      .catch(() => ({ success: false, errors: [{ message: `HTTP ${resp.status}` }] }));
    return { status: resp.status, ok: resp.ok && data.success !== false, timedOut: false, data };
  } catch (err) {
    const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      status: timedOut ? 504 : 502,
      ok: false,
      timedOut,
      data: {
        success: false,
        errors: [{ message: timedOut ? 'Cloudflare API request timed out' : String(err?.message || err) }],
      },
    };
  }
}

async function runDiscover(apiToken) {
  const [verify, accounts] = await Promise.all([
    cfFetch('/user/tokens/verify', apiToken, { method: 'GET' }),
    cfFetch('/accounts?per_page=10', apiToken, { method: 'GET' }),
  ]);
  if (verify.timedOut || accounts.timedOut) {
    return jsonResp({ ok: false, errorCode: 'CF_UPSTREAM_TIMEOUT', error: 'Cloudflare API timed out' }, 504);
  }
  const accountId = accounts.ok && Array.isArray(accounts.data?.result) ? accounts.data.result[0]?.id : '';
  let tokenId = verify.ok && verify.data?.result?.id ? String(verify.data.result.id) : '';
  // Fallback for Account API Tokens (cfat_...) which verify under /accounts/{account_id}/tokens/verify
  if (!tokenId && accountId) {
    const acctVerify = await cfFetch(`/accounts/${accountId}/tokens/verify`, apiToken, { method: 'GET' });
    if (acctVerify.ok && acctVerify.data?.result?.id) {
      tokenId = String(acctVerify.data.result.id);
    }
  }
  if (!tokenId) {
    return jsonResp(
      {
        ok: false,
        errorCode: 'INVALID_TOKEN',
        error: verify.data?.errors?.[0]?.message || 'Invalid or expired Cloudflare API Token',
      },
      401
    );
  }
  if (!accountId) {
    return jsonResp(
      {
        ok: false,
        errorCode: 'MISSING_ACCOUNT_READ',
        error: 'Could not read Cloudflare Account ID. Ensure token has Account Settings:Read permission.',
      },
      403
    );
  }
  return { ok: true, accountId: String(accountId), accessKeyId: tokenId };
}

async function runBucket(apiToken, accountId, rawBucketName) {
  const bucketName = sanitizeBucketName(rawBucketName, accountId);
  const createRes = await cfFetch(`/accounts/${accountId}/r2/buckets`, apiToken, {
    method: 'POST',
    body: JSON.stringify({ name: bucketName }),
  });
  if (createRes.timedOut) {
    return jsonResp({ ok: false, errorCode: 'CF_UPSTREAM_TIMEOUT', error: 'Timed out creating R2 bucket' }, 504);
  }
  const alreadyExists =
    createRes.status === 409 ||
    (Array.isArray(createRes.data?.errors) && createRes.data.errors.some((e) => e.code === 10004));
  if (!createRes.ok && !alreadyExists) {
    return jsonResp(
      {
        ok: false,
        errorCode: 'BUCKET_CREATE_FAILED',
        error: createRes.data?.errors?.[0]?.message || `Failed to create R2 bucket (HTTP ${createRes.status})`,
      },
      createRes.status >= 400 ? createRes.status : 502
    );
  }
  return { ok: true, accountId, bucketName, bucketReused: alreadyExists };
}

async function runConfigure(apiToken, accountId, bucketName) {
  const [domainPut, corsPut] = await Promise.all([
    cfFetch(`/accounts/${accountId}/r2/buckets/${bucketName}/domains/managed`, apiToken, {
      method: 'PUT',
      body: JSON.stringify({ enabled: true }),
    }),
    cfFetch(`/accounts/${accountId}/r2/buckets/${bucketName}/cors`, apiToken, {
      method: 'PUT',
      body: JSON.stringify({
        rules: [
          {
            id: 'dotverse-browser-r2',
            allowed: {
              origins: ['*'],
              methods: ['GET', 'PUT', 'POST', 'DELETE', 'HEAD'],
              headers: ['*'],
            },
            exposeHeaders: ['ETag'],
            maxAgeSeconds: 86400,
          },
        ],
      }),
    }),
  ]);
  if (domainPut.timedOut || corsPut.timedOut) {
    return jsonResp({ ok: false, errorCode: 'CF_UPSTREAM_TIMEOUT', error: 'Timed out configuring R2 bucket' }, 504);
  }
  let managedDomain = domainPut.data?.result?.domain || '';
  if (!managedDomain) {
    const domainGet = await cfFetch(`/accounts/${accountId}/r2/buckets/${bucketName}/domains/managed`, apiToken, {
      method: 'GET',
    });
    managedDomain = domainGet.data?.result?.domain || '';
  }
  if (!managedDomain) {
    return jsonResp(
      {
        ok: false,
        errorCode: 'MANAGED_DOMAIN_FAILED',
        error: domainPut.data?.errors?.[0]?.message || 'Failed to enable public r2.dev URL on bucket',
      },
      502
    );
  }
  if (!corsPut.ok) {
    return jsonResp(
      {
        ok: false,
        errorCode: 'CORS_SETUP_FAILED',
        error: corsPut.data?.errors?.[0]?.message || 'Failed to apply CORS policy to R2 bucket',
      },
      502
    );
  }
  const cleanDomain = String(managedDomain).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return {
    ok: true,
    accountId,
    bucketName,
    publicGatewayPrefix: `https://${cleanDomain}/`,
    s3Endpoint: `https://${accountId}.r2.cloudflarestorage.com/${bucketName}`,
  };
}

export default {
  async fetch(request) {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'POST') {
        return jsonResp({ ok: false, errorCode: 'METHOD_NOT_ALLOWED', error: 'Use POST /provision-r2' }, 405);
      }

      let payload;
      try {
        const rawText = await request.text();
        payload = rawText ? JSON.parse(rawText) : null;
      } catch {
        return jsonResp({ ok: false, errorCode: 'INVALID_JSON', error: 'Invalid JSON request body' }, 400);
      }

      const apiToken = typeof payload?.apiToken === 'string' ? payload.apiToken.trim() : '';
      if (!apiToken || apiToken.length < 16) {
        return jsonResp({ ok: false, errorCode: 'MISSING_TOKEN', error: 'Cloudflare API Token is required' }, 400);
      }
      if (!/^[\x21-\x7E]{16,256}$/.test(apiToken)) {
        return jsonResp(
          { ok: false, errorCode: 'INVALID_TOKEN', error: 'Cloudflare API Token contains invalid characters' },
          400
        );
      }

      const step = typeof payload?.step === 'string' ? payload.step : 'all';

      if (step === 'discover') {
        const d = await runDiscover(apiToken);
        return d instanceof Response ? d : jsonResp({ ...d, step: 'discover' });
      }

      if (step === 'bucket') {
        const accountId = typeof payload?.accountId === 'string' ? payload.accountId.trim() : '';
        if (!accountId) {
          return jsonResp({ ok: false, errorCode: 'MISSING_ACCOUNT_ID', error: 'accountId is required' }, 400);
        }
        const b = await runBucket(apiToken, accountId, payload?.bucketName);
        return b instanceof Response ? b : jsonResp({ ...b, step: 'bucket' });
      }

      if (step === 'configure') {
        const accountId = typeof payload?.accountId === 'string' ? payload.accountId.trim() : '';
        const bucketName = typeof payload?.bucketName === 'string' ? payload.bucketName.trim() : '';
        if (!accountId || !bucketName) {
          return jsonResp({ ok: false, errorCode: 'MISSING_PARAMS', error: 'accountId and bucketName are required' }, 400);
        }
        const c = await runConfigure(apiToken, accountId, bucketName);
        return c instanceof Response ? c : jsonResp({ ...c, step: 'configure' });
      }

      // Backward-compatible single-call mode (now parallelized into 3 waves instead of 5-6 serial calls)
      const d = await runDiscover(apiToken);
      if (d instanceof Response) return d;
      const b = await runBucket(apiToken, d.accountId, payload?.bucketName);
      if (b instanceof Response) return b;
      const c = await runConfigure(apiToken, d.accountId, b.bucketName);
      if (c instanceof Response) return c;

      return jsonResp({
        ok: true,
        accountId: d.accountId,
        bucketName: b.bucketName,
        bucketReused: b.bucketReused,
        publicGatewayPrefix: c.publicGatewayPrefix,
        s3Endpoint: c.s3Endpoint,
        accessKeyId: d.accessKeyId,
      });
    } catch (err) {
      return jsonResp(
        {
          ok: false,
          errorCode: 'WORKER_INTERNAL_ERROR',
          error: String(err?.message || err || 'Unexpected provisioner error'),
        },
        502
      );
    }
  },
};
