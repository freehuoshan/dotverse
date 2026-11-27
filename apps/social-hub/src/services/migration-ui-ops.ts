import {
  appErr,
  ok,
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

const PLACEHOLDER_HOST_RE = /(?:^|\/\/)(?:pub-demo\.r2\.dev|your-r2-uploader\.workers\.dev)(?:\/|$)|script\.google\.com\/macros\/s\/demo\/exec/i;

/** Prevents accidentally saving/testing demo placeholder URLs or half-cleared R2 credentials over a working config. */
export function validateByosCompleteness(settings: UserByosStorageSettingsV1): Result<true, AppError> {
  if (settings.mode !== 'byos') return ok(true);
  const gw = settings.publicGatewayPrefix.trim();
  const up = settings.uploadEndpoint?.trim() ?? '';
  if (!gw || PLACEHOLDER_HOST_RE.test(gw) || (up && PLACEHOLDER_HOST_RE.test(up))) {
    return appErr('INVALID_SCHEMA', '请填写真实的存储网关地址（不能保存演示占位地址 pub-demo.r2.dev 或示例 Worker）');
  }
  if (settings.driverType === 'r2') {
    if (settings.r2AuthMode === 'worker') {
      if (!up) return appErr('INVALID_SCHEMA', '请填写 Cloudflare R2 上传代理 Worker 地址');
    } else if (!up || !settings.r2AccessKeyId?.trim() || !settings.r2SecretAccessKey?.trim()) {
      return appErr('INVALID_SCHEMA', 'R2 直连配置不完整（缺少 S3 Endpoint、Access Key ID 或 Secret Access Key），请展开「手动填写 R2 S3」核对后再保存');
    }
  }
  return ok(true);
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
