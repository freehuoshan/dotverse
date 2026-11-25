import React, { useState } from 'react';
import {
  classifyContentCategory,
  type ContentFeedCategory,
  type ContentIndexEntryV1,
} from '@research/shared-types';
import { useI18n, type TranslateFn } from '../i18n/index.js';
import { formatStorageBadge } from './avatar-utils.js';

interface PublishedItemsCardProps {
  readonly items: readonly ContentIndexEntryV1[];
  readonly isBusy: boolean;
  readonly onPreviewItem?: (entry: ContentIndexEntryV1) => void;
  readonly onEditItem: (entry: ContentIndexEntryV1) => void;
  readonly onDeleteItem: (entry: ContentIndexEntryV1) => void;
}

type FeedFilter = 'all' | ContentFeedCategory;

function itemTypeLabel(item: ContentIndexEntryV1, t: TranslateFn): string {
  if (item.type === 'video') {
    return item.videoOrientation === 'portrait' ? t('itemType.videoPortrait') : t('itemType.videoLandscape');
  }
  if (item.type === 'post' || item.type === 'media_post') return t('itemType.post');
  if (item.type === 'book_list') return t('itemType.bookList');
  if (item.type === 'book_note') return t('itemType.bookNote');
  return t('itemType.article');
}

function visibilityLabel(vis: ContentIndexEntryV1['visibility'], t: TranslateFn): string {
  if (vis === 'circle') return t('visibility.circle');
  if (vis === 'private') return t('visibility.private');
  return t('visibility.public');
}

export const PublishedItemsCard: React.FC<PublishedItemsCardProps> = ({
  items,
  isBusy,
  onPreviewItem,
  onEditItem,
  onDeleteItem,
}) => {
  const { t } = useI18n();
  const [filter, setFilter] = useState<FeedFilter>('all');

  if (items.length === 0) {
    return (
      <div className="empty-state editorial-empty">
        <p style={{ margin: '0 0 6px', fontWeight: 600, color: 'var(--ink)' }}>{t('published.emptyTitle')}</p>
        <p className="muted-text">{t('published.emptyDesc')}</p>
      </div>
    );
  }

  const counts = {
    all: items.length,
    post: items.filter((i) => classifyContentCategory(i.type) === 'post').length,
    article: items.filter((i) => classifyContentCategory(i.type) === 'article').length,
    video: items.filter((i) => classifyContentCategory(i.type) === 'video').length,
  };
  const filtered = filter === 'all'
    ? items
    : items.filter((i) => classifyContentCategory(i.type) === filter);

  return (
    <div className="clean-card published-stream-card">
      <div className="stream-head">
        <div className="feed-filter-tabs" role="tablist" aria-label={t('published.filterAria')}>
          {(
            [
              ['all', t('filter.all', { count: counts.all })],
              ['post', t('filter.postCount', { count: counts.post })],
              ['article', t('filter.articleCount', { count: counts.article })],
              ['video', t('filter.videoCount', { count: counts.video })],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={filter === key ? 'filter-tab active' : 'filter-tab'}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="muted-count">{t('published.uriHint')}</span>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state" style={{ padding: '32px 16px' }}>{t('published.emptyCategory')}</div>
      ) : (
        <ul className="simple-item-list">
          {filtered.map((item) => (
            <li key={item.id} className="published-row">
              <div className="published-row-main">
                <div className="published-row-top">
                  <strong className="published-title">{item.title}</strong>
                  <div className="published-row-actions">
                    {onPreviewItem && (
                      <button
                        type="button"
                        className="btn-ghost-xs"
                        disabled={isBusy}
                        onClick={() => onPreviewItem(item)}
                      >
                        {item.type === 'video' ? t('action.play') : t('action.view')}
                      </button>
                    )}
                    {item.type === 'article' && (
                      <button
                        type="button"
                        className="btn-ghost-xs"
                        disabled={isBusy}
                        onClick={() => onEditItem(item)}
                      >
                        {t('action.edit')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-ghost-xs danger"
                      disabled={isBusy}
                      onClick={() => onDeleteItem(item)}
                    >
                      {t('action.delete')}
                    </button>
                  </div>
                </div>

                {item.summary && item.summary !== item.title && (
                  <p className="published-summary">{item.summary}</p>
                )}

                {item.mediaPreviewUri && (
                  <img
                    src={item.mediaPreviewUri}
                    alt={item.title}
                    className={item.videoOrientation === 'portrait' ? 'feed-thumb portrait' : 'feed-thumb'}
                    loading="lazy"
                  />
                )}

                <div className="published-meta-strip">
                  <span className="meta-pill">{itemTypeLabel(item, t)}</span>
                  <span className="rail-sep" aria-hidden="true">·</span>
                  <span className="meta-pill">{visibilityLabel(item.visibility, t)}</span>
                  <span className="rail-sep" aria-hidden="true">·</span>
                  <details className="uri-disclosure">
                    <summary className="uri-summary-pill">
                      <span>🔗 {formatStorageBadge(item.contentUri, t)}</span>
                    </summary>
                    <div className="item-uri-line">
                      <code>{item.contentUri}</code>
                    </div>
                  </details>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
