import {
  ok,
  validateDynamicExternalUrl,
  validateSpaceManifestV1,
  type AgentDiscoveryFeedV1,
  type AppError,
  type Result,
  type SpaceManifestV1,
  type SpaceRecordV1,
} from '@research/shared-types';
import {
  CANONICAL_HUB_DOMAIN,
  isRemoteOriginSessionGranted,
  matchesInterestsBloom,
  verifyManifestV2,
  type PolkadotProductAdapter,
} from '@research/sdk-adapter';
import type { ExternalContentStorageDriver } from '@research/storage-drivers';
import { hubDiagnostics } from './diagnostics.js';

export interface DiscoveredSpaceCard {
  readonly record: SpaceRecordV1;
  readonly manifest: SpaceManifestV1;
  readonly matchScore: number;
  readonly matchedTags: readonly string[];
  readonly signatureValid: boolean;
  /** True when the space lives on a non-whitelisted custom HTTPS host awaiting explicit click-to-authorize (VF-17). */
  readonly requiresOriginPermission?: boolean;
  readonly remoteOriginHost?: string;
}

export interface DiscoveryQueryOptions {
  readonly queryText?: string;
  readonly requirePoP?: boolean;
  readonly desiredTags?: readonly string[];
  readonly limit?: number;
}

/** Immutable manifest URI cache + negative TTL cache (EC-11) so tab switches & tag filters skip dead gateways. */
const manifestCache = new Map<string, SpaceManifestV1>();
const manifestSeenVersion = new Map<string, number>();
const failedManifestCache = new Map<string, number>();
const FAILED_MANIFEST_TTL_MS = 120_000;

export function clearDiscoveryManifestCaches(): void {
  manifestCache.clear();
  manifestSeenVersion.clear();
  failedManifestCache.clear();
}

