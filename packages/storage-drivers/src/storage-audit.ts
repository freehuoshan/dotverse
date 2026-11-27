import type {
  SpaceManifestV1,
  StorageDriverType,
  UserByosStorageSettingsV1,
} from '@research/shared-types';

export interface StorageConsistencyReportV1 {
  readonly totalItems: number;
  readonly itemsOnActiveStorage: number;
  readonly itemsOnLegacyStorage: number;
  readonly legacyItemIds: readonly string[];
  readonly legacyOrigins: readonly string[];
  readonly needsMigration: boolean;
}

export function normalizeGatewayPrefix(
  gatewayPrefix: string,
  driverType: StorageDriverType
): string {
  const clean = gatewayPrefix.trim();
  if (driverType === 'gdrive') return clean.replace(/\/+$/, '');
  return clean.endsWith('/') ? clean : `${clean}/`;
}

/**
 * Checks whether a stored object URI belongs to the active storage gateway.
 * Prevents cross-storage overwrites or accidental foreign delete attempts after switching providers.
 */
export function uriBelongsToGateway(
  uri: string,
  gatewayPrefix: string,
  driverType: StorageDriverType
): boolean {
  const cleanUri = uri.trim();
  const norm = normalizeGatewayPrefix(gatewayPrefix, driverType);
  if (!cleanUri || !norm) return false;
  if (driverType === 'gdrive') {
    if (cleanUri.startsWith(norm)) return true;
    // DotVerse-uploaded Google Drive images resolve via lh3.googleusercontent.com/d/<fileId>
    return cleanUri.startsWith('https://lh3.googleusercontent.com/d/');
  }
  if (driverType === 'ipfs') {
    if (cleanUri.startsWith(norm)) return true;
    return /\/ipfs\/[a-zA-Z0-9]{16,}/.test(cleanUri) || cleanUri.startsWith('ipfs://');
  }
  return cleanUri.startsWith(norm);
}

/**
 * Strict check for JSON in-place overwrite (`existingUri`):
 * must match the exact active gateway/script URL (never a foreign provider or image host).
 */
export function canOverwriteUriInPlace(
  existingUri: string | undefined,
  gatewayPrefix: string,
  driverType: StorageDriverType
): boolean {
  if (!existingUri) return false;
  const cleanUri = existingUri.trim();
  const norm = normalizeGatewayPrefix(gatewayPrefix, driverType);
  if (!cleanUri || !norm) return false;
  if (driverType === 'gdrive') {
    return cleanUri.startsWith(`${norm}?`) || cleanUri.startsWith(`${norm}/`);
  }
  if (driverType === 'r2') {
    return cleanUri.startsWith(norm);
  }
  if (driverType === 'ps-node') {
    return cleanUri.startsWith(norm) && /\/v1\/spaces\/[^/]+\/publications\/[^/]+\/files\/[^/]+$/.test(cleanUri);
  }
  return false;
}

function extractOriginLabel(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri.slice(0, 32);
  }
}

/**
 * Audits all items in a SpaceManifestV1 against the user's currently active BYOS configuration.
 * Detects items left on a previous storage provider after switching without migrating.
 */
export function inspectSpaceStorageConsistency(
  manifest: SpaceManifestV1 | null,
  activeSettings: UserByosStorageSettingsV1 | null
): StorageConsistencyReportV1 {
  if (!manifest || manifest.items.length === 0) {
    return {
      totalItems: 0,
      itemsOnActiveStorage: 0,
      itemsOnLegacyStorage: 0,
      legacyItemIds: [],
      legacyOrigins: [],
      needsMigration: false,
    };
  }
  const activeDriver = activeSettings?.mode === 'byos' ? activeSettings.driverType : null;
  const activePrefix = activeSettings?.mode === 'byos' ? activeSettings.publicGatewayPrefix : '';
  if (!activeDriver || !activePrefix) {
    return {
      totalItems: manifest.items.length,
      itemsOnActiveStorage: manifest.items.length,
      itemsOnLegacyStorage: 0,
      legacyItemIds: [],
      legacyOrigins: [],
      needsMigration: false,
    };
  }

  const legacyItemIds: string[] = [];
  const legacyOriginsSet = new Set<string>();
  let onActive = 0;

  for (const item of manifest.items) {
    if (uriBelongsToGateway(item.contentUri, activePrefix, activeDriver)) {
      onActive += 1;
    } else {
      legacyItemIds.push(item.id);
      legacyOriginsSet.add(extractOriginLabel(item.contentUri));
    }
  }

  return {
    totalItems: manifest.items.length,
    itemsOnActiveStorage: onActive,
    itemsOnLegacyStorage: legacyItemIds.length,
    legacyItemIds,
    legacyOrigins: Array.from(legacyOriginsSet),
    needsMigration: legacyItemIds.length > 0,
  };
}
