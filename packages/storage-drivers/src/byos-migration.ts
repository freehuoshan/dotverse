import {
  appErr,
  ok,
  type AppError,
  type ContentIndexEntryV1,
  type ContentType,
  type Result,
  type SpaceManifestV1,
  type SpaceStorageConfigV1,
} from '@research/shared-types';
import { computeContentSha256, type ExternalContentStorageDriver } from './whitelisted-drivers.js';
import { migrateDocumentMediaAssets, isMigratableMediaUri, collectAllMediaUrisFromDoc } from './byos-media-migration.js';
import { uriBelongsToGateway } from './storage-audit.js';

export interface StorageMigrationResult {
  readonly manifest: SpaceManifestV1;
  readonly manifestUri: string;
  readonly migratedCount: number;
  readonly migratedMediaCount?: number;
  readonly skippedAlreadyMigratedCount?: number;
  readonly warnings?: readonly string[];
  readonly totalBytes: number;
}

export interface MigrateSpaceStorageInput {
  readonly currentManifest: SpaceManifestV1;
  readonly oldDriver: ExternalContentStorageDriver;
  readonly newDriver: ExternalContentStorageDriver;
  readonly newStorageConfig: SpaceStorageConfigV1;
  readonly getLocalPayloadById: (id: string) => Promise<unknown | null>;
  readonly persistAndSignManifest: (
    unsigned: Omit<SpaceManifestV1, 'signature'>
  ) => Promise<Result<{ readonly manifest: SpaceManifestV1; readonly manifestUri: string }, AppError>>;
  /** Optional media URIs explicitly skipped by user (e.g. >15MB videos kept on old R2 when migrating to GDrive). */
  readonly skipMediaUris?: ReadonlySet<string>;
  /** Optional flag to skip unreachable source items instead of aborting the whole migration (VF-08). */
  readonly skipUnreachableItems?: boolean;
  readonly onProgress?: (step: string) => void;
}

function folderForContentType(type: ContentType): string {
  if (type === 'book_note') return 'book-notes';
  if (type === 'post') return 'posts';
  if (type === 'video') return 'videos';
  if (type === 'book_list') return 'book-lists';
  if (type === 'media_post') return 'media-posts';
  return 'articles';
}

/**
 * Re-uploads every item (JSON document + referenced binary images/covers/videos) in a user's
 * SpaceManifestV1 from local cache or old storage to a newly configured BYOS driver, verifies
 * SHA-256 integrity, skips items already migrated on resume, and publishes a new signed manifest.
 */
