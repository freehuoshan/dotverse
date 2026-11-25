import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, type LocalKvStoreAdapter } from '@research/sdk-adapter';

export const STREAM_HASH_BLOCK_BYTES = 1024 * 1024; // 1 MiB slice (VF-10 / ADR-007)
export const CHECKPOINT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

export type BlobSource = Blob | Uint8Array;

export interface UploadedPartRecord {
  readonly partNumber: number;
  readonly etag: string;
}

export interface UploadCheckpointV1 {
  readonly schemaVersion: 1;
  readonly uploadId: string;
  readonly objectKey: string;
  readonly fileHash: string;
  readonly fileSize: number;
  readonly partSize: number;
  readonly completedParts: readonly UploadedPartRecord[];
  readonly createdAt: number;
}

export interface UploadCheckpointStore {
  load(key: string): Promise<UploadCheckpointV1 | null>;
  save(key: string, cp: UploadCheckpointV1): Promise<void>;
  remove(key: string): Promise<void>;
}

export function getBlobSourceSize(source: BlobSource): number {
  return source instanceof Uint8Array ? source.byteLength : source.size;
}

export async function readBlobSourceSlice(
  source: BlobSource,
  start: number,
  end: number
): Promise<Uint8Array> {
  if (source instanceof Uint8Array) {
    return source.subarray(start, end);
  }
  const ab = await source.slice(start, end).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * V2.0 Streaming 1 MiB Chunked SHA-256 (ADR-007 / VF-10 / VAT-04).
 * Never loads large multi-hundred-MB videos fully into memory and yields to the
 * browser event loop between slices so progress bars and pause/cancel buttons stay responsive.
 */
export async function streamSha256Blob(
  source: BlobSource,
  options?: {
    readonly signal?: AbortSignal;
    readonly onProgress?: (doneBytes: number, totalBytes: number) => void;
    readonly blockBytes?: number;
  }
): Promise<string> {
  const total = getBlobSourceSize(source);
  const blockSize = Math.max(64 * 1024, options?.blockBytes ?? STREAM_HASH_BLOCK_BYTES);
  const hasher = sha256.create();
  try {
    options?.onProgress?.(0, total);
    for (let offset = 0; offset < total; offset += blockSize) {
      options?.signal?.throwIfAborted();
      const end = Math.min(total, offset + blockSize);
      const chunk = await readBlobSourceSlice(source, offset, end);
      options?.signal?.throwIfAborted();
      hasher.update(chunk);
      options?.onProgress?.(end, total);
      if (end < total) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    options?.signal?.throwIfAborted();
    return bytesToHex(hasher.digest());
  } finally {
    hasher.destroy();
  }
}

/**
 * Computes an account-, target-bucket-, content-hash-, and file-size-scoped checkpoint key (VF-12 / VF-14).
 * Changing accounts, changing buckets, or modifying even 1 byte of a same-named file produces a brand-new key.
 */
export function buildUploadCheckpointKey(
  accountAddress: string,
  driverPrefix: string,
  fileHashHex: string,
  fileSize: number
): string {
  const scope = `${driverPrefix.trim()}|${fileHashHex.toLowerCase()}|${fileSize}`;
  const digest = bytesToHex(sha256(new TextEncoder().encode(scope))).slice(0, 32);
  return `acct:${accountAddress.trim() || 'anon'}:upload-cp:${digest}`;
}

function isValidCheckpoint(raw: unknown, nowMs: number): raw is UploadCheckpointV1 {
  if (!raw || typeof raw !== 'object') return false;
  const cp = raw as Record<string, unknown>;
  if (
    cp.schemaVersion !== 1 ||
    typeof cp.uploadId !== 'string' ||
    !cp.uploadId ||
    typeof cp.objectKey !== 'string' ||
    !cp.objectKey ||
    typeof cp.fileHash !== 'string' ||
    typeof cp.fileSize !== 'number' ||
    typeof cp.partSize !== 'number' ||
    typeof cp.createdAt !== 'number' ||
    !Array.isArray(cp.completedParts)
  ) {
    return false;
  }
  // Reject expired (>24h) or clock-rollback checkpoints (VF-25)
  if (nowMs - cp.createdAt > CHECKPOINT_TTL_MS) return false;
  if (cp.createdAt > nowMs + CLOCK_SKEW_TOLERANCE_MS) return false;
  return cp.completedParts.every(
    (p) =>
      p &&
      typeof p === 'object' &&
      typeof (p as Record<string, unknown>).partNumber === 'number' &&
      typeof (p as Record<string, unknown>).etag === 'string'
  );
}

/** Creates an account-isolated checkpoint store backed by Host LocalKvStore (with in-memory mirror). */
export function createKvUploadCheckpointStore(kv?: LocalKvStoreAdapter): UploadCheckpointStore {
  const memory = new Map<string, UploadCheckpointV1>();
  return {
    async load(key: string): Promise<UploadCheckpointV1 | null> {
      const now = Date.now();
      const mem = memory.get(key);
      if (mem) {
        if (isValidCheckpoint(mem, now)) return mem;
        memory.delete(key);
      }
      if (!kv) return null;
      const res = await kv.getJSON<unknown>(key);
      if (!res.ok || !res.value) return null;
      if (!isValidCheckpoint(res.value, now)) {
        void kv.remove(key);
        return null;
      }
      memory.set(key, res.value);
      return res.value;
    },
    async save(key: string, cp: UploadCheckpointV1): Promise<void> {
      memory.set(key, cp);
      if (kv) {
        await kv.setJSON(key, cp).catch(() => null);
      }
    },
    async remove(key: string): Promise<void> {
      memory.delete(key);
      if (kv) {
        await kv.remove(key).catch(() => null);
      }
    },
  };
}
