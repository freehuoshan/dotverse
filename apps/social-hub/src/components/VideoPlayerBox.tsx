import React, { useEffect, useState } from 'react';
import type { VideoOrientation } from '@research/shared-types';
import { useI18n, type TranslateFn } from '../i18n/index.js';

export interface ParsedVideoSource {
  readonly kind: 'html5' | 'youtube' | 'bilibili' | 'gdrive';
  readonly playUrl: string;
  readonly autoPosterUrl?: string;
  readonly suggestedOrientation?: VideoOrientation;
  readonly providerLabel: string;
}

/** Only allow safe https:// URLs in video/poster/link attributes — blocks javascript:/data: XSS (EC-13). */
export function sanitizeSafeHttpsUrl(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function parseVideoSource(rawUri: string, t?: TranslateFn): ParsedVideoSource {
  const uri = sanitizeSafeHttpsUrl(rawUri);

  const ytShorts = /youtube\.com\/shorts\/([a-zA-Z0-9_-]{6,})/.exec(uri);
  if (ytShorts?.[1]) {
    return {
      kind: 'youtube',
      playUrl: `https://www.youtube-nocookie.com/embed/${ytShorts[1]}?rel=0`,
      suggestedOrientation: 'portrait',
      providerLabel: 'YouTube Shorts',
    };
  }

  const ytWatch = /(?:youtube\.com\/watch\?[^#]*v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{6,})/.exec(uri);
  if (ytWatch?.[1]) {
    return {
      kind: 'youtube',
      playUrl: `https://www.youtube-nocookie.com/embed/${ytWatch[1]}?rel=0`,
      suggestedOrientation: 'landscape',
      providerLabel: 'YouTube',
    };
  }

  const biliBv = /bilibili\.com\/video\/(BV[a-zA-Z0-9]+)/i.exec(uri);
  if (biliBv?.[1]) {
    return {
      kind: 'bilibili',
      playUrl: `https://player.bilibili.com/player.html?bvid=${biliBv[1]}&high_quality=1&autoplay=0`,
      suggestedOrientation: 'landscape',
      providerLabel: 'Bilibili',
    };
  }

  const gdrivePath = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{8,})/.exec(uri);
  const gdriveScript = /script\.google\.com\/macros\/s\/[^?]+\?id=([a-zA-Z0-9_-]{8,})/.exec(uri);
  const gdriveId = gdrivePath?.[1] ?? gdriveScript?.[1];
  if (gdriveId) {
    return {
      kind: 'gdrive',
      playUrl: `https://drive.google.com/file/d/${gdriveId}/preview`,
      autoPosterUrl: `https://lh3.googleusercontent.com/d/${gdriveId}=w1280`,
      providerLabel: t ? t('player.gdriveProvider') : 'Google Drive 视频',
    };
  }

  return {
    kind: 'html5',
    playUrl: uri,
    providerLabel: uri.includes('.r2.dev')
      ? 'Cloudflare R2'
      : uri.includes('pinata') || uri.includes('/ipfs/')
        ? 'IPFS'
        : t
          ? t('player.directProvider')
          : '直链视频',
  };
}

interface VideoPlayerBoxProps {
  readonly videoUri: string;
  readonly orientation: VideoOrientation;
  readonly posterUri?: string;
  readonly title?: string;
}

export const VideoPlayerBox: React.FC<VideoPlayerBoxProps> = ({
  videoUri,
  orientation,
  posterUri,
  title,
}) => {
  const { t } = useI18n();
  const safeVideoUri = sanitizeSafeHttpsUrl(videoUri);
  const parsed = parseVideoSource(safeVideoUri, t);
  const effectivePoster = sanitizeSafeHttpsUrl(posterUri ?? '') || parsed.autoPosterUrl || '';
  const [embedActive, setEmbedActive] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const isPolkadotDesktopSandbox =
    typeof globalThis.location !== 'undefined' && globalThis.location.protocol === 'polkadot:';

  useEffect(() => {
    setEmbedActive(false);
    setCopied(false);
  }, [videoUri]);

  useEffect(() => {
    setPosterFailed(false);
  }, [effectivePoster]);

  const stageClass = orientation === 'portrait' ? 'video-stage portrait' : 'video-stage landscape';

  return (
    <div className="video-player-wrap">
      <div className={stageClass} data-orientation={orientation}>
        {parsed.kind === 'html5' && parsed.playUrl ? (
          <video
            className="video-element"
            src={parsed.playUrl}
            poster={effectivePoster || undefined}
            controls
            playsInline
            preload="metadata"
          />
        ) : !parsed.playUrl ? (
          <div className="video-poster-facade" data-testid="video-invalid-url-placeholder">
            <div className="video-poster-placeholder">
              <span className="video-placeholder-icon" aria-hidden="true">🎬</span>
              <strong className="video-placeholder-title">{title || parsed.providerLabel}</strong>
            </div>
          </div>
        ) : embedActive && !isPolkadotDesktopSandbox ? (
          <iframe
            className="video-iframe"
            src={parsed.playUrl}
            title={title ?? t('player.iframeTitle')}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          />
        ) : (
          <div className="video-poster-facade" data-testid="video-poster-facade">
            {effectivePoster && !posterFailed ? (
              <img
                src={effectivePoster}
                alt={title ?? t('player.iframeTitle')}
                className="video-poster-img"
                onError={() => setPosterFailed(true)}
              />
            ) : (
              <div className="video-poster-placeholder">
                <span className="video-placeholder-icon" aria-hidden="true">🎬</span>
                <strong className="video-placeholder-title">{title || parsed.providerLabel}</strong>
              </div>
            )}
            <div className="video-poster-scrim">
              {embedActive && isPolkadotDesktopSandbox ? (
                <div className="video-sandbox-overlay" data-testid="desktop-sandbox-video-notice">
                  <p>{t('player.desktopSandboxBlocked')}</p>
                  <div className="video-sandbox-actions">
                    {safeVideoUri && (
                      <a href={safeVideoUri} target="_blank" rel="noreferrer" className="btn-primary-sm">
                        {t('player.openOriginal')}
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(safeVideoUri || videoUri).catch(() => null);
                        setCopied(true);
                      }}
                    >
                      {copied ? t('player.copiedLink') : t('player.copyLink')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="video-play-overlay-btn"
                  aria-label={t('player.playOverlay')}
                  onClick={() => setEmbedActive(true)}
                >
                  <span className="video-play-triangle" aria-hidden="true">▶</span>
                  <span>{t('player.playOverlay')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="video-source-caption">
        <span>{orientation === 'portrait' ? t('player.portraitBadge') : t('player.landscapeBadge')}</span>
        <span>·</span>
        <span>{parsed.providerLabel}</span>
        {parsed.kind !== 'html5' && embedActive && (
          <>
            <span>·</span>
            <button type="button" className="btn-link" onClick={() => setEmbedActive(false)}>
              {t('player.backToCover')}
            </button>
          </>
        )}
        {safeVideoUri && (
          <>
            <span>·</span>
            <a href={safeVideoUri} target="_blank" rel="noreferrer" className="md-link">
              {t('player.openOriginal')}
            </a>
          </>
        )}
      </div>

      {parsed.kind !== 'html5' && embedActive && (
        <p className="muted-text video-embed-hint">{t('player.sandboxHint')}</p>
      )}
    </div>
  );
};
