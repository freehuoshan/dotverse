import {
  appErr,
  ok,
  type AppError,
  type Result,
  type SpaceManifestV1,
} from '@research/shared-types';
import { computeContentSha256, type ExternalContentStorageDriver } from './whitelisted-drivers.js';
import { collectAllMediaUrisFromDoc, isMigratableMediaUri } from './byos-media-migration.js';
import { uriBelongsToGateway } from './storage-audit.js';

export interface MigrationBlockerV1 {
  readonly code: 'TARGET_NO_MEDIA' | 'MEDIA_EXCEEDS_TARGET_LIMIT' | 'SOURCE_UNREACHABLE';
  readonly itemId?: string;
  readonly itemTitle?: string;
  readonly mediaUri?: string;
  readonly sizeBytes?: number;
  readonly maxAllowedBytes?: number;
  readonly message: string;
}

export interface MigrationPlanV1 {
  readonly totalItems: number;
  readonly alreadyOnTargetCount: number;
  readonly toMigrateJsonCount: number;
  readonly toMigrateMediaUris: readonly string[];
  readonly externalLinksPreservedCount: number;
  readonly encryptedEnvelopesCount: number;
  readonly unreachableItemIds: readonly string[];
  readonly oversizedMediaUris: readonly string[];
  readonly blockers: readonly MigrationBlockerV1[];
  /** Non-blocking downgrade/capability notices (e.g., ps-node -> R2 auth downgrade, VAT-17). */
  readonly notices?: readonly string[];
  readonly canProceedDirectly: boolean;
}

export interface PlanMigrationInput {
  readonly currentManifest: SpaceManifestV1;
  readonly oldDriver: ExternalContentStorageDriver;
  readonly newDriver: ExternalContentStorageDriver;
  readonly getLocalPayloadById: (id: string) => Promise<unknown | null>;
  /** Optional HEAD/size probe override for tests or pre-flight media limit detection. */
  readonly probeMediaSizeBytes?: (uri: string) => Promise<number | null>;
}

async function defaultProbeMediaSizeBytes(uri: string): Promise<number | null> {
  if (typeof globalThis.fetch !== 'function' || !uri.startsWith('https://')) return null;
  try {
    const resp = await globalThis.fetch(uri, {
      method: 'HEAD',
      ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(4000) }
        : {}),
    });
    if (!resp.ok) return null;
    const len = Number(resp.headers.get('content-length') ?? '');
    return Number.isFinite(len) && len > 0 ? len : null;
  } catch {
    return null;
  }
}

/**
 * V2.0 5x5 Cross-Storage Migration Pre-Flight Planner (STORAGE_MATRIX_AND_MIGRATION.md §3.1 / VF-04 / VF-08 / VAT-11).
 * Audits every item & referenced binary media BEFORE uploading a single byte:
 *   - Blocks migrating media-bearing spaces into non-BYOS trial mirrors
 *   - Detects media exceeding target driver `capabilities.maxSingleBlobBytes` (e.g. R2 45MB video -> GDrive 15MB)
 *   - Separates local-recoverable items from genuinely unreachable old sources
 *   - Counts preserved external links (YouTube/Bilibili/GDrive share links) & encrypted envelopes
 */
