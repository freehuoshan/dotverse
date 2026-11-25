import React, { useEffect, useState } from 'react';
import {
  classifyContentCategory,
  type ContentFeedCategory,
  type ContentIndexEntryV1,
} from '@research/shared-types';
import {
  buildAgentDiscoveryFeed,
  loadFollowingDots,
  toggleFollowDot,
} from '../services/discovery-matcher.js';
import type {
  DiscoveredSpaceCard,
  ReadableContentDocument,
  SocialHubController,
} from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import { SpacePreviewModal } from './SpacePreviewModal.js';
import { DiscoverReaderModal } from './DiscoverReaderModal.js';
import { getAvatarGradient, getMonogram } from './avatar-utils.js';

interface DiscoveryPlazaPanelProps {
  readonly controller: SocialHubController;
  readonly refreshVersion: number;
  readonly initialQuery?: string;
  readonly hasActiveSpace?: boolean;
  readonly onStartOnboarding?: (mode: 'subname' | 'standalone') => void;
  readonly onOpenSpaceInApp: (dotName: string) => void;
}

const PRESET_TOPICS = ['philosophy', 'polkadot', 'cognitive-science', 'local-first', 'books'];

export const DiscoveryPlazaPanel: React.FC<DiscoveryPlazaPanelProps> = ({
  controller,
  refreshVersion,
  initialQuery = '',
  hasActiveSpace = false,
  onStartOnboarding,
  onOpenSpaceInApp,
}) => {
  const { t, formatError } = useI18n();
  const [queryText, setQueryText] = useState(initialQuery);
  const [desiredTagInput, setDesiredTagInput] = useState('philosophy, polkadot');
  const [requirePoP, setRequirePoP] = useState(true);
  const [onlyFollowing, setOnlyFollowing] = useState(false);
  const [contentFilter, setContentFilter] = useState<'all' | ContentFeedCategory>('all');
  const [followingDots, setFollowingDots] = useState<readonly string[]>([]);
  const [pageSize, setPageSize] = useState(6);
  const [cards, setCards] = useState<readonly DiscoveredSpaceCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSpace, setSelectedSpace] = useState<DiscoveredSpaceCard | null>(null);
  const [openedDoc, setOpenedDoc] = useState<ReadableContentDocument | null>(null);
  const [agentFeedJson, setAgentFeedJson] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  const runSearch = async (overrideTags?: string, overrideQuery?: string, attempt = 0) => {
    setLoading(true); setReadError(null);
    const desiredTags = (overrideTags ?? desiredTagInput).split(',').map((s) => s.trim()).filter(Boolean);
    const [res, followed] = await Promise.all([
      controller.discoverSpaces({ queryText: overrideQuery ?? queryText, requirePoP, desiredTags, limit: 24 }),
      loadFollowingDots(controller.adapter),
    ]);
    setFollowingDots(followed);
    if (res.ok) { setLoading(false); setCards(res.value); return; }
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500));
      await runSearch(overrideTags, overrideQuery, attempt + 1);
      return;
    }
    setLoading(false); setReadError(t('discover.loadFailed', { message: formatError(res.error) }));
  };

  useEffect(() => { setQueryText(initialQuery); void runSearch(undefined, initialQuery); }, [refreshVersion, requirePoP, initialQuery]);

  const handleToggleTopic = (topic: string) => {
    const current = desiredTagInput.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const next = current.includes(topic) ? current.filter((x) => x !== topic) : [...current, topic];
    const nextStr = next.join(', ');
    setDesiredTagInput(nextStr); void runSearch(nextStr);
  };

  const handleToggleFollow = async (dotName: string) => { setFollowingDots(await toggleFollowDot(controller.adapter, dotName)); };
  const handleExportAgentFeed = () => {
    const tags = desiredTagInput.split(',').map((s) => s.trim()).filter(Boolean);
    setAgentFeedJson(JSON.stringify(buildAgentDiscoveryFeed(cards, tags), null, 2));
  };
  const handleOpenContent = async (item: ContentIndexEntryV1) => {
    setReadError(null); setOpenedDoc(null);
    const res = await controller.openContentItem(item);
    if (!res.ok) { setReadError(formatError(res.error)); return; }
    setOpenedDoc(res.value);
  };

  const activeTopics = new Set(desiredTagInput.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  const byFollow = onlyFollowing
    ? cards.filter((c) => followingDots.includes(c.manifest.dotName.toLowerCase()))
    : cards;
  const filteredCards = contentFilter === 'all'
    ? byFollow
    : byFollow.filter((c) => c.manifest.items.some((i) => classifyContentCategory(i.type) === contentFilter));
  const visibleCards = filteredCards.slice(0, pageSize);

  return (
    <section className="view-section">
      <div className="discover-header-row">
        <div className="hero-intro">
          <h1>{t('discover.title')}</h1>
          <p>{t('discover.subtitle')}</p>
        </div>
        {!loading && (
          <div className="discover-count-pill">
            <span className="status-dot ok" />
            <span>{t('discover.countSpaces', { count: filteredCards.length })}</span>
          </div>
        )}
      </div>

      {!hasActiveSpace && onStartOnboarding && (
        <div className="cta-banner">
          <div>
            <strong>{t('discover.ctaTitle')}</strong>
            <p className="muted-text">{t('discover.ctaDesc')}</p>
          </div>
          <div className="cta-banner-actions">
            <button type="button" className="btn-primary-sm" onClick={() => onStartOnboarding('subname')}>{t('discover.ctaSubname')}</button>
            <button type="button" className="btn-ghost-sm" onClick={() => onStartOnboarding('standalone')}>{t('discover.ctaStandalone')}</button>
          </div>
        </div>
      )}

      <form className="search-bar command-filter-hub" onSubmit={(e) => { e.preventDefault(); void runSearch(); }}>
        <div className="search-bar-main">
          <span className="search-icon" aria-hidden="true">⌕</span>
          <input className="search-input" value={queryText} onChange={(e) => setQueryText(e.target.value)} placeholder={t('discover.searchPlaceholder')} />
          <button type="submit" className="btn-primary-sm">{t('discover.searchBtn')}</button>
        </div>

        <div className="search-bar-toolbar">
          <div className="toolbar-left-group">
            {PRESET_TOPICS.map((topic) => (
              <button key={topic} type="button" className={activeTopics.has(topic) ? 'topic-chip active' : 'topic-chip'} onClick={() => handleToggleTopic(topic)}>#{topic}</button>
            ))}
          </div>
          <div className="toolbar-right-group">
            <label className="toggle-pill"><input type="checkbox" checked={requirePoP} onChange={(e) => setRequirePoP(e.target.checked)} /><span>{t('discover.onlyPop')}</span></label>
            <label className="toggle-pill"><input type="checkbox" checked={onlyFollowing} onChange={(e) => setOnlyFollowing(e.target.checked)} /><span>{t('discover.onlyFollowing', { count: followingDots.length })}</span></label>
            <button type="button" className="utility-link" onClick={handleExportAgentFeed}>{t('discover.exportAgent')}</button>
          </div>
        </div>
      </form>

      <div className="feed-filter-tabs" role="tablist" aria-label={t('discover.filterAria')}>
        {(
          [
            ['all', t('filter.allSpaces')],
            ['post', t('filter.postIcon')],
            ['article', t('filter.articleIcon')],
            ['video', t('filter.videoIcon')],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" className={contentFilter === key ? 'filter-tab active' : 'filter-tab'} onClick={() => setContentFilter(key)}>
            {label}
          </button>
        ))}
      </div>

      {agentFeedJson && (
        <div className="backup-preview agent-feed-preview" style={{ marginTop: 0 }}>
          <div className="space-modal-header">
            <strong>{t('discover.agentFeedTitle')}</strong>
            <button type="button" className="btn-link" style={{ color: '#cbd5e1' }} onClick={() => setAgentFeedJson(null)}>
              {t('action.collapse')}
            </button>
          </div>
          <pre>{agentFeedJson}</pre>
        </div>
      )}

      {readError && <div className="alert-warn">{readError}</div>}

      {openedDoc && <DiscoverReaderModal doc={openedDoc} onClose={() => setOpenedDoc(null)} />}

      {loading && cards.length === 0 ? (
        <div className="empty-state">{t('discover.loading')}</div>
      ) : visibleCards.length === 0 ? (
        <div className="empty-state">{t('discover.empty')}</div>
      ) : (
        <>
          <div className="space-grid">
            {visibleCards.map((card) => {
              const isFollowed = followingDots.includes(card.manifest.dotName.toLowerCase());
              return (
                <article key={card.record.dotNode} className="space-card">
                  <div className="space-card-top">
                    <div className="author-lockup">
                      <div className="avatar-badge md" style={{ background: getAvatarGradient(card.manifest.dotName) }} aria-hidden="true">
                        {getMonogram(card.manifest.profile.displayName || card.manifest.dotName)}
                      </div>
                      <div className="author-lockup-text">
                        <div className="author-name-row">
                          <h3 className="clip-one-line">{card.manifest.profile.displayName}</h3>
                        </div>
                        <div className="author-handle-row">
                          <span className="dot-handle">{card.manifest.dotName}</span>
                          {card.record.popVerified && <span className="badge-verified">{t('discover.badgePop')}</span>}
                          {card.signatureValid && <span className="badge-verified">{t('discover.badgeSig')}</span>}
                        </div>
                      </div>
                    </div>
                    <div className="card-top-actions">
                      <span className="match-pill">{t('discover.matchScore', { score: card.matchScore })}</span>
                      <button type="button" className={isFollowed ? 'btn-ghost-xs active' : 'btn-ghost-xs'} onClick={() => void handleToggleFollow(card.manifest.dotName)}>
                        {isFollowed ? t('discover.followed') : t('discover.follow')}
                      </button>
                    </div>
                  </div>

                  <p className="space-bio">{card.manifest.profile.bio}</p>

                  {card.manifest.profile.readingNow && card.manifest.profile.readingNow.length > 0 && (
                    <div className="reading-inline">
                      <span>{t('discover.readingNow')}</span>
                      <strong>{card.manifest.profile.readingNow.slice(0, 2).join(' · ')}</strong>
                    </div>
                  )}

                  {card.manifest.profile.interests.length > 0 && (
                    <div className="tag-list">
                      {card.manifest.profile.interests.slice(0, 4).map((tag) => (
                        <span key={tag} className="tag-chip">#{tag}</span>
                      ))}
                    </div>
                  )}

                  {card.manifest.items.length > 0 && (
                    <ul className="card-items">
                      {(contentFilter === 'all' ? card.manifest.items : card.manifest.items.filter((i) => classifyContentCategory(i.type) === contentFilter))
                        .slice(0, 2)
                        .map((item) => (
                          <li key={item.id}>
                            <div className="card-item-info">
                              <span className="item-kind">
                                {item.visibility === 'circle' ? '🔒' : item.type === 'video' ? '🎬' : item.type === 'post' || item.type === 'media_post' ? '💬' : '📄'}
                              </span>
                              <span className="item-title-clip">{item.title}</span>
                            </div>
                            <button type="button" className="btn-link" onClick={() => void handleOpenContent(item)}>
                              {item.visibility === 'circle' ? t('action.decrypt') : item.type === 'video' ? t('action.play') : t('action.read')}
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}

                  <div className="card-footer">
                    <span className="muted-count">
                      {card.requiresOriginPermission ? `🔒 ${card.remoteOriginHost}` : t('discover.itemCount', { count: card.manifest.items.length })}
                    </span>
                    {card.requiresOriginPermission ? (
                      <button
                        type="button" className="btn-secondary-sm" data-testid="discover-authorize-origin-btn"
                        onClick={async () => {
                          setReadError(null);
                          const authRes = await controller.adapter.ensureRemoteOrigin?.(card.record.manifestUri);
                          if (authRes && !authRes.ok) { setReadError(formatError(authRes.error)); return; }
                          await runSearch();
                        }}
                      >
                        {t('discover.previewSpace')}
                      </button>
                    ) : (
                      <button type="button" className="btn-ghost-sm" onClick={() => setSelectedSpace(card)}>{t('discover.previewSpace')}</button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          {filteredCards.length > pageSize && (
            <div style={{ textAlign: 'center', marginTop: 8 }}>
              <button type="button" className="btn-secondary-sm" onClick={() => setPageSize((p) => p + 6)}>
                {t('discover.loadMore', { shown: visibleCards.length, total: filteredCards.length })}
              </button>
            </div>
          )}
        </>
      )}

      {selectedSpace && (
        <SpacePreviewModal
          controller={controller}
          card={selectedSpace}
          onOpenInApp={(dot) => { setSelectedSpace(null); onOpenSpaceInApp(dot); }}
          onClose={() => setSelectedSpace(null)}
        />
      )}
    </section>
  );
};
