import React, { useEffect, useMemo, useState } from 'react';
import type { R2AuthMode, SpaceManifestV1, StorageDriverType, UserByosStorageSettingsV1 } from '@research/shared-types';
import { inspectSpaceStorageConsistency, type MigrationPlanV1 } from '@research/storage-drivers';
import type { SocialHubController } from '../services/hub-controller.js';
import { buildByosDraftSettings, detectInitialR2Mode, triggerBackupJsonDownload } from '../services/migration-ui-ops.js';
import { useI18n } from '../i18n/index.js';
import { DRIVER_PRESETS } from './byos-presets.js';
import { MigrationPreflightModal } from './MigrationPreflightModal.js';
import { StorageSetupWizard } from './StorageSetupWizard.js';

interface StorageSovereigntyCardProps {
  readonly controller: SocialHubController;
  readonly activeManifest: SpaceManifestV1 | null;
  readonly byosSettings: UserByosStorageSettingsV1 | null;
  readonly chainManifestUri: string | null;
  readonly onByosChanged: (next: UserByosStorageSettingsV1) => void;
  readonly onSpaceUpdated: (manifest: SpaceManifestV1) => void;
}

export const StorageSovereigntyCard: React.FC<StorageSovereigntyCardProps> = ({
  controller, activeManifest, byosSettings, chainManifestUri, onByosChanged, onSpaceUpdated,
}) => {
  const { t, formatError, formatProgress } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<'byos' | 'trial-mirror'>(byosSettings?.mode ?? 'byos');
  const [driverType, setDriverType] = useState<StorageDriverType>(
    byosSettings?.driverType ?? activeManifest?.storageConfig.primaryDriver ?? 'r2'
  );
  const [r2AuthMode, setR2AuthMode] = useState<R2AuthMode>(() => detectInitialR2Mode(byosSettings));
  const [gatewayPrefix, setGatewayPrefix] = useState(byosSettings?.publicGatewayPrefix ?? '');
  const [uploadEndpoint, setUploadEndpoint] = useState(byosSettings?.uploadEndpoint ?? '');
  const [token, setToken] = useState(byosSettings?.authorizationToken ?? '');
  const [r2AccessKeyId, setR2AccessKeyId] = useState(byosSettings?.r2AccessKeyId ?? '');
  const [r2SecretAccessKey, setR2SecretAccessKey] = useState(byosSettings?.r2SecretAccessKey ?? '');
  const [psNodeSpaceId, setPsNodeSpaceId] = useState(byosSettings?.psNodeSpaceId ?? '');
  const [syncVaultAcrossDevices, setSyncVaultAcrossDevices] = useState(byosSettings?.syncVaultAcrossDevices ?? true);
  const [localStats, setLocalStats] = useState({ articles: 0, bookNotes: 0 });
  const [latestUri, setLatestUri] = useState<string | null>(chainManifestUri);
  const [backupPreview, setBackupPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null); const [errMsg, setErrMsg] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<{ plan: MigrationPlanV1; settings: UserByosStorageSettingsV1 } | null>(null);

  useEffect(() => { setLatestUri(chainManifestUri); }, [chainManifestUri]);
  useEffect(() => {
    void Promise.all([controller.syncEngine.listLocalArticles(), controller.syncEngine.listLocalBookNotes()]).then(([aRes, bRes]) =>
      setLocalStats({ articles: aRes.ok ? aRes.value.length : 0, bookNotes: bRes.ok ? bRes.value.length : 0 })
    );
  }, [controller, activeManifest]);

  useEffect(() => {
    if (!byosSettings) return;
    setMode(byosSettings.mode); setDriverType(byosSettings.driverType);
    setR2AuthMode(detectInitialR2Mode(byosSettings)); setGatewayPrefix(byosSettings.publicGatewayPrefix);
    setUploadEndpoint(byosSettings.uploadEndpoint ?? ''); setToken(byosSettings.authorizationToken ?? '');
    setR2AccessKeyId(byosSettings.r2AccessKeyId ?? ''); setR2SecretAccessKey(byosSettings.r2SecretAccessKey ?? '');
    setPsNodeSpaceId(byosSettings.psNodeSpaceId ?? ''); setSyncVaultAcrossDevices(byosSettings.syncVaultAcrossDevices ?? true);
  }, [byosSettings]);

  const handleSelectDriver = (next: StorageDriverType, nextR2Mode?: R2AuthMode) => {
    setErrMsg(null);
    if (next === driverType && (next !== 'r2' || !nextR2Mode || nextR2Mode === r2AuthMode)) return;
    setDriverType(next);
    if (next === 'r2' && nextR2Mode) setR2AuthMode(nextR2Mode);
    if (byosSettings && byosSettings.driverType === next) {
      setR2AuthMode(nextR2Mode ?? detectInitialR2Mode(byosSettings));
      setGatewayPrefix(byosSettings.publicGatewayPrefix);
      setUploadEndpoint(byosSettings.uploadEndpoint ?? '');
      return;
    }
    setGatewayPrefix(next === 'ipfs' ? DRIVER_PRESETS.ipfs.gateway : '');
    setUploadEndpoint(next === 'ipfs' ? DRIVER_PRESETS.ipfs.upload : '');
  };

  const handleR2AuthModeChange = (next: R2AuthMode) => {
    setR2AuthMode(next);
    setErrMsg(null);
    if (next === 's3' && uploadEndpoint.includes('.workers.dev')) setUploadEndpoint('');
    else if (next === 'worker' && (!uploadEndpoint || uploadEndpoint.includes('r2.cloudflarestorage.com'))) {
      setUploadEndpoint(DRIVER_PRESETS.r2.upload);
    }
  };

  const buildSettings = (): UserByosStorageSettingsV1 => buildByosDraftSettings({
    driverType, mode, r2AuthMode, gatewayPrefix, uploadEndpoint, token, r2AccessKeyId, r2SecretAccessKey,
    ...(psNodeSpaceId ? { psNodeSpaceId } : {}), syncVaultAcrossDevices,
    ipfsDefaultGateway: DRIVER_PRESETS.ipfs.gateway, ipfsDefaultUpload: DRIVER_PRESETS.ipfs.upload,
  });

  const handleTestConnection = async () => {
    setTesting(true); setErrMsg(null); setMsg(t('storage.testBusy'));
    const res = await controller.testByosConnection(buildSettings());
    setTesting(false);
    if (!res.ok) { setMsg(null); setErrMsg(t('storage.testErr', { code: res.error.code, message: formatError(res.error) })); return; }
    setMsg(t('storage.testOk', { ms: res.value.latencyMs }));
  };

  const handleAutoProvisionR2 = async (apiToken: string, provisionerEndpoint: string) => {
    setBusy(true); setErrMsg(null); setMsg(t('storage.r2AutoBusy'));
    const bucketHint = activeManifest?.dotName ? `dotverse-${activeManifest.dotName.split('.')[0]}` : undefined;
    const res = await controller.autoProvisionCloudflareR2({
      apiToken,
      provisionerEndpoint,
      ...(bucketHint ? { bucketName: bucketHint } : {}),
      onProgress: (step) => setMsg(formatProgress(step)),
    });
    setBusy(false);
    if (!res.ok) { setMsg(null); setErrMsg(t('storage.r2AutoErr', { code: res.error.code, message: formatError(res.error) })); return; }
    const { provisioned, latencyMs } = res.value;
    setDriverType('r2'); setR2AuthMode('s3');
    setGatewayPrefix(provisioned.settings.publicGatewayPrefix);
    setUploadEndpoint(provisioned.settings.uploadEndpoint ?? '');
    setR2AccessKeyId(provisioned.settings.r2AccessKeyId ?? '');
    setR2SecretAccessKey(provisioned.settings.r2SecretAccessKey ?? '');
    onByosChanged(provisioned.settings);
    const mRes = await controller.syncEngine.getLocalManifest();
    if (mRes.ok && mRes.value) onSpaceUpdated(mRes.value);
    setMsg(t('storage.r2AutoDone', { bucket: provisioned.bucketName, gateway: provisioned.settings.publicGatewayPrefix, ms: latencyMs }));
  };

  const handleSaveConfig = async () => {
    setBusy(true); setErrMsg(null);
    const res = await controller.configureByosStorage(buildSettings());
    setBusy(false);
    if (!res.ok) { setErrMsg(t('storage.errSave', { code: res.error.code, message: formatError(res.error) })); return; }
    onByosChanged(res.value);
    const mRes = await controller.syncEngine.getLocalManifest();
    if (mRes.ok && mRes.value) onSpaceUpdated(mRes.value);
    setMsg(res.value.mode === 'byos'
      ? t('storage.savedByos', { driver: res.value.driverType.toUpperCase(), gateway: res.value.publicGatewayPrefix })
      : t('storage.savedTrial'));
  };

  const handleOpenMigratePreflight = async () => {
    setBusy(true); setErrMsg(null); setMsg(t('storage.migratingInit'));
    const settings = buildSettings();
    const planRes = await controller.planStorageMigration(settings);
    setBusy(false);
    if (!planRes.ok) { setMsg(null); setErrMsg(t('storage.errMigrate', { code: planRes.error.code, message: formatError(planRes.error) })); return; }
    setMsg(null);
    setPreflight({ plan: planRes.value, settings });
  };

  const handleConfirmMigrate = async (opts: { readonly skipOversizedMedia: boolean; readonly skipUnreachableItems: boolean }) => {
    if (!preflight) return;
    const { settings, plan } = preflight;
    setBusy(true); setErrMsg(null); setMsg(t('storage.migratingInit'));
    const skipMediaUris = opts.skipOversizedMedia ? new Set(plan.oversizedMediaUris) : undefined;
    const res = await controller.migrateStorageBackend(settings, (step) => setMsg(formatProgress(step)), {
      ...(skipMediaUris ? { skipMediaUris } : {}),
      ...(opts.skipUnreachableItems ? { skipUnreachableItems: true } : {}),
    });
    setBusy(false); setPreflight(null);
    if (!res.ok) { setMsg(null); setErrMsg(t('storage.errMigrate', { code: res.error.code, message: formatError(res.error) })); return; }
    onByosChanged(settings); onSpaceUpdated(res.value.manifest); setLatestUri(res.value.manifestUri);
    setMsg(t('storage.migratedDone', { count: res.value.migratedCount, gateway: settings.publicGatewayPrefix, uri: res.value.manifestUri }));
  };

  const handleDownloadBackup = async () => {
    const res = await controller.syncEngine.exportLocalBackup();
    if (!res.ok) { setErrMsg(formatError(res.error)); return; }
    const jsonText = JSON.stringify(res.value, null, 2);
    setBackupPreview(jsonText);
    triggerBackupJsonDownload(activeManifest?.dotName, jsonText);
    setMsg(t('storage.backupExported', { articles: res.value.articles.length, notes: res.value.bookNotes.length }));
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrMsg(null);
    try {
      const res = await controller.syncEngine.importLocalBackup(JSON.parse(await file.text()) as unknown);
      if (!res.ok) { setErrMsg(t('storage.errImport', { code: res.error.code, message: formatError(res.error) })); return; }
      if (res.value.manifest) onSpaceUpdated(res.value.manifest);
      setLocalStats({ articles: res.value.articles.length, bookNotes: res.value.bookNotes.length });
      setMsg(t('storage.backupImported', { articles: res.value.articles.length, notes: res.value.bookNotes.length }));
    } catch { setErrMsg(t('storage.errParseBackup')); } finally { e.target.value = ''; }
  };

  const isByosActive = byosSettings?.mode === 'byos';
  const currentGateway = byosSettings?.publicGatewayPrefix ?? activeManifest?.storageConfig.publicGatewayPrefix ?? t('storage.notConfigured');
  const consistency = useMemo(
    () => inspectSpaceStorageConsistency(activeManifest, byosSettings),
    [activeManifest, byosSettings]
  );

  return (
    <aside className="clean-card storage-card sovereignty-rail">
      <div className="sovereignty-head">
        <div className="section-label" style={{ marginBottom: 0 }}>{t('storage.title')}</div>
        <span className={isByosActive ? 'status-dot ok' : 'status-dot muted'} />
      </div>

      <div className="sovereignty-primary-box">
        <span className="stat-label">{t('storage.currentLabel')}</span>
        <strong className={isByosActive ? 'stat-ok' : 'stat-warn'}>
          {isByosActive ? t('storage.byosActive', { driver: byosSettings.driverType.toUpperCase() }) : t('storage.trialActive')}
        </strong>
        <span className="stat-sub" title={currentGateway}>{currentGateway}</span>
      </div>

      {consistency.needsMigration && (
        <div className="alert-warn" data-testid="legacy-storage-warning" style={{ marginTop: 10 }}>
          {t('storage.legacyNotice', { count: consistency.itemsOnLegacyStorage, origins: consistency.legacyOrigins.join(', ') })}
        </div>
      )}

      <div className="sovereignty-metrics-row">
        <div className="storage-stat-box">
          <span className="stat-label">{t('storage.localCopyLabel')}</span>
          <strong>{t('storage.localCopyStats', { articles: localStats.articles, notes: localStats.bookNotes })}</strong>
        </div>
        <div className="storage-stat-box">
          <span className="stat-label">{t('storage.chainPointerLabel')}</span>
          <strong className="clip-one-line">{activeManifest ? activeManifest.dotName : t('storage.notActivated')}</strong>
          <span className="stat-sub clip-one-line" title={latestUri ?? ''}>{latestUri ? `${latestUri.slice(0, 26)}...` : t('storage.lightIndexHint')}</span>
        </div>
      </div>

      <div className="sovereignty-actions">
        <button type="button" className="btn-secondary-sm full" onClick={() => setExpanded((v) => !v)}>
          {expanded ? t('storage.toggleCollapse') : t('storage.toggleExpand')}
        </button>
        <div className="sovereignty-backup-row">
          <button type="button" className="btn-ghost-xs" onClick={() => void handleDownloadBackup()}>{t('storage.downloadBackup')}</button>
          <label className="btn-ghost-xs" style={{ cursor: 'pointer' }}>
            {t('storage.importBackup')}
            <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={(e) => void handleImportBackup(e)} />
          </label>
        </div>
      </div>

      {msg && <div className="alert-ok" style={{ marginTop: 12 }}>{msg}</div>}
      {errMsg && <div className="alert-warn" style={{ marginTop: 12 }}>{errMsg}</div>}
      {backupPreview && (
        <div className="backup-preview">
          <div className="space-modal-header">
            <strong>{t('storage.backupPreviewTitle')}</strong>
            <button type="button" className="btn-link" style={{ color: '#cbd5e1' }} onClick={() => setBackupPreview(null)}>{t('action.collapse')}</button>
          </div>
          <pre>{backupPreview}</pre>
        </div>
      )}

      {expanded && (
        <div className="byos-config-drawer">
          <div className="segmented" style={{ marginBottom: 12 }}>
            <button type="button" className={mode === 'byos' ? 'seg-btn active' : 'seg-btn'} onClick={() => setMode('byos')}>{t('storage.modeByos')}</button>
            <button type="button" className={mode === 'trial-mirror' ? 'seg-btn active' : 'seg-btn'} onClick={() => setMode('trial-mirror')}>{t('storage.modeTrial')}</button>
          </div>

          {mode === 'byos' && (
            <>
              <StorageSetupWizard
                adapter={controller.adapter} driverType={driverType} r2AuthMode={r2AuthMode}
                gatewayPrefix={gatewayPrefix} uploadEndpoint={uploadEndpoint} token={token}
                r2AccessKeyId={r2AccessKeyId} r2SecretAccessKey={r2SecretAccessKey} psNodeSpaceId={psNodeSpaceId}
                busy={busy || testing} onSelectDriver={handleSelectDriver} onR2AuthModeChange={handleR2AuthModeChange}
                onGatewayPrefixChange={setGatewayPrefix} onUploadEndpointChange={setUploadEndpoint}
                onTokenChange={setToken} onR2AccessKeyIdChange={setR2AccessKeyId}
                onR2SecretAccessKeyChange={setR2SecretAccessKey} onPsNodeSpaceIdChange={setPsNodeSpaceId}
                onAutoProvisionR2={handleAutoProvisionR2} onCopied={setMsg}
              />
              <label className="toggle-inline" style={{ marginTop: 10 }}>
                <input type="checkbox" data-testid="byos-vault-sync-toggle" checked={syncVaultAcrossDevices} onChange={(e) => setSyncVaultAcrossDevices(e.target.checked)} />
                <span>{t('storage.vaultSyncLabel')}</span>
              </label>
            </>
          )}

          <div className="sovereignty-drawer-btns">
            {mode === 'byos' && (
              <button type="button" data-testid="test-storage-btn" className="btn-ghost-xs full" disabled={busy || testing} onClick={() => void handleTestConnection()}>
                {testing ? t('storage.testBusy') : t('storage.testBtn')}
              </button>
            )}
            <button type="button" className="btn-secondary-sm full" disabled={busy || testing} onClick={() => void handleSaveConfig()}>
              {busy ? t('storage.saveBusy') : t('storage.saveBtn')}
            </button>
            {activeManifest && (
              <button type="button" data-testid="migrate-storage-btn" className="btn-primary-sm full" disabled={busy || testing} onClick={() => void handleOpenMigratePreflight()}>
                {busy ? t('storage.migrateBusy') : t('storage.migrateBtn')}
              </button>
            )}
          </div>
        </div>
      )}
      {preflight && (
        <MigrationPreflightModal
          plan={preflight.plan} targetLabel={preflight.settings.driverType.toUpperCase()} busy={busy}
          onConfirm={(opts) => void handleConfirmMigrate(opts)} onClose={() => setPreflight(null)}
        />
      )}
    </aside>
  );
};
