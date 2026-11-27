import React from 'react';
import type { R2AuthMode, StorageDriverType } from '@research/shared-types';
import type { PolkadotProductAdapter } from '@research/sdk-adapter';
import { useI18n, type TranslationKey } from '../i18n/index.js';
import { DRIVER_PRESETS } from './byos-presets.js';
import { ByosTemplateDrawer } from './ByosTemplateDrawer.js';
import { PsNodeSetupFields } from './PsNodeSetupFields.js';
import { R2SetupFields } from './R2SetupFields.js';

export interface StorageSetupWizardProps {
  readonly adapter: PolkadotProductAdapter;
  readonly driverType: StorageDriverType;
  readonly r2AuthMode: R2AuthMode;
  readonly gatewayPrefix: string;
  readonly uploadEndpoint: string;
  readonly token: string;
  readonly r2AccessKeyId: string;
  readonly r2SecretAccessKey: string;
  readonly psNodeSpaceId: string;
  readonly busy: boolean;
  readonly onSelectDriver: (next: StorageDriverType, nextR2Mode?: R2AuthMode) => void;
  readonly onR2AuthModeChange: (next: R2AuthMode) => void;
  readonly onGatewayPrefixChange: (val: string) => void;
  readonly onUploadEndpointChange: (val: string) => void;
  readonly onTokenChange: (val: string) => void;
  readonly onR2AccessKeyIdChange: (val: string) => void;
  readonly onR2SecretAccessKeyChange: (val: string) => void;
  readonly onPsNodeSpaceIdChange: (val: string) => void;
  readonly onAutoProvisionR2: (apiToken: string, provisionerEndpoint: string) => Promise<void>;
  readonly onCopied: (msg: string) => void;
}

const PRESET_LABEL_KEYS: Record<StorageDriverType, TranslationKey> = {
  r2: 'preset.r2.label',
  ipfs: 'preset.ipfs.label',
  gdrive: 'preset.gdrive.label',
  arweave: 'preset.arweave.label',
  'ps-node': 'preset.psNode.label',
};