function deduplicateLatestSpaces(
  records: readonly SpaceRecordV1[]
): SpaceRecordV1[] {
  const byName = new Map<string, SpaceRecordV1>();
  for (const rec of records) {
    const key = rec.dotName.trim().toLowerCase();
    const prev = byName.get(key);
    if (!prev || rec.updatedAt >= prev.updatedAt) {
      byName.set(key, rec);
    }
  }
  return Array.from(byName.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

async function fetchManifestCached(
  driver: ExternalContentStorageDriver,
  uri: string,
  versionStamp = 0
): Promise<SpaceManifestV1 | null> {
  const cacheKey = `${uri}#${versionStamp}`;
  const cached = manifestCache.get(cacheKey);
  if (cached) return cached;
  const failedAt = failedManifestCache.get(cacheKey);
  if (failedAt !== undefined && Date.now() - failedAt < FAILED_MANIFEST_TTL_MS) {
    return null;
  }
  const prevVersion = manifestSeenVersion.get(uri);
  const needsFresh = prevVersion !== undefined && versionStamp > prevVersion;
  let res = await driver.getJson<unknown>(uri, undefined, needsFresh ? { fresh: true } : undefined);
  if (!res.ok && needsFresh) res = await driver.getJson<unknown>(uri);
  if (!res.ok) {
    failedManifestCache.set(cacheKey, Date.now());
    return null;
  }
  const valid = validateSpaceManifestV1(res.value);
  if (!valid.ok) {
    failedManifestCache.set(cacheKey, Date.now());
    hubDiagnostics.record({
      level: 'warn',
      action: 'discover.skipInvalidManifest',
      ok: false,
      errorCode: valid.error.code,
      message: valid.error.message,
      meta: { uri },
    });
    return null;
  }
  failedManifestCache.delete(cacheKey);
  manifestSeenVersion.set(uri, versionStamp);
  manifestCache.set(cacheKey, valid.value);
  return valid.value;
}

export async function matchAndDiscoverSpaces(
  adapter: PolkadotProductAdapter,
  driver: ExternalContentStorageDriver,
  options: DiscoveryQueryOptions = {}
): Promise<Result<readonly DiscoveredSpaceCard[], AppError>> {
  const recordsRes = await adapter.chain.listSpaceRecords();
  if (!recordsRes.ok) return recordsRes;

  const requirePoP = options.requirePoP ?? true;
  const queryLower = (options.queryText ?? '').trim().toLowerCase();
  const desiredTags = (options.desiredTags ?? []).map((t) =>
    t.trim().toLowerCase()
  );

  const maxCandidates = options.limit ?? 12;
  const pool = deduplicateLatestSpaces(recordsRes.value).filter((rec) => !requirePoP || rec.popVerified);
  if (queryLower) {
    pool.sort((a, b) => {
      const am = a.dotName.toLowerCase().includes(queryLower) ? 1 : 0;
      const bm = b.dotName.toLowerCase().includes(queryLower) ? 1 : 0;
      return bm - am || b.updatedAt - a.updatedAt;
    });
  }
  const candidates = pool.slice(0, Math.max(maxCandidates * 2, 24));

  const cards: DiscoveredSpaceCard[] = [];
  const batchSize = 4;

  for (let i = 0; i < candidates.length && cards.length < maxCandidates; i += batchSize) {
    const slice = candidates.slice(i, i + batchSize);
    const fetched = await Promise.all(
      slice.map(async (rec) => {
        const dynCheck = validateDynamicExternalUrl(rec.manifestUri);
        if (!dynCheck.ok) {
          hubDiagnostics.record({
            level: 'warn', action: 'discover.skipUnsafeUri', ok: false,
            errorCode: dynCheck.error.code, message: dynCheck.error.message, meta: { uri: rec.manifestUri },
          });
          return { rec, manifest: null as SpaceManifestV1 | null, deferredHost: null as string | null };
        }
        // VF-17: Never trigger runtime permission popups during batch Discover loading
        if (!dynCheck.value.isStaticWhitelisted && !isRemoteOriginSessionGranted(rec.manifestUri)) {
          return { rec, manifest: null as SpaceManifestV1 | null, deferredHost: dynCheck.value.hostname };
        }
        return { rec, manifest: await fetchManifestCached(driver, rec.manifestUri, rec.updatedAt), deferredHost: null as string | null };
      })
    );

    for (const { rec, manifest, deferredHost } of fetched) {
      if (deferredHost) {
        if (queryLower && !rec.dotName.toLowerCase().includes(queryLower) && !deferredHost.includes(queryLower)) continue;
        cards.push({
          record: rec,
          manifest: {
            schemaVersion: 1,
            dotName: rec.dotName,
            ownerAddress: rec.owner,
            personhoodVerified: rec.popVerified,
            profile: { displayName: rec.dotName, bio: `Custom host: ${deferredHost}`, theme: 'serif-light', interests: [] },
            storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: `https://${deferredHost}/` },
            items: [],
            circles: [],
            updatedAt: rec.updatedAt,
            signature: '',
          },
          matchScore: rec.popVerified ? 20 : 5,
          matchedTags: [],
          signatureValid: false,
          requiresOriginPermission: true,
          remoteOriginHost: deferredHost,
        });
        continue;
      }
      if (!manifest) continue;
      const allSpaceTags = new Set<string>(
        manifest.profile.interests.map((t) => t.toLowerCase())
      );
      for (const item of manifest.items) {
        for (const t of item.tags) allSpaceTags.add(t.toLowerCase());
      }

      const matchedTags: string[] = [];
      for (const dt of desiredTags) {
        if (
          dt &&
          (allSpaceTags.has(dt) || matchesInterestsBloom(rec.interestsBloom, dt))
        ) {
          matchedTags.push(dt);
        }
      }

      if (queryLower) {
        const hay = [
          manifest.dotName,
          manifest.profile.displayName,
          manifest.profile.bio,
          ...(manifest.profile.readingNow ?? []),
          ...Array.from(allSpaceTags),
          ...manifest.items.map((item) => `${item.title} ${item.summary}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(queryLower)) continue;
      }

      const signatureValid = verifyManifestV2(manifest).ok;
      const matchScore =
        matchedTags.length * 25 +
        (rec.popVerified ? 20 : 0) +
        (signatureValid ? 10 : 0) +
        manifest.items.length * 10;

      cards.push({ record: rec, manifest, matchScore, matchedTags, signatureValid });
    }
  }

  const byDotName = new Map<string, DiscoveredSpaceCard>();
  for (const card of cards) {
    const key = card.manifest.dotName.trim().toLowerCase();
    const prev = byDotName.get(key);
    if (!prev) {
      byDotName.set(key, card);
      continue;
    }
    const cardCanonical = card.record.dotName.trim().toLowerCase() === key;
    const prevCanonical = prev.record.dotName.trim().toLowerCase() === key;
    if (
      (cardCanonical && !prevCanonical) ||
      (cardCanonical === prevCanonical && card.manifest.updatedAt > prev.manifest.updatedAt)
    ) {
      byDotName.set(key, card);
    }
  }
  const deduped = Array.from(byDotName.values());
  deduped.sort((a, b) => b.matchScore - a.matchScore);
  return ok(deduped);
}

function followingKey(adapter: PolkadotProductAdapter): string {
  const addr = adapter.getCurrentAccount()?.address ?? 'anonymous';
  return `acct:${addr}:following-dots`;
}

export async function loadFollowingDots(
  adapter: PolkadotProductAdapter
): Promise<readonly string[]> {
  const res = await adapter.localKv.getJSON<readonly string[]>(followingKey(adapter));
  return res.ok && Array.isArray(res.value) ? res.value : [];
}

export async function toggleFollowDot(
  adapter: PolkadotProductAdapter,
  dotName: string
): Promise<readonly string[]> {
  const clean = dotName.trim().toLowerCase();
  const current = await loadFollowingDots(adapter);
  const next = current.includes(clean)
    ? current.filter((d) => d !== clean)
    : [clean, ...current];
  await adapter.localKv.setJSON(followingKey(adapter), next);
  return next;
}

/** F-21: Build standardized AI Agent discovery feed JSON from verified spaces. */
export function buildAgentDiscoveryFeed(
  cards: readonly DiscoveredSpaceCard[],
  queryTags: readonly string[] = []
): AgentDiscoveryFeedV1 {
  return {
    schemaVersion: 1,
    generatedAt: Date.now(),
    hubDomain: CANONICAL_HUB_DOMAIN,
    queryTags,
    totalVerifiedSpaces: cards.length,
    spaces: cards.map((c) => ({
      dotName: c.manifest.dotName,
      ownerAddress: c.manifest.ownerAddress,
      displayName: c.manifest.profile.displayName,
      bio: c.manifest.profile.bio,
      popVerified: c.record.popVerified,
      manifestUri: c.record.manifestUri,
      manifestSignatureValid: c.signatureValid,
      primaryDriver: c.manifest.storageConfig.primaryDriver,
      interests: c.manifest.profile.interests,
      readingNow: c.manifest.profile.readingNow ?? [],
      itemCount: c.manifest.items.length,
      similarityScore: c.matchScore,
    })),
  };
}
