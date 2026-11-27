import { appErr, canonicalizeJson, ok, type AppError, type Result } from '@research/shared-types';
import { bytesToHex, randomBytes } from '@research/sdk-adapter';

export interface PsNodeSignature {
  readonly alg: 'sr25519-substrate-bytes' | 'ed25519';
  readonly key: string;
  readonly value: string;
}

export interface PsNodeControllerEntry {
  readonly key: string;
  readonly alg: 'sr25519-substrate-bytes' | 'ed25519';
  readonly label?: string;
}

export interface PsNodeDelegationEntry {
  readonly key: string;
  readonly origin: string;
  readonly scopes: readonly string[];
  readonly not_before: number;
  readonly expires_at: number;
}

export interface PsNodeSpaceRecord {
  readonly v: 1;
  readonly type: 'space.record';
  readonly seq: number;
  readonly space_id?: string;
  readonly prev?: string;
  readonly salt?: string;
  readonly created_at: number;
  readonly controllers: readonly PsNodeControllerEntry[];
  readonly nodes: readonly PsNodeDelegationEntry[];
  readonly sig?: PsNodeSignature;
}

export interface PsNodeAuthLoginPayload {
  readonly v: 1;
  readonly type: 'auth.login';
  readonly audience: string;
  readonly space_id: string;
  readonly controller: string;
  readonly product_id: string;
  readonly intent: 'admin.login';
  readonly scopes: readonly string[];
  readonly nonce: string;
  readonly issued_at: number;
  readonly expires_at: number;
}

export interface PsNodeDelegationCheck {
  readonly status: 'valid' | 'expired' | 'not-yet-valid' | 'missing';
  readonly latestSeq: number;
  readonly notBefore?: number;
  readonly expiresAt?: number;
}

export interface PsNodeInfo {
  readonly software: { readonly name: string; readonly version: string };
  readonly protocol_versions: readonly number[];
  readonly node_key: string;
  readonly public_origin: string;
  readonly claimed: boolean;
  readonly space_id?: string;
  readonly insecure_http?: boolean;
  readonly capabilities?: {
    readonly subscriptions?: boolean;
    readonly idempotency?: boolean;
    readonly atomic_publish_visibility?: boolean;
  };
  readonly limits: {
    readonly max_file_size: number;
    readonly small_upload_max: number;
    readonly chunk_size_max: number;
  };
  readonly time: number;
}

export interface PsNodeClaimReceipt {
  readonly space_id: string;
  readonly space_seq: number;
  readonly space_head: string;
}

export interface PsNodeSessionInfo {
  readonly session_id: string;
  readonly space_id: string;
  readonly controller: string;
  readonly scopes: readonly string[];
  readonly created_at: number;
  readonly expires_at: number;
  readonly idle_expires_at: number;
}

export interface PsNodeStoredFile {
  readonly hash: string;
  readonly size: number;
  readonly media_type: string;
  readonly created_at: number;
}

export interface PsNodeUploadState {
  readonly upload_id: string;
  readonly state: string;
  readonly size: number;
  readonly offset: number;
  readonly chunk_size_max: number;
  readonly expires_at: number;
}

export interface PsNodePublicationFile {
  readonly file_id?: string;
  readonly role: 'main' | 'attachment' | 'cover' | 'preview';
  readonly name: string;
  readonly hash: string;
}

export interface PsNodePublication {
  readonly pub_id: string;
  readonly visibility: string;
  readonly draft?: { readonly files?: readonly PsNodePublicationFile[] };
  readonly published?: { readonly files?: readonly PsNodePublicationFile[] };
}

const LOGIN_PAYLOAD_EXACT_KEYS = new Set([
  'v', 'type', 'audience', 'space_id', 'controller', 'product_id',
  'intent', 'scopes', 'nonce', 'issued_at', 'expires_at',
]);
const ALLOWED_ADMIN_SCOPES = new Set(['content.read_private', 'content.write', 'node.admin']);
const HEX_64_RE = /^[0-9a-f]{64}$/;
const MAX_CHALLENGE_TTL_MS = 10 * 60 * 1000;
const PUBLIC_FILE_RE = /^\/v1\/spaces\/([^/]+)\/publications\/([^/]+)\/files\/([^/]+)$/;

/** Builds canonical ps-node signing input: `personal-space:v1:<type>\n<JCS(without sig)>`. */
export function buildPsNodeSigningMessage(
  obj: Record<string, unknown> & { readonly type: string }
): Result<string, AppError> {
  const { sig: _sig, ...rest } = obj;
  const jcs = canonicalizeJson(rest);
  if (!jcs.ok) return jcs;
  return ok(`personal-space:v1:${obj.type}\n${jcs.value}`);
}

