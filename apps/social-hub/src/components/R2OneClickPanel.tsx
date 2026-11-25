import React, { useState } from 'react';
import { useI18n } from '../i18n/index.js';
import {
  CLOUDFLARE_R2_TOKEN_TEMPLATE_URL,
  R2_PROVISIONER_WORKER_CODE,
  loadSavedProvisionerUrl,
  saveProvisionerUrl,
} from './r2-provision-presets.js';

interface R2OneClickPanelProps {
  readonly disabled: boolean;
  readonly onProvision: (apiToken: string, provisionerEndpoint: string) => Promise<void>;
  readonly onCopied: (msg: string) => void;
}

export const R2OneClickPanel: React.FC<R2OneClickPanelProps> = ({
  disabled,
  onProvision,
  onCopied,
}) => {
  const { t } = useI18n();
  const [cfToken, setCfToken] = useState('');
  const [provisionerUrl, setProvisionerUrl] = useState(() => loadSavedProvisionerUrl());

  const handleProvisionerChange = (val: string) => {
    setProvisionerUrl(val);
    saveProvisionerUrl(val);
  };

  return (
    <div className="r2-oneclick-box" data-testid="r2-oneclick-panel">
      <div className="wizard-steps-list">
        <p><strong>{t('storage.r2AutoTitle')}</strong></p>
        <p>{t('storage.r2AutoDesc')}</p>
        <a
          href={CLOUDFLARE_R2_TOKEN_TEMPLATE_URL}
          target="_blank"
          rel="noreferrer"
          className="md-link"
          style={{ fontSize: 12.5, fontWeight: 600 }}
        >
          {t('storage.r2AutoGetToken')}
        </a>
      </div>

      <label className="field" style={{ marginTop: 8 }}>
        <span>{t('storage.r2AutoTokenLabel')}</span>
        <input
          type="password"
          data-testid="r2-auto-token-input"
          value={cfToken}
          onChange={(e) => setCfToken(e.target.value)}
          placeholder="Cloudflare API Token (Workers R2 Edit + Account Settings Read)"
        />
      </label>

      <button
        type="button"
        data-testid="r2-auto-provision-btn"
        className="btn-primary-sm full"
        disabled={disabled || cfToken.trim().length < 16}
        onClick={() => void onProvision(cfToken.trim(), provisionerUrl.trim())}
      >
        {disabled ? t('storage.r2AutoBusy') : t('storage.r2AutoBtn')}
      </button>

      <details className="advanced-drawer" data-testid="r2-provisioner-url-drawer" style={{ marginTop: 8 }}>
        <summary>{t('storage.r2ProvisionerSummary')}</summary>
        <div className="clean-form" style={{ marginTop: 8 }}>
          <label className="field">
            <span>{t('storage.r2ProvisionerUrlLabel')}</span>
            <input
              data-testid="r2-provisioner-url-input"
              value={provisionerUrl}
              onChange={(e) => handleProvisionerChange(e.target.value)}
              placeholder="https://dotverse-r2-provisioner.free-huoshan.workers.dev/provision-r2"
            />
          </label>
          <p className="muted-text" style={{ fontSize: 11.5 }}>{t('storage.r2ProvisionerHint')}</p>
          <button
            type="button"
            className="btn-ghost-xs"
            onClick={() => {
              void navigator.clipboard?.writeText(R2_PROVISIONER_WORKER_CODE).catch(() => null);
              onCopied(t('storage.r2ProvisionerCopied'));
            }}
          >
            {t('storage.r2ProvisionerCopyCode')}
          </button>
        </div>
      </details>
    </div>
  );
};
