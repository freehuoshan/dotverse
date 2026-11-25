import React, { useEffect, useState } from 'react';
import {
  classifyContentCategory,
  verifySpaceManifestSignature,
  type ContentFeedCategory,
  type ContentIndexEntryV1,
} from '@research/shared-types';
import { buildSpaceUrls, type PolkadotProductAdapter } from '@research/sdk-adapter';
import {
  resolveReadOnlySpace,
  verifyAndReadSpaceContent,
  type ReadOnlySpaceDocument,
  type ResolvedStandaloneSpace,
} from '../services/space-mode.js';
import { LocaleSwitcher, useI18n, type TranslateFn } from '../i18n/index.js';
import { ContentDocumentViewer, getDocumentHeading } from './ContentDocumentViewer.js';

interface StandaloneSpaceViewProps {
  readonly adapter: PolkadotProductAdapter;
  readonly targetDot: string;
  readonly onExitToHub: (focusDot?: string) => void;
}

function itemBadge(item: ContentIndexEntryV1, t: TranslateFn): string {
  if (item.type === 'video') {
    return item.videoOrientation === 'portrait' ? t('itemType.videoPortrait') : t('itemType.videoLandscape');
  }
  if (item.type === 'post' || item.type === 'media_post') return t('itemType.post');
  if (item.type === 'book_note') return t('itemType.bookNoteFull');
  if (item.type === 'book_list') return t('itemType.bookList');
  return t('itemType.articleWrite');
}

