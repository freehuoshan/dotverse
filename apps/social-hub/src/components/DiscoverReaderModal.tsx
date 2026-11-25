import React from 'react';
import type { ReadableContentDocument } from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import { ContentDocumentViewer, getDocumentHeading } from './ContentDocumentViewer.js';

interface DiscoverReaderModalProps {
  readonly doc: ReadableContentDocument;
  readonly onClose: () => void;
}

export const DiscoverReaderModal: React.FC<DiscoverReaderModalProps> = ({ doc, onClose }) => {
  const { t } = useI18n();
  return (
    <div
      className="space-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="space-modal reader-modal">
        <div className="space-modal-header">
          <div>
            <span className="badge-verified">{t('reader.verifiedSha')}</span>
            <h3 className="modal-title" style={{ margin: '8px 0 0' }}>
              {getDocumentHeading(doc, t)}
            </h3>
          </div>
          <button type="button" className="btn-ghost-sm" onClick={onClose}>
            {t('reader.close')}
          </button>
        </div>
        <div className="reader-body">
          <ContentDocumentViewer doc={doc} />
        </div>
      </div>
    </div>
  );
};
