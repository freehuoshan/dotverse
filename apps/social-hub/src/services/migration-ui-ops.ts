import {
  appErr,
  type AppError,
  type Result,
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