export async function planSpaceStorageMigration(
  input: PlanMigrationInput
): Promise<Result<MigrationPlanV1, AppError>> {
  const { currentManifest, oldDriver, newDriver } = input;
  const targetCaps = newDriver.capabilities;
  const blockers: MigrationBlockerV1[] = [];
  const toMigrateMediaSet = new Set<string>();
  const unreachableItemIds: string[] = [];
  const oversizedMediaUris: string[] = [];
  let alreadyOnTargetCount = 0;
  let toMigrateJsonCount = 0;
  let externalLinksPreservedCount = 0;
  let encryptedEnvelopesCount = 0;

  if (!newDriver.isByosLive) {
    blockers.push({
      code: 'TARGET_NO_MEDIA',
      message: '目标存储未启用 BYOS 模式（免费体验镜像仅支持 <=8KB 纯文本，禁止作为迁移目标）',
    });
  }

  for (const item of currentManifest.items) {
    if (item.visibility !== 'public') encryptedEnvelopesCount += 1;

    let payload: unknown = null;
    if (item.visibility === 'public') {
      const local = await input.getLocalPayloadById(item.id);
      if (local !== null && computeContentSha256(JSON.stringify(local)) === item.contentHash) {
        payload = local;
      }
    }
    if (payload === null) {
      const fetched = await oldDriver.getJson<unknown>(item.contentUri, item.contentHash);
      if (fetched.ok) {
        payload = fetched.value;
      } else {
        const localFallback = item.visibility === 'public' ? await input.getLocalPayloadById(item.id) : null;
        if (localFallback !== null) {
          payload = localFallback;
        } else {
          unreachableItemIds.push(item.id);
          blockers.push({
            code: 'SOURCE_UNREACHABLE',
            itemId: item.id,
            itemTitle: item.title,
            message: `无法从旧存储读取「${item.title}」(${item.contentUri})，且本机无可用缓存`,
          });
          continue;
        }
      }
    }

    const onTarget = uriBelongsToGateway(item.contentUri, newDriver.gatewayPrefix, newDriver.driverType);
    const mediaUris = item.visibility === 'public' ? collectAllMediaUrisFromDoc(payload) : [];
    const migratableForItem: string[] = [];

    for (const uri of mediaUris) {
      if (
        isMigratableMediaUri(
          uri,
          newDriver.gatewayPrefix,
          newDriver.driverType,
          oldDriver.gatewayPrefix,
          oldDriver.driverType
        )
      ) {
        migratableForItem.push(uri);
        toMigrateMediaSet.add(uri);
      } else if (!uriBelongsToGateway(uri, newDriver.gatewayPrefix, newDriver.driverType)) {
        externalLinksPreservedCount += 1;
      }
    }

    if (onTarget && migratableForItem.length === 0) {
      alreadyOnTargetCount += 1;
    } else {
      toMigrateJsonCount += 1;
    }
  }

  // Probe media sizes against target driver's maxSingleBlobBytes (e.g., GDrive 15MB hard cap)
  const probeSize = input.probeMediaSizeBytes ?? defaultProbeMediaSizeBytes;
  for (const uri of toMigrateMediaSet) {
    const size = await probeSize(uri);
    if (size !== null && size > targetCaps.maxSingleBlobBytes) {
      oversizedMediaUris.push(uri);
      const mb = (size / (1024 * 1024)).toFixed(1);
      const maxMb = (targetCaps.maxSingleBlobBytes / (1024 * 1024)).toFixed(0);
      blockers.push({
        code: 'MEDIA_EXCEEDS_TARGET_LIMIT',
        mediaUri: uri,
        sizeBytes: size,
        maxAllowedBytes: targetCaps.maxSingleBlobBytes,
        message: `媒体文件 (${mb} MB) 超过目标存储 ${newDriver.driverType.toUpperCase()} 单文件上限 (${maxMb} MB)：${uri}`,
      });
    }
  }

  const notices: string[] = [];
  if (oldDriver.driverType === 'ps-node' && newDriver.driverType !== 'ps-node') {
    notices.push(
      `从自托管节点 (ps-node) 迁移至静态存储 (${newDriver.driverType.toUpperCase()}) 时，节点动态鉴权与订阅门控将降级为公开链接 + 端到端加密（所有公开文章与媒体 100% 完整保留）。`
    );
  }

  return ok({
    totalItems: currentManifest.items.length,
    alreadyOnTargetCount,
    toMigrateJsonCount,
    toMigrateMediaUris: Array.from(toMigrateMediaSet),
    externalLinksPreservedCount,
    encryptedEnvelopesCount,
    unreachableItemIds,
    oversizedMediaUris,
    blockers,
    ...(notices.length > 0 ? { notices } : {}),
    canProceedDirectly: blockers.length === 0,
  });
}

export function assertMigrationPlanReady(
  plan: MigrationPlanV1,
  options?: { readonly skipOversizedMedia?: boolean; readonly skipUnreachableItems?: boolean }
): Result<true, AppError> {
  const unresolved = plan.blockers.filter((b) => {
    if (b.code === 'MEDIA_EXCEEDS_TARGET_LIMIT' && options?.skipOversizedMedia) return false;
    if (b.code === 'SOURCE_UNREACHABLE' && options?.skipUnreachableItems) return false;
    return true;
  });
  if (unresolved.length > 0) {
    return appErr(
      'MIGRATION_BLOCKED',
      unresolved.map((b) => b.message).join('；')
    );
  }
  return ok(true);
}