export const StorageSetupWizard: React.FC<StorageSetupWizardProps> = (props) => {
  const { t } = useI18n();
  const { driverType } = props;

  return (
    <div className="clean-form">
      <div className="wizard-caption">{t('storage.wizardTitle')}</div>
      <div className="storage-scenario-grid" role="group" aria-label={t('storage.wizardTitle')}>
        <button
          type="button"
          data-testid="scenario-card-r2"
          className={driverType === 'r2' ? 'storage-scenario-card active' : 'storage-scenario-card'}
          onClick={() => props.onSelectDriver('r2', 's3')}
        >
          <strong>{t('storage.cardR2Title')}</strong>
          <span>{t('storage.cardR2Sub')}</span>
        </button>
        <button
          type="button"
          data-testid="scenario-card-ipfs"
          className={driverType === 'ipfs' ? 'storage-scenario-card active' : 'storage-scenario-card'}
          onClick={() => props.onSelectDriver('ipfs')}
        >
          <strong>{t('storage.cardIpfsTitle')}</strong>
          <span>{t('storage.cardIpfsSub')}</span>
        </button>
      </div>

      <label className="field">
        <span>{t('storage.moreProviders')}</span>
        <select
          aria-label={t('storage.selectProvider')}
          value={driverType}
          onChange={(e) => props.onSelectDriver(e.target.value as StorageDriverType)}
        >
          <option value="r2">{t(PRESET_LABEL_KEYS.r2)}</option>
          <option value="ipfs">{t(PRESET_LABEL_KEYS.ipfs)}</option>
          <option value="gdrive">{t(PRESET_LABEL_KEYS.gdrive)}</option>
          <option value="arweave">{t(PRESET_LABEL_KEYS.arweave)}</option>
          {driverType === 'ps-node' && <option value="ps-node">{t(PRESET_LABEL_KEYS['ps-node'])}</option>}
        </select>
      </label>

      {driverType === 'r2' && (
        <R2SetupFields
          r2AuthMode={props.r2AuthMode}
          gatewayPrefix={props.gatewayPrefix}
          uploadEndpoint={props.uploadEndpoint}
          token={props.token}
          r2AccessKeyId={props.r2AccessKeyId}
          r2SecretAccessKey={props.r2SecretAccessKey}
          busy={props.busy}
          onR2AuthModeChange={props.onR2AuthModeChange}
          onGatewayPrefixChange={props.onGatewayPrefixChange}
          onUploadEndpointChange={props.onUploadEndpointChange}
          onTokenChange={props.onTokenChange}
          onR2AccessKeyIdChange={props.onR2AccessKeyIdChange}
          onR2SecretAccessKeyChange={props.onR2SecretAccessKeyChange}
          onAutoProvisionR2={props.onAutoProvisionR2}
          onCopied={props.onCopied}
        />
      )}

      {driverType === 'ipfs' && (
        <>
          <div className="wizard-steps-list">
            <p>{t('storage.pinataQuickHint')}</p>
            <a href="https://app.pinata.cloud/developers/api-keys" target="_blank" rel="noreferrer" className="md-link" style={{ fontSize: 12.5, fontWeight: 600 }}>
              {t('storage.pinataGetKey')}
            </a>
          </div>
          <label className="field">
            <span>{t('storage.pinataJwtLabel')}</span>
            <input type="password" data-testid="pinata-jwt-input" value={props.token} onChange={(e) => props.onTokenChange(e.target.value)} placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." />
          </label>
          <details className="advanced-drawer">
            <summary>{t('storage.pinataAdvanced')}</summary>
            <div className="clean-form" style={{ marginTop: 8 }}>
              <label className="field">
                <span>{t('storage.gatewayLabel')}</span>
                <input value={props.gatewayPrefix} onChange={(e) => props.onGatewayPrefixChange(e.target.value)} placeholder={DRIVER_PRESETS.ipfs.gateway} />
              </label>
              <label className="field">
                <span>{t('storage.uploadLabel')}</span>
                <input value={props.uploadEndpoint} onChange={(e) => props.onUploadEndpointChange(e.target.value)} placeholder={DRIVER_PRESETS.ipfs.upload} />
              </label>
            </div>
          </details>
        </>
      )}

      {driverType === 'gdrive' && (
        <>
          <label className="field">
            <span>{t('storage.gdriveUrlLabel')}</span>
            <input
              data-testid="gdrive-url-input"
              value={props.gatewayPrefix}
              onChange={(e) => {
                props.onGatewayPrefixChange(e.target.value);
                props.onUploadEndpointChange(e.target.value);
              }}
              placeholder={DRIVER_PRESETS.gdrive.gateway}
            />
          </label>
          <label className="field">
            <span>{t('storage.gdriveTokenLabel')}</span>
            <input type="password" data-testid="gdrive-token-input" value={props.token} onChange={(e) => props.onTokenChange(e.target.value)} placeholder="UPLOAD_TOKEN" />
          </label>
          <p className="muted-text">{t('preset.gdrive.hint')}</p>
          <ByosTemplateDrawer driverType="gdrive" onCopied={props.onCopied} />
        </>
      )}

      {driverType === 'arweave' && (
        <>
          <label className="field">
            <span>{t('storage.gatewayLabel')}</span>
            <input value={props.gatewayPrefix} onChange={(e) => props.onGatewayPrefixChange(e.target.value)} placeholder={DRIVER_PRESETS.arweave.gateway} />
          </label>
          <label className="field">
            <span>{t('storage.uploadLabel')}</span>
            <input value={props.uploadEndpoint} onChange={(e) => props.onUploadEndpointChange(e.target.value)} placeholder={DRIVER_PRESETS.arweave.upload} />
          </label>
          <label className="field">
            <span>{t('storage.tokenLabel')}</span>
            <input type="password" value={props.token} onChange={(e) => props.onTokenChange(e.target.value)} placeholder="Bearer Token" />
          </label>
          <p className="muted-text">{t('preset.arweave.hint')}</p>
        </>
      )}

      <details
        className="advanced-drawer"
        data-testid="ps-node-advanced-drawer"
        open={driverType === 'ps-node'}
        style={{ marginTop: 8 }}
      >
        <summary>{t('storage.psNodeSummary')}</summary>
        <PsNodeSetupFields
          adapter={props.adapter}
          isActiveDriver={driverType === 'ps-node'}
          origin={props.gatewayPrefix}
          spaceId={props.psNodeSpaceId}
          busy={props.busy}
          onActivatePsNode={() => props.onSelectDriver('ps-node')}
          onOriginChange={props.onGatewayPrefixChange}
          onSpaceIdChange={props.onPsNodeSpaceIdChange}
          onNotice={props.onCopied}
        />
      </details>
    </div>
  );
};
