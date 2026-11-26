import {
  validateDynamicExternalUrl,
  validateExternalGatewayUrl,
  type StorageDriverType,
} from '@research/shared-types';
import type { ExternalContentStorageDriver } from './whitelisted-drivers.js';
import { uriBelongsToGateway } from './storage-audit.js';

const MARKDOWN_FIELDS = ['markdownBody', 'bodyMarkdown', 'descriptionMarkdown', 'captionMarkdown'] as const;
const MARKDOWN_URL_RE = /!\[[^\]]*\]\((https:\/\/[^\s)]+)\)/g;

function isPlaceholderDemoUri(uri: string): boolean {
  return (
    uri.startsWith('https://pub-demo.r2.dev/') ||
    uri.startsWith('https://gateway.pinata.cloud/ipfs/bafybeipinm1demo')
  );
}

/**
 * Only migrate user self-hosted media URLs (on static BYOS gateways or the active custom-domain source gateway)
 * that do NOT already live on the target storage.
 * Third-party embeds (YouTube, Bilibili, manual drive.google.com/file/d/ links) are preserved untouched.
 */
export function isMigratableMediaUri(
  uri: string,
  targetGatewayPrefix: string,
  targetDriverType: StorageDriverType,
  sourceGatewayPrefix?: string,
  sourceDriverType?: StorageDriverType
): boolean {
  const clean = uri.trim();
  if (!clean.startsWith('https://')) return false;
  if (clean.includes('drive.google.com/file/d/')) return false;
  if (isPlaceholderDemoUri(clean)) return false;
  if (uriBelongsToGateway(clean, targetGatewayPrefix, targetDriverType)) return false;
  if (
    sourceGatewayPrefix &&
    sourceDriverType &&
    uriBelongsToGateway(clean, sourceGatewayPrefix, sourceDriverType)
  ) {
    return validateDynamicExternalUrl(clean).ok;
  }
  return validateExternalGatewayUrl(clean).ok;
}

export function collectAllMediaUrisFromDoc(doc: unknown): readonly string[] {
  if (!doc || typeof doc !== 'object') return [];
  const rec = doc as Record<string, unknown>;
  const found = new Set<string>();

  for (const key of ['videoUri', 'posterUri'] as const) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) found.add(val.trim());
  }
  for (const arrKey of ['attachments', 'mediaItems'] as const) {
    const arr = rec[arrKey];
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (item && typeof item === 'object' && typeof (item as { uri?: unknown }).uri === 'string') {
          const u = (item as { uri: string }).uri.trim();
          if (u) found.add(u);
        }
      }
    }
  }
  for (const mdKey of MARKDOWN_FIELDS) {
    const md = rec[mdKey];
    if (typeof md === 'string' && md) {
      for (const match of md.matchAll(MARKDOWN_URL_RE)) {
        if (match[1]) found.add(match[1].trim());
      }
    }
  }
  return Array.from(found);
}

function replaceAllOccurrences(text: string, urlMap: ReadonlyMap<string, string>): string {
  let out = text;
  for (const [oldUri, newUri] of urlMap.entries()) {
    if (out.includes(oldUri)) out = out.split(oldUri).join(newUri);
  }
  return out;
}

export function rewriteMediaUrisInDoc<T>(doc: T, urlMap: ReadonlyMap<string, string>): T {
  if (!doc || typeof doc !== 'object' || urlMap.size === 0) return doc;
  const clone: Record<string, unknown> = { ...(doc as Record<string, unknown>) };

  for (const key of ['videoUri', 'posterUri'] as const) {
    const val = clone[key];
    if (typeof val === 'string' && urlMap.has(val.trim())) {
      clone[key] = urlMap.get(val.trim());
    }
  }
  for (const arrKey of ['attachments', 'mediaItems'] as const) {
    const arr = clone[arrKey];
    if (Array.isArray(arr)) {
      clone[arrKey] = arr.map((item) => {
        if (item && typeof item === 'object' && typeof (item as { uri?: unknown }).uri === 'string') {
          const u = (item as { uri: string }).uri.trim();
          if (urlMap.has(u)) return { ...(item as Record<string, unknown>), uri: urlMap.get(u) };
        }
        return item;
      });
    }
  }
  for (const mdKey of MARKDOWN_FIELDS) {
    const md = clone[mdKey];
    if (typeof md === 'string' && md) {
      clone[mdKey] = replaceAllOccurrences(md, urlMap);
    }
  }
  return clone as T;
}

