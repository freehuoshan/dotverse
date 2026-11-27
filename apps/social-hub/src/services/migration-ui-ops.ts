import {
  appErr,
  type AppError,
  type R2AuthMode,
  type Result,
  type StorageDriverType,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';
import type { PolkadotProductAdapter } from '@research/sdk-adapter';
import {
  planSpaceStorageMigration,
  type LocalFirstSyncEngine,
  type MigrationPlanV1,
} from '@research/storage-drivers';
import { createDriverFromByosSettings } from './content-reader.js';
import { validateByosSettingsUrls } from './space-storage-ops.js';

/** Runs Phase 2C 5x5 migration pre-flight audit without mutating remote or local state. */
export async function runUiMigrationPreflight(params: {
  readonly adapter: PolkadotProductAdapter;
  readonly syncEngine: LocalFirstSyncEngine;
  readonly targetSettings: UserByosStorageSettingsV1;
}): Promise<Result<MigrationPlanV1, AppError>> {
  const valid = validateByosSettingsUrls(params.targetSettings);
  if (!valid.ok) return valid;
  const manifestRes = await params.syncEngine.getLocalManifest();
  if (!manifestRes.ok || !manifestRes.value) {
    return appErr('INVALID_SCHEMA', '尚未初始化个人空间，无法执行存储迁移');
  }
  const newDriver = createDriverFromByosSettings(
    params.targetSettings,
    params.targetSettings.driverType,
    params.adapter
  );
  const oldDriver = params.syncEngine.getStorageDriver();
  return planSpaceStorageMigration({
    currentManifest: manifestRes.value,
    oldDriver,
    newDriver,
    getLocalPayloadById: async (id) => {
      const [aRes, bRes, eRes] = await Promise.all([
        params.syncEngine.listLocalArticles(),
        params.syncEngine.listLocalBookNotes(),
        params.syncEngine.getLocalRepo().listExtraDocs(),
      ]);
      const art = aRes.ok ? aRes.value.find((a) => a.id === id) : undefined;
      if (art) return art;
      const note = bRes.ok ? bRes.value.find((b) => b.id === id) : undefined;
      if (note) return note;
      return eRes.ok && id in eRes.value ? eRes.value[id] : null;
    },
  });
}

export function detectInitialR2Mode(settings: UserByosStorageSettingsV1 | null): R2AuthMode {
  if (settings?.r2AuthMode) return settings.r2AuthMode;
  if (settings?.r2AccessKeyId && settings?.r2SecretAccessKey) return 's3';
  if (settings?.driverType === 'r2' && settings.uploadEndpoint?.includes('.workers.dev')) return 'worker';
  return 's3';
}

export function buildByosDraftSettings(input: {
  readonly driverType: StorageDriverType;
  readonly mode: 'byos' | 'trial-mirror';
  readonly r2AuthMode: R2AuthMode;
  readonly gatewayPrefix: string;
  readonly uploadEndpoint: string;
  readonly token: string;
  readonly r2AccessKeyId: string;
  readonly r2SecretAccessKey: string;
  readonly psNodeSpaceId?: string;
  readonly syncVaultAcrossDevices?: boolean;
  readonly ipfsDefaultGateway: string;
  readonly ipfsDefaultUpload: string;
}): UserByosStorageSettingsV1 {
  const cleanGateway = input.driverType === 'ipfs' && !input.gatewayPrefix.trim() ? input.ipfsDefaultGateway : input.gatewayPrefix.trim();
  const isPsNode = input.driverType === 'ps-node';
  const cleanUpload = isPsNode
    ? ''
    : input.driverType === 'ipfs' && !input.uploadEndpoint.trim()
      ? input.ipfsDefaultUpload
      : input.driverType === 'gdrive' ? cleanGateway : input.uploadEndpoint.trim();
  const isR2S3 = input.driverType === 'r2' && input.r2AuthMode === 's3';
  return {
    driverType: input.driverType,
    mode: input.mode,
    publicGatewayPrefix: cleanGateway,
    ...(cleanUpload ? { uploadEndpoint: cleanUpload } : {}),
    ...(!isR2S3 && !isPsNode && input.token.trim() ? { authorizationToken: input.token.trim() } : {}),
    ...(input.driverType === 'r2' ? { r2AuthMode: input.r2AuthMode } : {}),
    ...(isR2S3 && input.r2AccessKeyId.trim() ? { r2AccessKeyId: input.r2AccessKeyId.trim() } : {}),
    ...(isR2S3 && input.r2SecretAccessKey.trim() ? { r2SecretAccessKey: input.r2SecretAccessKey.trim() } : {}),
    ...(isPsNode && input.psNodeSpaceId?.trim() ? { psNodeSpaceId: input.psNodeSpaceId.trim() } : {}),
    ...(input.syncVaultAcrossDevices !== undefined ? { syncVaultAcrossDevices: input.syncVaultAcrossDevices } : {}),
    updatedAt: Date.now(),
  };
}

export function triggerBackupJsonDownload(dotName: string | undefined, jsonText: string): void {
  try {
    const url = URL.createObjectURL(new Blob([jsonText], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `dotverse-backup-${dotName ?? 'local'}-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    /* sandbox iframe may block blob download; inline preview remains visible */
  }
}
