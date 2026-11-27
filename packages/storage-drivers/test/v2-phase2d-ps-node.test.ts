import { beforeEach, describe, expect, it } from 'vitest';
import {
  FlightRecorder,
  ok,
  validateSpaceManifestV1,
  type SpaceManifestV1,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';
import { MockHostAdapter, bytesToHex, sha256, utf8ToBytes } from '@research/sdk-adapter';
import {
  LocalFirstSyncEngine,
  PsNodeClient,
  PsNodeStorageDriver,
  buildPsNodePublicFileUrl,
  checkPsNodeLoginPayload,
  clearAllPsNodeMemorySessions,
  computeContentSha256,
  createR2Driver,
  evaluatePsNodeDelegation,
  getPsNodeMemorySession,
  planSpaceStorageMigration,
  type PsNodeSpaceRecord,
} from '../src/index.js';

const NODE_ORIGIN = 'https://space.alice-node.example';
const NODE_KEY = `ed25519:${'a1'.repeat(32)}`;
const SPACE_ID = `ps1${'b2'.repeat(32)}`;

function createMockPsNodeFetch(options?: {
  readonly delegationExpired?: boolean;
  readonly offline?: boolean;
  readonly unsupportedProtocol?: boolean;
  readonly smallUploadMax?: number;
  readonly chunkSizeMax?: number;
}) {
  const blobs = new Map<string, Uint8Array>();
  const uploads = new Map<string, { size: number; chunks: Uint8Array[]; offset: number; aborted?: boolean }>();
  const pubs = new Map<string, { pub_id: string; etag: string; file_id: string; hash: string; withdrawn?: boolean }>();
  let claimed = false;
  let seq = 0;
  let activeToken = '';
  let lastUploadAborted = false;

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    if (options?.offline) throw new Error('ECONNREFUSED');
    const parsed = new URL(url);
    const path = parsed.pathname;

    const jsonResp = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

    if (method === 'GET' && path === '/v1/node') {
      return jsonResp({
        software: { name: 'psnode', version: '0.1.0' },
        protocol_versions: options?.unsupportedProtocol ? [2] : [1],
        node_key: NODE_KEY,
        public_origin: NODE_ORIGIN,
        claimed,
        ...(claimed ? { space_id: SPACE_ID } : {}),
        capabilities: { subscriptions: true, idempotency: true, atomic_publish_visibility: true },
        limits: {
          max_file_size: 4 * 1024 * 1024 * 1024,
          small_upload_max: options?.smallUploadMax ?? 1024,
          chunk_size_max: options?.chunkSizeMax ?? 1024,
        },
        time: Date.now(),
      });
    }

    if (method === 'POST' && path === '/v1/setup/claim') {
      claimed = true;
      return jsonResp({ space_id: SPACE_ID, space_seq: 0, space_head: `sha256:${'c3'.repeat(32)}` });
    }

    if (method === 'GET' && path === `/v1/spaces/${SPACE_ID}/records`) {
      const now = Date.now();
      const record: PsNodeSpaceRecord = {
        v: 1,
        type: 'space.record',
        seq: 0,
        salt: '00'.repeat(16),
        created_at: now - 100_000,
        controllers: [{ key: `ed25519:${'11'.repeat(32)}`, alg: 'ed25519' }],
        nodes: [{
          key: NODE_KEY,
          origin: NODE_ORIGIN,
          scopes: ['catalog.sign'],
          not_before: now - 100_000,
          expires_at: options?.delegationExpired ? now - 1000 : now + 86_400_000,
        }],
      };
      return jsonResp({ space_id: SPACE_ID, records: [record] });
    }

    if (method === 'POST' && path === '/v1/auth/challenges') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { space_id: string; controller: string; product_id: string; intent: string };
      const now = Date.now();
      return jsonResp({
        challenge_id: 'chal1234567890abcdefghijkl',
        payload: {
          v: 1,
          type: 'auth.login',
          audience: NODE_ORIGIN,
          space_id: body.space_id,
          controller: body.controller,
          product_id: body.product_id,
          intent: 'admin.login',
          scopes: ['content.read_private', 'content.write', 'node.admin'],
          nonce: 'ab'.repeat(32),
          issued_at: now,
          expires_at: now + 300_000,
        },
      });
    }

    if (method === 'POST' && path === '/v1/auth/sessions') {
      activeToken = 'ps_mem_secret_bearer_token_999';
      const now = Date.now();
      return jsonResp({
        token: activeToken,
        session: {
          session_id: 'sess01',
          space_id: SPACE_ID,
          controller: `ed25519:${'11'.repeat(32)}`,
          scopes: ['content.read_private', 'content.write', 'node.admin'],
          created_at: now,
          expires_at: now + 3_600_000,
          idle_expires_at: now + 1_800_000,
        },
      });
    }

    if (path === '/v1/auth/session') {
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth !== `Bearer ${activeToken}`) return jsonResp({ detail: 'unauthorized' }, 401);
      if (method === 'DELETE') {
        activeToken = '';
        return new Response(null, { status: 204 });
      }
      return jsonResp({ session_id: 'sess01', space_id: SPACE_ID, controller: 'ed25519:...', scopes: ['content.write'], created_at: 1, expires_at: 9999999999999, idle_expires_at: 9999999999999 });
    }

    if (path.startsWith('/v1/admin/')) {
      const auth = new Headers(init?.headers).get('Authorization');
      if (!activeToken || auth !== `Bearer ${activeToken}`) return jsonResp({ detail: 'unauthorized' }, 401);
    }

    if (method === 'POST' && path === '/v1/admin/blobs') {
      const bytes = init?.body instanceof Uint8Array ? init.body : utf8ToBytes(String(init?.body ?? ''));
      const hash = `sha256:${bytesToHex(sha256(bytes))}`;
      blobs.set(hash, bytes);
      return jsonResp({ hash, size: bytes.byteLength, media_type: 'application/octet-stream', created_at: Date.now() });
    }

    if (method === 'POST' && path === '/v1/admin/uploads') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { size: number };
      const id = `up_${++seq}`;
      uploads.set(id, { size: body.size, chunks: [], offset: 0 });
      return jsonResp({ upload_id: id, state: 'open', size: body.size, offset: 0, chunk_size_max: options?.chunkSizeMax ?? 1024, expires_at: Date.now() + 600_000 });
    }

    const upMatch = /^\/v1\/admin\/uploads\/([^/]+)(\/complete)?$/.exec(path);
    if (upMatch?.[1]) {
      const up = uploads.get(upMatch[1]);
      if (!up) return jsonResp({ detail: 'missing upload' }, 404);
      if (method === 'DELETE') {
        up.aborted = true;
        lastUploadAborted = true;
        return new Response(null, { status: 204 });
      }
      if (method === 'PATCH') {
        const chunk = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
        up.chunks.push(chunk);
        up.offset += chunk.byteLength;
        return jsonResp({ upload_id: upMatch[1], state: 'open', size: up.size, offset: up.offset, chunk_size_max: options?.chunkSizeMax ?? 1024, expires_at: Date.now() + 600_000 });
      }
      if (method === 'POST' && upMatch[2] === '/complete') {
        const merged = new Uint8Array(up.offset);
        let pos = 0;
        for (const c of up.chunks) { merged.set(c, pos); pos += c.byteLength; }
        const hash = `sha256:${bytesToHex(sha256(merged))}`;
        blobs.set(hash, merged);
        return jsonResp({ hash, size: merged.byteLength, media_type: 'application/octet-stream', created_at: Date.now() });
      }
    }

    if (method === 'POST' && path === '/v1/admin/publications') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { draft: { files: Array<{ role: string; name: string; hash: string }> } };
      const pub_id = `pub${++seq}`;
      const file_id = `file${seq}`;
      const f = body.draft.files[0]!;
      pubs.set(pub_id, { pub_id, etag: '"v1"', file_id, hash: f.hash });
      return jsonResp({ pub_id, visibility: 'public', draft: { files: [{ ...f, file_id }] } }, 201, { ETag: '"v1"' });
    }

    const pubMatch = /^\/v1\/admin\/publications\/([^/]+)(\/publish|\/withdraw)?$/.exec(path);
    if (pubMatch?.[1]) {
      const rec = pubs.get(pubMatch[1]);
      if (!rec) return jsonResp({ detail: 'not found' }, 404);
      if (method === 'GET') {
        return jsonResp({ pub_id: rec.pub_id, visibility: 'public', published: { files: [{ file_id: rec.file_id, role: 'main', name: 'doc.json', hash: rec.hash }] } }, 200, { ETag: rec.etag });
      }
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { draft: { files: Array<{ hash: string }> } };
        rec.hash = body.draft.files[0]!.hash;
        rec.etag = `"v${++seq}"`;
        return jsonResp({ pub_id: rec.pub_id, visibility: 'public', draft: { files: [{ file_id: rec.file_id, role: 'main', name: 'doc.json', hash: rec.hash }] } }, 200, { ETag: rec.etag });
      }
      if (method === 'POST' && pubMatch[2] === '/publish') {
        rec.withdrawn = false;
        rec.etag = `"v${++seq}"`;
        return jsonResp({ pub_id: rec.pub_id, visibility: 'public', published: { files: [{ file_id: rec.file_id, role: 'main', name: 'doc.json', hash: rec.hash }] } }, 200, { ETag: rec.etag });
      }
      if (method === 'POST' && pubMatch[2] === '/withdraw') {
        rec.withdrawn = true;
        return jsonResp({ pub_id: rec.pub_id, visibility: 'draft' });
      }
    }

    const fileMatch = /^\/v1\/spaces\/([^/]+)\/publications\/([^/]+)\/files\/([^/]+)$/.exec(path);
    if (method === 'GET' && fileMatch?.[2]) {
      const rec = pubs.get(fileMatch[2]);
      if (!rec || rec.withdrawn) return jsonResp({ detail: 'not found' }, 404);
      const data = blobs.get(rec.hash);
      if (!data) return jsonResp({ detail: 'blob missing' }, 404);
      return new Response(data, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    return jsonResp({ detail: `unhandled ${method} ${path}` }, 404);
  }) as typeof globalThis.fetch;

  return {
    fetch: mockFetch,
    wasUploadAborted: () => lastUploadAborted,
    markClaimed: () => { claimed = true; },
  };
}

