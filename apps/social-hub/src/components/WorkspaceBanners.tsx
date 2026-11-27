import React from 'react';
import type { AppError, SpaceUpdateSignalV1 } from '@research/shared-types';
import { useI18n } from '../i18n/index.js';

export interface WorkspaceBannersProps {
  readonly hasSession: boolean;
  readonly connectError: AppError | null;
  readonly canonicalHostUrl: string | null;
  readonly restoredDotName: string | null;
  readonly vaultRestoredDriver: string | null;
  readonly recentGossip: SpaceUpdateSignalV1 | null;
  readonly onTryDevAccount: () => void;
  readonly onSwitchCanonicalHost: () => void;
  readonly onDismissCanonicalHost: () => void;
  readonly onDismissRestored: () => void;
  readonly onDismissVaultRestored: () => void;
  readonly onDismissGossip: () => void;
}

export const WorkspaceBanners: React.FC<WorkspaceBannersProps> = ({
  hasSession,
  connectError,
  canonicalHostUrl,
  restoredDotName,
  vaultRestoredDriver,
  recentGossip,
  onTryDevAccount,
  onSwitchCanonicalHost,
  onDismissCanonicalHost,
  onDismissRestored,
  onDismissVaultRestored,
  onDismissGossip,
}) => {
  const { t, formatError } = useI18n();
  return (
    <>
      {canonicalHostUrl && (
        <div
          className="alert-warn"
          data-testid="canonical-host-entry-banner"
          style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
        >
          <span>{t('banner.canonicalHostWarn')}</span>
          <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button type="button" className="btn-primary-sm" data-testid="switch-canonical-host-btn" onClick={onSwitchCanonicalHost}>
              {t('banner.canonicalHostBtn')}
            </button>
            <button type="button" className="btn-link" onClick={onDismissCanonicalHost}>
              {t('banner.close')}
            </button>
          </span>
        </div>
      )}

      {connectError && !hasSession && (
        <div className="alert-subtle">
          <span>{t('banner.readOnlyMode', { reason: formatError(connectError) })}</span>
          <button type="button" className="btn-link" onClick={onTryDevAccount}>
            {t('banner.tryDevAccount')}
          </button>
        </div>
      )}

      {restoredDotName && (
        <div className="alert-ok" style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between' }}>
          <span>{t('banner.restoredFromChain', { dotName: restoredDotName })}</span>
          <button type="button" className="btn-link" onClick={onDismissRestored}>
            {t('banner.gotIt')}
          </button>
        </div>
      )}

      {vaultRestoredDriver && (
        <div
          className="alert-ok"
          data-testid="vault-restored-banner"
          style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between' }}
        >
          <span>{t('banner.vaultRestored', { driver: vaultRestoredDriver.toUpperCase() })}</span>
          <button type="button" className="btn-link" onClick={onDismissVaultRestored}>
            {t('banner.gotIt')}
          </button>
        </div>
      )}

      {recentGossip && (
        <div className="live-toast">
          <span className="live-pulse" />
          <span><strong>{recentGossip.dot}</strong> {t('banner.gossipUpdated')}</span>
          <button type="button" className="btn-link" onClick={onDismissGossip}>
            {t('banner.close')}
          </button>
        </div>
      )}
    </>
  );
};