export const StandaloneSpaceView: React.FC<StandaloneSpaceViewProps> = ({
  adapter,
  targetDot,
  onExitToHub,
}) => {
  const { t, formatError } = useI18n();
  const [bundle, setBundle] = useState<ResolvedStandaloneSpace | null>(null);
  const [filter, setFilter] = useState<'all' | ContentFeedCategory>('all');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeDoc, setActiveDoc] = useState<ReadOnlySpaceDocument | null>(null);
  const [activeEntry, setActiveEntry] = useState<ContentIndexEntryV1 | null>(null);
  const [readingBusy, setReadingBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSpace = async (attempt = 0) => {
      setLoading(true); setErrorMsg(null); setActiveDoc(null); setActiveEntry(null);
      const res = await resolveReadOnlySpace(adapter, targetDot);
      if (!active) return;
      if (res.ok) { setLoading(false); setBundle(res.value); return; }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500));
        if (active) await loadSpace(attempt + 1);
        return;
      }
      setLoading(false); setBundle(null); setErrorMsg(formatError(res.error));
    };
    void loadSpace();
    return () => { active = false; };
  }, [adapter, targetDot]);

  const handleOpenItem = async (entry: ContentIndexEntryV1) => {
    setReadingBusy(true); setErrorMsg(null);
    const res = await verifyAndReadSpaceContent(adapter, entry);
    setReadingBusy(false);
    if (!res.ok) { setErrorMsg(formatError(res.error)); return; }
    setActiveEntry(entry); setActiveDoc(res.value);
  };

  const themeClass = bundle
    ? `standalone-page theme-${bundle.manifest.profile.theme}`
    : 'standalone-page theme-serif-light';

  const allItems = bundle?.manifest.items ?? [];
  const filteredItems = filter === 'all'
    ? allItems
    : allItems.filter((i) => classifyContentCategory(i.type) === filter);

  return (
    <div className={themeClass}>
      <nav className="standalone-nav">
        <button type="button" className="btn-ghost" onClick={() => onExitToHub()}>
          {t('standalone.backToHub')}
        </button>
        <div className="rail-controls">
          <span className="dot-pill">{targetDot}</span>
          <LocaleSwitcher compact />
        </div>
      </nav>

      <main className="standalone-container">
        {loading && <div className="empty-state"><p>{t('standalone.loading', { dotName: targetDot })}</p></div>}
        {errorMsg && <div className="alert-warn">{errorMsg}</div>}

        {bundle && (
          <>
            {bundle.manifest.redirectTo && (
              <div className="alert-subtle redirect-banner" style={{ marginBottom: 16 }}>
                <span>{t('standalone.redirectNotice')} <strong>{bundle.manifest.redirectTo}</strong></span>
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    void adapter.navigateTo(buildSpaceUrls(bundle.manifest.redirectTo!).hostDotUrl);
                    onExitToHub(bundle.manifest.redirectTo);
                  }}
                >
                  {t('preview.redirectJump', { target: bundle.manifest.redirectTo })}
                </button>
              </div>
            )}

            <header className="standalone-hero">
              <div className="standalone-badges">
                <span className="dot-pill dark">{bundle.manifest.dotName}</span>
                {bundle.record.popVerified && <span className="badge-verified">{t('preview.badgePopFull')}</span>}
                {verifySpaceManifestSignature(bundle.manifest).ok && (
                  <span className="badge-verified">{t('preview.badgeSigFull')}</span>
                )}
              </div>
              <h1>{bundle.manifest.profile.displayName}</h1>
              <p className="standalone-bio">{bundle.manifest.profile.bio}</p>
              {bundle.manifest.profile.readingNow && bundle.manifest.profile.readingNow.length > 0 && (
                <div className="reading-shelf">
                  <span className="shelf-label">{t('preview.readingLabel')}</span>
                  <span>{bundle.manifest.profile.readingNow.join(' · ')}</span>
                </div>
              )}
              <div className="tag-list">
                {bundle.manifest.profile.interests.map((tag) => (
                  <span key={tag} className="tag-chip">#{tag}</span>
                ))}
              </div>
            </header>

            {activeDoc && activeEntry ? (
              <article className="reader-article">
                <div className="reader-article-bar">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => { setActiveDoc(null); setActiveEntry(null); }}
                  >
                    {t('standalone.backToList')}
                  </button>
                  <span className="badge-subtle">{t('reader.verifiedSha')}</span>
                </div>

                <h2>
                  {'ciphertext' in activeDoc ? t('standalone.encryptedTitle') : getDocumentHeading(activeDoc, t)}
                </h2>

                {'ciphertext' in activeDoc ? (
                  <div className="encrypted-callout">
                    <p>
                      {t('standalone.encryptedDesc', {
                        algorithm: activeDoc.algorithm,
                        count: activeDoc.recipientKeyBoxes.length,
                      })}
                    </p>
                    <button type="button" className="btn-primary" onClick={() => onExitToHub(targetDot)}>
                      {t('standalone.decryptOnHub')}
                    </button>
                  </div>
                ) : (
                  <ContentDocumentViewer doc={activeDoc} />
                )}
              </article>
            ) : (
              <section className="standalone-feed">
                <div className="feed-filter-tabs" style={{ marginBottom: 14 }} role="tablist" aria-label={t('standalone.filterAria')}>
                  {(
                    [
                      ['all', t('filter.all', { count: allItems.length })],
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

                {filteredItems.length === 0 ? (
                  <div className="empty-state">{t('standalone.emptyCategory')}</div>
                ) : (
                  <div className="standalone-list">
                    {filteredItems.map((item) => (
                      <article key={item.id} className="standalone-item">
                        <div className="item-meta-line">
                          <span>{itemBadge(item, t)}</span>
                          {(item.visibility === 'circle' || item.visibility === 'private') && (
                            <span className="badge-lock">
                              {item.visibility === 'private' ? t('visibility.labelPrivate') : t('visibility.circleOnly')}
                            </span>
                          )}
                        </div>
                        <h3>{item.title}</h3>
                        {item.summary && item.summary !== item.title && <p>{item.summary}</p>}
                        {item.mediaPreviewUri && (
                          <img
                            src={item.mediaPreviewUri}
                            alt={item.title}
                            className={item.videoOrientation === 'portrait' ? 'feed-thumb portrait' : 'feed-thumb'}
                            loading="lazy"
                            style={{ marginBottom: 12 }}
                          />
                        )}
                        <button
                          type="button"
                          className="btn-secondary-sm"
                          disabled={readingBusy}
                          onClick={() => void handleOpenItem(item)}
                        >
                          {item.visibility === 'circle' || item.visibility === 'private'
                            ? t('action.verifyEnvelope')
                            : item.type === 'video'
                              ? t('action.playVideo')
                              : item.type === 'post' || item.type === 'media_post'
                                ? t('action.viewDetails')
                                : t('action.readFull')}
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
