import {
  appErr,
  ok,
  type AppError,
  type ContentIndexEntryV1,
  type Result,
  type SpaceManifestV1,
  type SpaceStorageConfigV1,
} from '@research/shared-types';
import { computeContentSha256, type ExternalContentStorageDriver } from './whitelisted-drivers.js';

export interface StorageMigrationResult {
  readonly manifest: SpaceManifestV1;
  readonly manifestUri: string;
  readonly migratedCount: number;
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
  readonly onProgress?: (step: string) => void;
}

/**
 * Re-uploads every item in a user's SpaceManifestV1 from local cache or old storage
 * to a newly configured BYOS driver, verifies SHA-256 integrity, and publishes a new
 * signed space-manifest.json so only ONE lightweight on-chain pointer update is required.
 */
export async function migrateSpaceStorage(
  input: MigrateSpaceStorageInput
): Promise<Result<StorageMigrationResult, AppError>> {
  const { currentManifest, oldDriver, newDriver, newStorageConfig } = input;
  const migratedItems: ContentIndexEntryV1[] = [];
  let totalBytes = 0;

  for (let i = 0; i < currentManifest.items.length; i++) {
    const item = currentManifest.items[i];
    if (!item) continue;
    input.onProgress?.(
      `正在迁移内容 (${i + 1}/${currentManifest.items.length})：${item.title}`
    );

    let payload: unknown = null;
    if (item.visibility === 'public') {
      payload = await input.getLocalPayloadById(item.id);
    }

    if (payload === null) {
      const fetched = await oldDriver.getJson<unknown>(item.contentUri);
      if (!fetched.ok) {
        return appErr(
          'STORAGE_FETCH_FAILED',
          `迁移失败：无法从旧存储读取「${item.title}」(${item.contentUri})`,
          fetched.error
        );
      }
      const actualHash = computeContentSha256(JSON.stringify(fetched.value));
      if (actualHash !== item.contentHash) {
        return appErr(
          'INVALID_SCHEMA',
          `迁移中止：「${item.title}」旧存储内容 SHA-256 校验失败，拒绝迁移损坏数据`
        );
      }
      payload = fetched.value;
    }

    const folder = item.type === 'book_note' ? 'book-notes' : 'articles';
    const upRes = await newDriver.putJson(`${folder}/${item.id}.json`, payload);
    if (!upRes.ok) return upRes;

    totalBytes += upRes.value.byteLength;
    migratedItems.push({
      ...item,
      contentUri: upRes.value.uri,
      contentHash: upRes.value.contentHash,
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
    totalBytes,
  });
}
