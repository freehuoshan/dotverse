import React, { useEffect, useState } from 'react';
import { buildSpaceUrls } from '@research/sdk-adapter';
import {
  classifyContentCategory,
  type ContentFeedCategory,
  type ContentIndexEntryV1,
} from '@research/shared-types';
import type {
  DiscoveredSpaceCard,
  ReadableContentDocument,
  SocialHubController,
} from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import { ContentDocumentViewer, getDocumentHeading } from './ContentDocumentViewer.js';

interface SpacePreviewModalProps {
  readonly controller: SocialHubController;
  readonly card: DiscoveredSpaceCard;
  readonly onOpenInApp: (dotName: string) => void;
  readonly onClose: () => void;
}

export const SpacePreviewModal: React.FC<SpacePreviewModalProps> = ({
  controller,
  card,
  onOpenInApp,
  onClose,
}) => {
  const { t, formatError } = useI18n();
  const [filter, setFilter] = useState<'all' | ContentFeedCategory>('all');
  const [openedDoc, setOpenedDoc] = useState<ReadableContentDocument | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { hostDotUrl, webGatewayUrl } = buildSpaceUrls(card.manifest.dotName);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleOpenInHost = async () => {
    setErrorMsg(null);
    const res = await controller.adapter.navigateTo(hostDotUrl);
    if (!res.ok) { setErrorMsg(t('preview.hostNavFailed', { message: formatError(res.error) })); return; }
    setActionMsg(t('preview.openedInHost', { url: hostDotUrl }));
  };

  const handleCopyUrl = async () => {
    try { await navigator.clipboard.writeText(webGatewayUrl); setActionMsg(t('preview.copiedUrl', { url: webGatewayUrl })); }
    catch { setActionMsg(t('preview.urlFallback', { url: webGatewayUrl })); }
  };

  const handleReadItem = async (item: ContentIndexEntryV1) => {
    setErrorMsg(null); setOpenedDoc(null);
    const res = await controller.openContentItem(item);
    if (!res.ok) { setErrorMsg(formatError(res.error)); return; }
    setOpenedDoc(res.value);
  };

  const visibleItems = filter === 'all'
    ? card.manifest.items
    : card.manifest.items.filter((i) => classifyContentCategory(i.type) === filter);

  return (
    <div
      className="space-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('preview.dialogAria', { dotName: card.manifest.dotName })}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className={`space-modal theme-${card.manifest.profile.theme}`}>
        <div className="space-modal-header">
          <div>
            <div className="space-card-meta">
              <span className="dot-pill dark">{card.manifest.dotName}</span>
              {card.record.popVerified && <span className="badge-verified">{t('preview.badgePopFull')}</span>}
              {card.signatureValid && <span className="badge-verified">{t('preview.badgeSigFull')}</span>}
            </div>
            <h3 className="modal-title">{card.manifest.profile.displayName}</h3>
          </div>
          <button type="button" className="btn-ghost-sm" onClick={onClose}>{t('preview.close')}</button>
        </div>

        {card.manifest.redirectTo && (
          <div className="alert-subtle redirect-banner" style={{ marginBottom: 10 }}>
            <span>{t('preview.redirectPrefix')} <strong>{card.manifest.redirectTo}</strong></span>
            <button type="button" className="btn-link" onClick={() => onOpenInApp(card.manifest.redirectTo!)}>
              {t('preview.redirectJump', { target: card.manifest.redirectTo })}
            </button>
          </div>
        )}

        <p className="space-bio">{card.manifest.profile.bio}</p>

        {card.manifest.profile.readingNow && card.manifest.profile.readingNow.length > 0 && (
          <div className="reading-inline" style={{ marginBottom: 12 }}>
            <span>{t('preview.readingLabel')}</span>
            <strong>{card.manifest.profile.readingNow.join(' · ')}</strong>
          </div>
        )}

        <div className="tag-list">
          {card.manifest.profile.interests.map((tag) => (
            <span key={tag} className="tag-chip">#{tag}</span>
          ))}
        </div>

        <div className="modal-actions-bar">
          <button type="button" className="btn-primary" onClick={() => void handleOpenInHost()}>
            {t('preview.openInHost')}
          </button>
          <button type="button" className="btn-secondary-sm" onClick={() => onOpenInApp(card.manifest.dotName)}>
            {t('preview.fullscreen')}
          </button>
          <button type="button" className="btn-ghost-sm" onClick={() => void handleCopyUrl()}>
            {t('preview.copyUrl')}
          </button>
        </div>

        {actionMsg && <div className="alert-ok">{actionMsg}</div>}
        {errorMsg && <div className="alert-warn">{errorMsg}</div>}

        <div className="modal-items-section">
          <div className="feed-filter-tabs" style={{ marginBottom: 10 }}>
            {(
              [
                ['all', t('filter.all', { count: card.manifest.items.length })],
                ['post', t('filter.post')],
                ['article', t('filter.article')],
                ['video', t('filter.video')],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" className={filter === k ? 'filter-tab active' : 'filter-tab'} onClick={() => setFilter(k)}>
                {label}
              </button>
            ))}
          </div>

          {visibleItems.length === 0 ? (
            <p className="muted-text">{t('preview.emptyCategory')}</p>
          ) : (
            <ul className="modal-items-list">
              {visibleItems.map((item) => (
                <li key={item.id} className="modal-item-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="modal-item-title">
                      <strong>{item.title}</strong>
                      {item.type === 'video' && (
                        <span className="badge-subtle">
                          {item.videoOrientation === 'portrait' ? t('preview.portraitTag') : t('preview.landscapeTag')}
                        </span>
                      )}
                      {item.visibility === 'circle' && <span className="badge-lock">{t('visibility.circleEncrypted')}</span>}
                    </div>
                    {item.summary && item.summary !== item.title && (
                      <p className="modal-item-summary">{item.summary}</p>
                    )}
                  </div>
                  <button type="button" className="btn-ghost-sm" onClick={() => void handleReadItem(item)}>
                    {item.visibility === 'circle' ? t('action.decryptRead') : item.type === 'video' ? t('action.playVideo') : t('action.readFull')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {openedDoc && (
          <div className="modal-reader-box">
            <div className="space-modal-header">
              <div>
                <span className="badge-verified">{t('reader.verifiedShaShort')}</span>
                <h4 style={{ margin: '6px 0 0', fontFamily: 'var(--font-serif)' }}>
                  {getDocumentHeading(openedDoc, t)}
                </h4>
              </div>
              <button type="button" className="btn-ghost-sm" onClick={() => setOpenedDoc(null)}>
                {t('reader.collapseBody')}
              </button>
            </div>
            <div className="reader-body">
              <ContentDocumentViewer doc={openedDoc} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
