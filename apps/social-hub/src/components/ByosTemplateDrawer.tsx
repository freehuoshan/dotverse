import React from 'react';
import type { StorageDriverType } from '@research/shared-types';
import { useI18n } from '../i18n/index.js';
import { GDRIVE_APPS_SCRIPT_TEMPLATE, R2_WORKER_TEMPLATE } from './byos-presets.js';

interface ByosTemplateDrawerProps {
  readonly driverType: StorageDriverType;
  readonly onCopied: (msg: string) => void;
}

export const ByosTemplateDrawer: React.FC<ByosTemplateDrawerProps> = ({
  driverType,
  onCopied,
}) => {
  const { t } = useI18n();
  if (driverType !== 'r2' && driverType !== 'gdrive') return null;

  const isGdrive = driverType === 'gdrive';
  const summary = isGdrive ? t('drawer.gdrive.summary') : t('drawer.r2.summary');
  const header = isGdrive ? t('drawer.gdrive.header') : t('drawer.r2.header');
  const code = isGdrive ? GDRIVE_APPS_SCRIPT_TEMPLATE : R2_WORKER_TEMPLATE;

  return (
    <details className="advanced-drawer" data-testid={`template-drawer-${driverType}`}>
      <summary>{summary}</summary>
      {isGdrive && (
        <ol className="muted-text" style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.6 }}>
          <li>{t('drawer.gdrive.step1')}</li>
          <li>{t('drawer.gdrive.step2')}</li>
          <li>{t('drawer.gdrive.step3')}</li>
          <li>{t('drawer.gdrive.step4')}</li>
        </ol>
      )}
      <div className="backup-preview" style={{ marginTop: 8 }}>
        <div className="space-modal-header">
          <strong>{header}</strong>
          <button
            type="button"
            className="btn-link"
            style={{ color: '#cbd5e1' }}
            onClick={() => {
              void navigator.clipboard?.writeText(code).catch(() => null);
              onCopied(isGdrive ? t('drawer.gdrive.copied') : t('drawer.r2.copied'));
            }}
          >
            {t('action.copyCode')}
          </button>
        </div>
        <pre>{code}</pre>
      </div>
    </details>
  );
};
