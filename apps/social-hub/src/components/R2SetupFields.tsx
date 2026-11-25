import React from 'react';
import type { R2AuthMode } from '@research/shared-types';
import { useI18n } from '../i18n/index.js';
import {
  DRIVER_PRESETS,
  R2_S3_CORS_TEMPLATE,
  R2_S3_ENDPOINT_PLACEHOLDER,
} from './byos-presets.js';
import { ByosTemplateDrawer } from './ByosTemplateDrawer.js';
import { R2OneClickPanel } from './R2OneClickPanel.js';

interface R2SetupFieldsProps {
  readonly r2AuthMode: R2AuthMode;
  readonly gatewayPrefix: string;
  readonly uploadEndpoint: string;
  readonly token: string;
  readonly r2AccessKeyId: string;
  readonly r2SecretAccessKey: string;
  readonly busy: boolean;
  readonly onR2AuthModeChange: (next: R2AuthMode) => void;
  readonly onGatewayPrefixChange: (val: string) => void;
  readonly onUploadEndpointChange: (val: string) => void;
  readonly onTokenChange: (val: string) => void;
  readonly onR2AccessKeyIdChange: (val: string) => void;
  readonly onR2SecretAccessKeyChange: (val: string) => void;
  readonly onAutoProvisionR2: (apiToken: string, provisionerEndpoint: string) => Promise<void>;
  readonly onCopied: (msg: string) => void;
}

export const R2SetupFields: React.FC<R2SetupFieldsProps> = (props) => {
  const { t } = useI18n();
  return (
    <>
      <div className="segmented" style={{ marginBottom: 4 }}>
        <button
          type="button"
          data-testid="r2-mode-s3"
          className={props.r2AuthMode === 's3' ? 'seg-btn active' : 'seg-btn'}
          onClick={() => props.onR2AuthModeChange('s3')}
        >
          {t('storage.r2ModeS3')}
        </button>
        <button
          type="button"
          data-testid="r2-mode-worker"
          className={props.r2AuthMode === 'worker' ? 'seg-btn active' : 'seg-btn'}
          onClick={() => props.onR2AuthModeChange('worker')}
        >
          {t('storage.r2ModeWorker')}
        </button>
      </div>

      {props.r2AuthMode === 's3' ? (
        <>
          <R2OneClickPanel
            disabled={props.busy}
            onProvision={props.onAutoProvisionR2}
            onCopied={props.onCopied}
          />

          <details className="advanced-drawer" data-testid="r2-manual-s3-drawer">
            <summary>{t('storage.r2ManualSummary')}</summary>
            <div className="clean-form" style={{ marginTop: 8 }}>
              <div className="wizard-steps-list">
                <p>{t('storage.r2S3Step1')}</p>
                <p>{t('storage.r2S3Step2')}</p>
                <p>{t('storage.r2S3Step3')}</p>
              </div>
              <label className="field">
                <span>{t('storage.r2PublicLabel')}</span>
                <input
                  data-testid="r2-public-url-input"
                  value={props.gatewayPrefix}
                  onChange={(e) => props.onGatewayPrefixChange(e.target.value)}
                  placeholder={DRIVER_PRESETS.r2.gateway}
                />
              </label>
              <label className="field">
                <span>{t('storage.r2S3EndpointLabel')}</span>
                <input
                  data-testid="r2-s3-endpoint-input"
                  value={props.uploadEndpoint}
                  onChange={(e) => props.onUploadEndpointChange(e.target.value)}
                  placeholder={R2_S3_ENDPOINT_PLACEHOLDER}
                />
              </label>
              <label className="field">
                <span>{t('storage.r2AccessKeyLabel')}</span>
                <input
                  data-testid="r2-access-key-input"
                  value={props.r2AccessKeyId}
                  onChange={(e) => props.onR2AccessKeyIdChange(e.target.value)}
                  placeholder="32-char R2 Access Key ID"
                />
              </label>
              <label className="field">
                <span>{t('storage.r2SecretKeyLabel')}</span>
                <input
                  type="password"
                  data-testid="r2-secret-key-input"
                  value={props.r2SecretAccessKey}
                  onChange={(e) => props.onR2SecretAccessKeyChange(e.target.value)}
                  placeholder="64-char R2 Secret Access Key"
                />
              </label>
              <details className="advanced-drawer" data-testid="r2-cors-drawer">
                <summary>{t('storage.r2CorsSummary')}</summary>
                <div className="backup-preview" style={{ marginTop: 8 }}>
                  <div className="space-modal-header">
                    <strong>{t('storage.r2CorsHeader')}</strong>
                    <button
                      type="button"
                      className="btn-link"
                      style={{ color: '#cbd5e1' }}
                      onClick={() => {
                        void navigator.clipboard?.writeText(R2_S3_CORS_TEMPLATE).catch(() => null);
                        props.onCopied(t('storage.r2CorsCopied'));
                      }}
                    >
                      {t('action.copyCode')}
                    </button>
                  </div>
                  <pre>{R2_S3_CORS_TEMPLATE}</pre>
                </div>
              </details>
            </div>
          </details>
        </>
      ) : (
        <>
          <label className="field">
            <span>{t('storage.gatewayLabel')}</span>
            <input value={props.gatewayPrefix} onChange={(e) => props.onGatewayPrefixChange(e.target.value)} placeholder={DRIVER_PRESETS.r2.gateway} />
          </label>
          <label className="field">
            <span>{t('storage.uploadLabel')}</span>
            <input value={props.uploadEndpoint} onChange={(e) => props.onUploadEndpointChange(e.target.value)} placeholder={DRIVER_PRESETS.r2.upload} />
          </label>
          <label className="field">
            <span>{t('storage.tokenLabel')}</span>
            <input type="password" value={props.token} onChange={(e) => props.onTokenChange(e.target.value)} placeholder="Bearer Token" />
          </label>
          <p className="muted-text">{t('preset.r2.hint')}</p>
          <ByosTemplateDrawer driverType="r2" onCopied={props.onCopied} />
        </>
      )}
    </>
  );
};