/** Constructs an unsigned genesis `space.record` (`seq: 0`) ready for controller signing & `/v1/setup/claim`. */
export function buildPsNodeGenesisRecord(params: {
  readonly controllerKey: string;
  readonly controllerAlg: 'sr25519-substrate-bytes' | 'ed25519';
  readonly productId: string;
  readonly nodeKey: string;
  readonly origin: string;
  readonly validityDays?: number;
  readonly nowMs?: number;
}): PsNodeSpaceRecord {
  const now = params.nowMs ?? Date.now();
  const days = Math.min(390, Math.max(1, params.validityDays ?? 180));
  return {
    v: 1,
    type: 'space.record',
    seq: 0,
    salt: bytesToHex(randomBytes(16)),
    created_at: now,
    controllers: [{ key: params.controllerKey, alg: params.controllerAlg, label: params.productId }],
    nodes: [{
      key: params.nodeKey,
      origin: params.origin,
      scopes: ['catalog.sign'],
      not_before: now - 60_000,
      expires_at: now + days * 86_400_000,
    }],
  };
}

/**
 * Strict client-side login challenge validation per `authentication.md` §2.3:
 * rejects unknown fields, wrong audience/space/controller/product/intent, unsorted/invalid scopes, or >10m TTL.
 */
export function checkPsNodeLoginPayload(
  raw: unknown,
  expected: {
    readonly audience: string;
    readonly spaceId: string;
    readonly controller: string;
    readonly productId: string;
  }
): Result<PsNodeAuthLoginPayload, AppError> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战负载不是有效对象');
  }
  const rec = raw as Record<string, unknown>;
  const keys = Object.keys(rec);
  if (keys.length !== LOGIN_PAYLOAD_EXACT_KEYS.size || !keys.every((k) => LOGIN_PAYLOAD_EXACT_KEYS.has(k))) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战包含非法或未知字段，拒绝签名');
  }
  if (rec['v'] !== 1 || rec['type'] !== 'auth.login') {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战类型或版本不匹配');
  }
  if (rec['audience'] !== expected.audience) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战 audience 与当前节点域名不一致，疑似跨节点重放');
  }
  if (rec['space_id'] !== expected.spaceId || rec['controller'] !== expected.controller || rec['product_id'] !== expected.productId) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战 space_id / controller / product_id 不匹配');
  }
  if (rec['intent'] !== 'admin.login') {
    return appErr('INVALID_SCHEMA', `不支持的 ps-node 登录意图: ${String(rec['intent'])}`);
  }
  if (typeof rec['nonce'] !== 'string' || !HEX_64_RE.test(rec['nonce'])) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战 nonce 格式非法');
  }
  const scopes = rec['scopes'];
  if (!Array.isArray(scopes) || scopes.length === 0 || !scopes.every((s) => typeof s === 'string' && ALLOWED_ADMIN_SCOPES.has(s))) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战 scopes 含未授权作用域');
  }
  for (let i = 1; i < scopes.length; i += 1) {
    if ((scopes[i - 1] as string) >= (scopes[i] as string)) {
      return appErr('INVALID_SCHEMA', 'ps-node 登录挑战 scopes 未严格升序去重');
    }
  }
  const issuedAt = rec['issued_at'];
  const expiresAt = rec['expires_at'];
  if (typeof issuedAt !== 'number' || typeof expiresAt !== 'number' || !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt)) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战时间戳无效');
  }
  if (expiresAt <= issuedAt || expiresAt - issuedAt > MAX_CHALLENGE_TTL_MS) {
    return appErr('INVALID_SCHEMA', 'ps-node 登录挑战有效期超过 10 分钟安全上限');
  }
  return ok(rec as unknown as PsNodeAuthLoginPayload);
}

/** Evaluates whether the node's delegation in the latest `space.record` is valid at `nowMs` (`VF-26`). */
export function evaluatePsNodeDelegation(
  records: readonly PsNodeSpaceRecord[],
  nodeKey: string,
  nowMs = Date.now()
): PsNodeDelegationCheck {
  if (records.length === 0) return { status: 'missing', latestSeq: -1 };
  const latest = [...records].sort((a, b) => a.seq - b.seq)[records.length - 1]!;
  const entry = latest.nodes.find((n) => n.key === nodeKey);
  if (!entry) return { status: 'missing', latestSeq: latest.seq };
  if (nowMs < entry.not_before) {
    return { status: 'not-yet-valid', latestSeq: latest.seq, notBefore: entry.not_before, expiresAt: entry.expires_at };
  }
  if (nowMs >= entry.expires_at) {
    return { status: 'expired', latestSeq: latest.seq, notBefore: entry.not_before, expiresAt: entry.expires_at };
  }
  return { status: 'valid', latestSeq: latest.seq, notBefore: entry.not_before, expiresAt: entry.expires_at };
}

export function buildPsNodePublicFileUrl(origin: string, spaceId: string, pubId: string, fileId: string): string {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  return `${cleanOrigin}/v1/spaces/${encodeURIComponent(spaceId)}/publications/${encodeURIComponent(pubId)}/files/${encodeURIComponent(fileId)}`;
}

export function parsePsNodePublicFileUrl(
  uri: string
): { readonly origin: string; readonly spaceId: string; readonly pubId: string; readonly fileId: string } | null {
  try {
    const parsed = new URL(uri.trim());
    const match = PUBLIC_FILE_RE.exec(parsed.pathname);
    if (!match?.[1] || !match[2] || !match[3]) return null;
    return {
      origin: parsed.origin,
      spaceId: decodeURIComponent(match[1]),
      pubId: decodeURIComponent(match[2]),
      fileId: decodeURIComponent(match[3]),
    };
  } catch {
    return null;
  }
}
