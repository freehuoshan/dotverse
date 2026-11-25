import {
  appErr,
  ok,
  validateSpaceManifestV1,
  type AppError,
  type ArticleDocumentV1,
  type BookListDocumentV1,
  type BookNoteDocumentV1,
  type ContentIndexEntryV1,
  type EncryptedPayloadEnvelopeV1,
  type MediaPostDocumentV1,
  type Result,
  type ShortPostDocumentV1,
  type SpaceManifestV1,
  type SpaceRecordV1,
  type VideoPostDocumentV1,
} from '@research/shared-types';
import {
  CANONICAL_HUB_DOMAIN,
  computeNamehash,
  type PolkadotProductAdapter,
} from '@research/sdk-adapter';
import { computeContentSha256, createArweaveDriver } from '@research/storage-drivers';

export interface ResolvedStandaloneSpace {
  readonly record: SpaceRecordV1;
  readonly manifest: SpaceManifestV1;
}

export type ReadOnlySpaceDocument =
  | ArticleDocumentV1
  | BookNoteDocumentV1
  | BookListDocumentV1
  | MediaPostDocumentV1
  | ShortPostDocumentV1
  | VideoPostDocumentV1
  | EncryptedPayloadEnvelopeV1;

const HUB_SHELL_DOMAINS = new Set([
  CANONICAL_HUB_DOMAIN,
  `app.${CANONICAL_HUB_DOMAIN}`,
  'yourapp.dot',
]);

function extractDotFromUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    const param = url.searchParams.get('space') ?? url.searchParams.get('dot');
    if (param && param.trim().toLowerCase().endsWith('.dot')) {
      return param.trim().toLowerCase();
    }
    if (url.hash && url.hash.length > 2) {
      const hashCandidate = decodeURIComponent(url.hash.replace(/^#\/?/, ''))
        .trim()
        .toLowerCase();
      if (hashCandidate.endsWith('.dot') && !HUB_SHELL_DOMAINS.has(hashCandidate)) {
        return hashCandidate;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Determines whether the single-domain DotVerse app should boot directly in
 * pure read-only Personal Space Mode (zero wallet popups) for a target `.dot` space.
 */
export function detectStandaloneSpaceTarget(
  locationHref = typeof globalThis.location !== 'undefined' ? globalThis.location.href : '',
  hostProductDomain?: string | null
): string | null {
  if (locationHref) {
    const fromLocation = extractDotFromUrl(locationHref);
    if (fromLocation) return fromLocation;
  }

  if (typeof document !== 'undefined' && document.referrer) {
    const fromReferrer = extractDotFromUrl(document.referrer);
    if (fromReferrer) return fromReferrer;
  }

  if (hostProductDomain) {
    const cleanHost = hostProductDomain.trim().toLowerCase();
    if (cleanHost.endsWith('.dot') && !HUB_SHELL_DOMAINS.has(cleanHost)) {
      return cleanHost;
    }
  }

  if (locationHref) {
    try {
      const url = new URL(locationHref);
      if (url.hostname.endsWith('.dev-dot.li')) {
        const prefix = url.hostname
          .replace(/\.app\.dev-dot\.li$/i, '')
          .replace(/\.dev-dot\.li$/i, '')
          .toLowerCase();
        const candidate = `${prefix}.dot`;
        if (prefix && !HUB_SHELL_DOMAINS.has(candidate)) {
          return candidate;
        }
      }
    } catch {
      // ignore malformed href
    }
  }

  return null;
}

function createReadOnlyDriver(adapter: PolkadotProductAdapter) {
  return createArweaveDriver('https://arweave.net/', {
    onChainMirror: {
      put: (uri, json) => adapter.chain.putContentBlob(uri, json),
      get: (uri) => adapter.chain.getContentBlob(uri),
    },
  });
}

export async function resolveReadOnlySpace(
  adapter: PolkadotProductAdapter,
  dotName: string
): Promise<Result<ResolvedStandaloneSpace, AppError>> {
  const nodeRes = computeNamehash(dotName);
  if (!nodeRes.ok) return nodeRes;

  const recRes = await adapter.chain.getSpaceRecord(nodeRes.value);
  if (!recRes.ok) return recRes;
  if (!recRes.value) {
    return appErr('STORAGE_FETCH_FAILED', `未在链上找到空间「${dotName}」的公开记录`);
  }

  const reader = createReadOnlyDriver(adapter);
  const manifestRes = await reader.getJson<unknown>(recRes.value.manifestUri);
  if (!manifestRes.ok) return manifestRes;

  const validRes = validateSpaceManifestV1(manifestRes.value);
  if (!validRes.ok) return validRes;

  return ok({ record: recRes.value, manifest: validRes.value });
}

export async function verifyAndReadSpaceContent(
  adapter: PolkadotProductAdapter,
  entry: ContentIndexEntryV1
): Promise<Result<ReadOnlySpaceDocument, AppError>> {
  const reader = createReadOnlyDriver(adapter);
  const rawRes = await reader.getJson<ReadOnlySpaceDocument>(entry.contentUri, entry.contentHash);
  if (!rawRes.ok) return rawRes;

  const actualHash = computeContentSha256(JSON.stringify(rawRes.value));
  if (actualHash !== entry.contentHash) {
    return appErr('INVALID_SCHEMA', `内容指纹校验未通过 (${entry.id})`);
  }
  return ok(rawRes.value);
}