export async function migrateSpaceStorage(
  input: MigrateSpaceStorageInput
): Promise<Result<StorageMigrationResult, AppError>> {
  const { currentManifest, oldDriver, newDriver, newStorageConfig } = input;
  const migratedItems: ContentIndexEntryV1[] = [];
  const migratedUrlMap = new Map<string, string>();
  const warnings: string[] = [];
  let totalBytes = 0;
  let migratedMediaCount = 0;
  let skippedAlreadyMigratedCount = 0;

  for (let i = 0; i < currentManifest.items.length; i++) {
    const item = currentManifest.items[i];
    if (!item) continue;
    input.onProgress?.(
      `正在迁移内容 (${i + 1}/${currentManifest.items.length})：${item.title}`
    );

    let payload: unknown = null;
    if (item.visibility === 'public') {
      const localCandidate = await input.getLocalPayloadById(item.id);
      if (localCandidate !== null) {
        const localHash = computeContentSha256(JSON.stringify(localCandidate));
        // Only trust local cache when it matches manifest hash or remote is unreachable
        if (localHash === item.contentHash) payload = localCandidate;
      }
    }

    if (payload === null) {
      const fetched = await oldDriver.getJson<unknown>(item.contentUri, item.contentHash);
      if (fetched.ok) {
        const actualHash = computeContentSha256(JSON.stringify(fetched.value));
        if (actualHash !== item.contentHash) {
          return appErr(
            'INVALID_SCHEMA',
            `迁移中止：「${item.title}」旧存储内容 SHA-256 校验失败，拒绝迁移损坏数据`
          );
        }
        payload = fetched.value;
      } else {
        // Fallback to local public copy if old gateway is already offline
        const localFallback = item.visibility === 'public' ? await input.getLocalPayloadById(item.id) : null;
        if (localFallback !== null) {
          payload = localFallback;
          warnings.push(`旧存储离线，已使用本机缓存迁移「${item.title}」`);
        } else if (input.skipUnreachableItems) {
          warnings.push(`已按用户选择跳过不可达条目「${item.title}」，保留原链接`);
          migratedItems.push(item);
          continue;
        } else {
          return appErr(
            'STORAGE_FETCH_FAILED',
            `迁移失败：无法从旧存储读取「${item.title}」(${item.contentUri})`,
            fetched.error
          );
        }
      }
    }

    const alreadyOnTarget = uriBelongsToGateway(
      item.contentUri,
      newDriver.gatewayPrefix,
      newDriver.driverType
    );
    const hasLegacyMedia =
      item.visibility === 'public' &&
      collectAllMediaUrisFromDoc(payload).some(
        (u) =>
          !input.skipMediaUris?.has(u) &&
          isMigratableMediaUri(
            u,
            newDriver.gatewayPrefix,
            newDriver.driverType,
            oldDriver.gatewayPrefix,
            oldDriver.driverType
          )
      );

    if (alreadyOnTarget && !hasLegacyMedia) {
      skippedAlreadyMigratedCount += 1;
      migratedItems.push(item);
      continue;
    }

    let finalPayload = payload;
    if (item.visibility === 'public') {
      const mediaRes = await migrateDocumentMediaAssets({
        doc: payload,
        oldDriver,
        newDriver,
        migratedUrlMap,
        warnings,
        ...(input.skipMediaUris ? { skipMediaUris: input.skipMediaUris } : {}),
      });
      finalPayload = mediaRes.rewrittenDoc;
      migratedMediaCount += mediaRes.uploadedCount;
      totalBytes += mediaRes.uploadedBytes;
    }

    const folder = folderForContentType(item.type);
    const upRes = await newDriver.putJson(`${folder}/${item.id}.json`, finalPayload);
    if (!upRes.ok) return upRes;

    totalBytes += upRes.value.byteLength;
    const nextPreviewUri =
      item.mediaPreviewUri && migratedUrlMap.has(item.mediaPreviewUri.trim())
        ? migratedUrlMap.get(item.mediaPreviewUri.trim())
        : item.mediaPreviewUri;

    migratedItems.push({
      ...item,
      contentUri: upRes.value.uri,
      contentHash: upRes.value.contentHash,
      ...(nextPreviewUri ? { mediaPreviewUri: nextPreviewUri } : {}),
      updatedAt: Date.now(),
    });
  }

  input.onProgress?.('正在向新存储写入新版 space-manifest.json 并签名...');
  const unsigned: Omit<SpaceManifestV1, 'signature'> = {
    schemaVersion: 1,
    dotName: currentManifest.dotName,
    ownerAddress: currentManifest.ownerAddress,
    personhoodVerified: currentManifest.personhoodVerified,
    ...(currentManifest.personhoodContextAlias
      ? { personhoodContextAlias: currentManifest.personhoodContextAlias }
      : {}),
    ...(currentManifest.encryptionPublicKey
      ? { encryptionPublicKey: currentManifest.encryptionPublicKey }
      : {}),
    profile: currentManifest.profile,
    storageConfig: newStorageConfig,
    items: migratedItems,
    circles: currentManifest.circles,
    ...(currentManifest.redirectTo ? { redirectTo: currentManifest.redirectTo } : {}),
    updatedAt: Date.now(),
  };

  const manifestRes = await input.persistAndSignManifest(unsigned);
  if (!manifestRes.ok) return manifestRes;

  return ok({
    manifest: manifestRes.value.manifest,
    manifestUri: manifestRes.value.manifestUri,
    migratedCount: migratedItems.length,
    migratedMediaCount,
    skippedAlreadyMigratedCount,
    ...(warnings.length > 0 ? { warnings } : {}),
    totalBytes,
  });
}