describe('Phase 2D: ps-node OpenAPI 3.1 Driver & Security Guards (VAT-16 & VAT-17)', () => {
  beforeEach(() => {
    clearAllPsNodeMemorySessions();
  });

  it('VAT-16: rejects http:// in production, unsupported protocol_versions, and tampered auth.login challenges', async () => {
    const httpClient = new PsNodeClient({ origin: 'http://127.0.0.1:8787' });
    const httpRes = await httpClient.getNodeInfo();
    expect(httpRes.ok).toBe(false);
    if (!httpRes.ok) expect(httpRes.error.code).toBe('UNAUTHORIZED_GATEWAY');

    const badVer = createMockPsNodeFetch({ unsupportedProtocol: true });
    const verClient = new PsNodeClient({ origin: NODE_ORIGIN, fetchImpl: badVer.fetch });
    const verRes = await verClient.getNodeInfo();
    expect(verRes.ok).toBe(false);
    if (!verRes.ok) expect(verRes.error.i18nKey).toBe('err.psNodeUnsupportedVersion');

    const now = Date.now();
    const basePayload = {
      v: 1, type: 'auth.login', audience: NODE_ORIGIN, space_id: SPACE_ID,
      controller: `ed25519:${'11'.repeat(32)}`, product_id: 'dotversehub30.dot',
      intent: 'admin.login', scopes: ['content.read_private', 'content.write'],
      nonce: 'ab'.repeat(32), issued_at: now, expires_at: now + 300_000,
    };
    expect(checkPsNodeLoginPayload(basePayload, { audience: NODE_ORIGIN, spaceId: SPACE_ID, controller: basePayload.controller, productId: 'dotversehub30.dot' }).ok).toBe(true);
    // Tampered unknown field must be rejected per authentication.md §2.3
    expect(checkPsNodeLoginPayload({ ...basePayload, evil_extra: true }, { audience: NODE_ORIGIN, spaceId: SPACE_ID, controller: basePayload.controller, productId: 'dotversehub30.dot' }).ok).toBe(false);
    // Cross-node audience replay must be rejected
    expect(checkPsNodeLoginPayload({ ...basePayload, audience: 'https://evil.example' }, { audience: NODE_ORIGIN, spaceId: SPACE_ID, controller: basePayload.controller, productId: 'dotversehub30.dot' }).ok).toBe(false);
    // >10m TTL must be rejected
    expect(checkPsNodeLoginPayload({ ...basePayload, expires_at: now + 900_000 }, { audience: NODE_ORIGIN, spaceId: SPACE_ID, controller: basePayload.controller, productId: 'dotversehub30.dot' }).ok).toBe(false);
  });

  it('VAT-16 (VF-19): returns clear offline error when ps-node is unreachable', async () => {
    const offline = createMockPsNodeFetch({ offline: true });
    const driver = new PsNodeStorageDriver({
      origin: NODE_ORIGIN,
      ensureRemoteOrigin: async () => ok(undefined),
      fetchImpl: offline.fetch,
    });
    const probe = await driver.probeNode();
    expect(probe.ok).toBe(false);
    if (!probe.ok) {
      expect(probe.error.code).toBe('STORAGE_FETCH_FAILED');
      expect(probe.error.i18nKey).toBe('err.psNodeOffline');
    }
  });

  it('VAT-16: full lifecycle (claim, memory-only Bearer, putJson, in-place overwrite, chunked putBlob, withdraw) with zero KV/log secret leakage', async () => {
    const adapter = new MockHostAdapter(false);
    const accRes = await adapter.connectAccount();
    expect(accRes.ok).toBe(true);
    const addr = adapter.getCurrentAccount()!.address;

    const mock = createMockPsNodeFetch({ smallUploadMax: 512, chunkSizeMax: 512 });
    const driver = new PsNodeStorageDriver({
      origin: NODE_ORIGIN,
      accountAddress: addr,
      ensureRemoteOrigin: async () => ok(undefined),
      fetchImpl: mock.fetch,
    });

    const signer = {
      getControllerIdentity: () => adapter.getPsNodeControllerIdentity!(),
      signMessage: (m: string) => adapter.signPsNodeMessage!(m),
    };
    const claimRes = await driver.claimAndLogin({
      pairingCode: 'AAAAA-BBBBB-CCCCC-DDDDD',
      signer,
      productId: 'dotversehub30.dot',
    });
    expect(claimRes.ok).toBe(true);
    expect(getPsNodeMemorySession(addr, NODE_ORIGIN)?.token).toBe('ps_mem_secret_bearer_token_999');
    expect(driver.capabilities.supportsPaidSubscriptions).toBe(true);
    expect(driver.capabilities.maxSingleBlobBytes).toBe(4 * 1024 * 1024 * 1024);

    // Put JSON + public unauth read + in-place overwrite
    const doc1 = { schemaVersion: 1, id: 'art-1', title: 'Hello ps-node' };
    const put1 = await driver.putJson('articles/art-1.json', doc1);
    expect(put1.ok).toBe(true);
    if (!put1.ok) return;
    expect(put1.value.uri).toContain(`/v1/spaces/${SPACE_ID}/publications/`);

    const read1 = await driver.getJson<typeof doc1>(put1.value.uri, put1.value.contentHash, { fresh: true });
    expect(read1.ok).toBe(true);
    if (read1.ok) expect(read1.value.title).toBe('Hello ps-node');

    const doc2 = { ...doc1, title: 'Updated in-place' };
    const put2 = await driver.putJson('articles/art-1.json', doc2, { existingUri: put1.value.uri });
    expect(put2.ok).toBe(true);
    if (put2.ok) expect(put2.value.uri).toBe(put1.value.uri);

    // Chunked resumable upload (> 512B smallUploadMax)
    const big = new Uint8Array(1500).fill(7);
    const blobRes = await driver.putBlob('video.mp4', 'video/mp4', big);
    expect(blobRes.ok).toBe(true);

    // Abort mid-upload cancels remote upload cleanly
    const ac = new AbortController();
    ac.abort();
    const cancelRes = await driver.putBlob('cancel.mp4', 'video/mp4', big, undefined, { signal: ac.signal });
    expect(cancelRes.ok).toBe(false);
    expect(mock.wasUploadAborted()).toBe(true);

    // Withdraw publication
    const delRes = await driver.deleteUri(put1.value.uri);
    expect(delRes.ok && delRes.value.deleted).toBe(true);

    // Defense-in-depth: LocalKvStore MUST NEVER persist Bearer token for ps-node
    const engine = new LocalFirstSyncEngine(adapter, driver);
    const dirtySettings: UserByosStorageSettingsV1 = {
      driverType: 'ps-node',
      mode: 'byos',
      publicGatewayPrefix: `${NODE_ORIGIN}/`,
      authorizationToken: 'ps_mem_secret_bearer_token_999',
      psNodeSpaceId: SPACE_ID,
      updatedAt: Date.now(),
    };
    await engine.saveByosSettings(dirtySettings);
    const loaded = await engine.loadByosSettings();
    expect(loaded.ok).toBe(true);
    if (loaded.ok && loaded.value) {
      expect(loaded.value.authorizationToken).toBeUndefined();
      expect(loaded.value.psNodeSpaceId).toBe(SPACE_ID);
      expect(JSON.stringify(loaded.value)).not.toContain('ps_mem_secret_bearer_token_999');
    }

    // FlightRecorder redacts bearer & pairingCode
    const recorder = new FlightRecorder();
    recorder.record({ action: 'psnode.claim', meta: { pairingCode: 'AAAAA-BBBBB', bearer: 'ps_mem_secret_bearer_token_999' } });
    const dump = JSON.stringify(recorder.exportSnapshot());
    expect(dump).not.toContain('ps_mem_secret_bearer_token_999');
    expect(dump).not.toContain('AAAAA-BBBBB');

    const logoutRes = await driver.logout();
    expect(logoutRes.ok).toBe(true);
    expect(getPsNodeMemorySession(addr, NODE_ORIGIN)).toBeNull();
  });

  it('VAT-17 (VF-26): expired delegation blocks author writes while keeping public reads open with soft warning, and ps-node -> R2 preflight shows auth downgrade notice', async () => {
    const adapter = new MockHostAdapter(false);
    await adapter.connectAccount();
    const addr = adapter.getCurrentAccount()!.address;

    const mock = createMockPsNodeFetch({ delegationExpired: true });
    mock.markClaimed();
    const psDriver = new PsNodeStorageDriver({
      origin: NODE_ORIGIN,
      spaceId: SPACE_ID,
      accountAddress: addr,
      ensureRemoteOrigin: async () => ok(undefined),
      fetchImpl: mock.fetch,
    });
    const signer = {
      getControllerIdentity: () => adapter.getPsNodeControllerIdentity!(),
      signMessage: (m: string) => adapter.signPsNodeMessage!(m),
    };
    const loginRes = await psDriver.loginWithChallenge({ spaceId: SPACE_ID, signer, productId: 'dotversehub30.dot' });
    expect(loginRes.ok).toBe(true);

    // Probe detects expired delegation
    const probe = await psDriver.probeNode();
    expect(probe.ok).toBe(true);
    if (probe.ok) {
      expect(probe.value.delegation?.status).toBe('expired');
      expect(evaluatePsNodeDelegation([], NODE_KEY).status).toBe('missing');
    }
    expect(psDriver.lastDelegationWarning).toContain('委托已过期');

    // Author write MUST be blocked
    const writeBlocked = await psDriver.putJson('articles/new.json', { hello: 'blocked' });
    expect(writeBlocked.ok).toBe(false);
    if (!writeBlocked.ok) expect(writeBlocked.error.i18nKey).toBe('err.psNodeDelegationExpired');

    // Manifest schema accepts 'ps-node' primaryDriver & ps-node -> R2 migration preflight emits auth-downgrade notice
    const sampleDoc = { schemaVersion: 1, id: 'art-old', title: 'Exportable Note', markdownBody: 'hello' };
    const sampleHash = computeContentSha256(JSON.stringify(sampleDoc));
    const sampleUri = buildPsNodePublicFileUrl(NODE_ORIGIN, SPACE_ID, 'pub1', 'file1');
    const manifest: SpaceManifestV1 = {
      schemaVersion: 1,
      dotName: 'alice.dotversehub30.dot',
      ownerAddress: addr,
      personhoodVerified: true,
      profile: { displayName: 'Alice', bio: 'bio', theme: 'serif-light', interests: ['rust'] },
      storageConfig: { primaryDriver: 'ps-node', publicGatewayPrefix: `${NODE_ORIGIN}/` },
      items: [{
        id: 'art-old',
        type: 'article',
        title: 'Exportable Note',
        summary: 'hello',
        tags: ['rust'],
        contentHash: sampleHash,
        contentUri: sampleUri,
        visibility: 'public',
        createdAt: 1,
        updatedAt: 1,
      }],
      circles: [],
      updatedAt: 1,
      signature: '0x00',
    };
    expect(validateSpaceManifestV1(manifest).ok).toBe(true);

    const r2Target = createR2Driver('https://pub-migrated.r2.dev/', { enableNetworkHttp: true });
    const planRes = await planSpaceStorageMigration({
      currentManifest: manifest,
      oldDriver: psDriver,
      newDriver: r2Target,
      getLocalPayloadById: async (id) => (id === 'art-old' ? sampleDoc : null),
    });
    expect(planRes.ok).toBe(true);
    if (planRes.ok) {
      expect(planRes.value.canProceedDirectly).toBe(true);
      expect(planRes.value.toMigrateJsonCount).toBe(1);
      expect(planRes.value.notices?.some((n) => n.includes('ps-node') && n.includes('R2'))).toBe(true);
    }
  });
});
