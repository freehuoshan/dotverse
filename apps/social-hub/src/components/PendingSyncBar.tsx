import React, { useState } from 'react';
import type { SpaceManifestV1 } from '@research/shared-types';
import type {
  ManifestConflictState,
  PendingChainSyncStateV1,
  SocialHubController,
} from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';

interface PendingSyncBarProps {
  readonly controller: SocialHubController;
  readonly activeManifest: SpaceManifestV1 | null;
  readonly pendingSync: PendingChainSyncStateV1;
  readonly onConflictDetected?: (conflict: ManifestConflictState) => void;
  readonly onSynced: (receipt: {
    readonly manifest: SpaceManifestV1;
    readonly manifestUri: string;
    readonly state: PendingChainSyncStateV1;
  }) => void;
}

export const PendingSyncBar: React.FC<PendingSyncBarProps> = ({
  controller,
  activeManifest,
  pendingSync,
  onConflictDetected,
  onSynced,
}) => {
  const { t, formatError } = useI18n();
  const [syncing, setSyncing] = useState(false);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (!activeManifest) return null;
  if (pendingSync.pendingCount <= 0 && !okMsg && !errMsg) return null;

  const handleSyncNow = async () => {
    setSyncing(true);
    setOkMsg(null);
    setErrMsg(null);
    const res = await controller.syncPendingChangesToChain();
    setSyncing(false);
    if (!res.ok) {
      if (
        res.error.code === 'VERSION_CONFLICT' &&
        res.error.cause &&
        typeof res.error.cause === 'object' &&
        'remoteManifest' in res.error.cause
      ) {
        onConflictDetected?.(res.error.cause as ManifestConflictState);
      }
      setErrMsg(
        t('sync.errSync', { code: res.error.code, message: formatError(res.error) })
      );
      return;
    }
    onSynced({
      manifest: res.value.manifest,
      manifestUri: res.value.manifestUri,
      state: res.value.state,
    });
    setOkMsg(
      t('sync.done', { count: res.value.syncedCount, uri: res.value.manifestUri })
    );
  };

  return (
    <div className="pending-sync-wrapper">
      {pendingSync.pendingCount > 0 && (
        <div className="alert-subtle pending-sync-bar" style={{ marginBottom: 0 }}>
          <span>
            {t('sync.pendingPrefix')} <strong>{activeManifest.dotName}</strong>{' '}
            {t('sync.pendingDesc', { count: pendingSync.pendingCount })}
          </span>
          <button
            type="button"
            className="btn-primary-sm"
            data-testid="sync-manifest-chain-btn"
            disabled={syncing}
            onClick={() => void handleSyncNow()}
          >
            {syncing ? t('sync.syncing') : t('sync.syncBtn', { count: pendingSync.pendingCount })}
          </button>
        </div>
      )}
      {okMsg && (
        <div
          className="alert-ok pending-sync-ok"
          style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 10 }}
        >
          <span>{okMsg}</span>
          <button type="button" className="btn-link" onClick={() => setOkMsg(null)}>
            {t('banner.gotIt')}
          </button>
        </div>
      )}
      {errMsg && (
        <div className="alert-warn" style={{ marginTop: 8 }}>
          {errMsg}
        </div>
      )}
    </div>
  );
};