function inferFileNameFromUri(uri: string, mimeType: string): string {
  try {
    const pathname = new URL(uri).pathname;
    const base = pathname.split('/').filter(Boolean).pop() ?? 'media';
    if (base.includes('.')) return base.slice(-48);
  } catch { /* fallback below */ }
  const ext = mimeType.includes('png')
    ? 'png'
    : mimeType.includes('jpeg') || mimeType.includes('jpg')
      ? 'jpg'
      : mimeType.includes('webp')
        ? 'webp'
        : mimeType.includes('mp4')
          ? 'mp4'
          : mimeType.includes('webm')
            ? 'webm'
            : 'bin';
  return `migrated-asset.${ext}`;
}

export async function migrateDocumentMediaAssets(params: {
  readonly doc: unknown;
  readonly oldDriver?: ExternalContentStorageDriver;
  readonly newDriver: ExternalContentStorageDriver;
  readonly migratedUrlMap: Map<string, string>;
  readonly warnings: string[];
  readonly skipMediaUris?: ReadonlySet<string>;
}): Promise<{ readonly rewrittenDoc: unknown; readonly uploadedCount: number; readonly uploadedBytes: number }> {
  if (!params.newDriver.isByosLive || typeof globalThis.fetch !== 'function') {
    return { rewrittenDoc: params.doc, uploadedCount: 0, uploadedBytes: 0 };
  }
  const mediaUris = collectAllMediaUrisFromDoc(params.doc).filter(
    (u) =>
      !params.skipMediaUris?.has(u) &&
      isMigratableMediaUri(
        u,
        params.newDriver.gatewayPrefix,
        params.newDriver.driverType,
        params.oldDriver?.gatewayPrefix,
        params.oldDriver?.driverType
      )
  );
  if (mediaUris.length === 0) {
    return { rewrittenDoc: params.doc, uploadedCount: 0, uploadedBytes: 0 };
  }

  let uploadedCount = 0;
  let uploadedBytes = 0;

  for (const oldUri of mediaUris) {
    if (params.migratedUrlMap.has(oldUri)) continue;
    try {
      const resp = await globalThis.fetch(oldUri, {
        method: 'GET',
        redirect: 'follow',
        ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? { signal: AbortSignal.timeout(25_000) }
          : {}),
      });
      if (!resp.ok) {
        params.warnings.push(`媒体文件读取失败 (HTTP ${resp.status})，已保留原链接: ${oldUri}`);
        continue;
      }
      const bytes = new Uint8Array(await resp.arrayBuffer());
      if (bytes.byteLength === 0) {
        params.warnings.push(`媒体文件为空，已保留原链接: ${oldUri}`);
        continue;
      }
      const mimeType = resp.headers.get('content-type')?.split(';')[0]?.trim() || 'application/octet-stream';
      const fileName = inferFileNameFromUri(oldUri, mimeType);
      const putRes = await params.newDriver.putBlob(fileName, mimeType, bytes);
      if (!putRes.ok) {
        params.warnings.push(`媒体文件上传新存储失败 (${putRes.error.message})，已保留原链接: ${oldUri}`);
        continue;
      }
      params.migratedUrlMap.set(oldUri, putRes.value.uri);
      uploadedCount += 1;
      uploadedBytes += putRes.value.byteLength;
    } catch {
      params.warnings.push(`媒体文件迁移网络异常，已保留原链接: ${oldUri}`);
    }
  }

  return {
    rewrittenDoc: rewriteMediaUrisInDoc(params.doc, params.migratedUrlMap),
    uploadedCount,
    uploadedBytes,
  };
}
