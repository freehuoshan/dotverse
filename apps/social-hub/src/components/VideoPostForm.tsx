import React, { useRef, useState } from 'react';
import type {
  ContentVisibility,
  SpaceManifestV1,
  UserByosStorageSettingsV1,
  VideoOrientation,
} from '@research/shared-types';
import type { SocialHubController } from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import { VideoPlayerBox, parseVideoSource, sanitizeSafeHttpsUrl } from './VideoPlayerBox.js';

const GDRIVE_SAFE_VIDEO_BYTES = 15 * 1024 * 1024;

interface VideoPostFormProps {
  readonly controller: SocialHubController;
  readonly byosSettings: UserByosStorageSettingsV1 | null;
  readonly visibility: ContentVisibility;
  readonly selectedCircleId: string;
  readonly onSpaceUpdated: (manifest: SpaceManifestV1) => void;
  readonly onGoToSpace: () => void;
  readonly onStatus: (msg: string | null, err?: string | null) => void;
}

async function probeLocalVideoMetadata(
  file: File
): Promise<{ orientation: VideoOrientation; durationSeconds?: number }> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { orientation: 'landscape' };
  }
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    const done = (orientation: VideoOrientation, durationSeconds?: number) => {
      URL.revokeObjectURL(objUrl);
      resolve({ orientation, ...(durationSeconds ? { durationSeconds } : {}) });
    };
    const timer = setTimeout(() => done('landscape'), 2000);
    v.onloadedmetadata = () => {
      clearTimeout(timer);
      const orient: VideoOrientation = v.videoHeight > v.videoWidth ? 'portrait' : 'landscape';
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : undefined;
      done(orient, dur);
    };
    v.onerror = () => { clearTimeout(timer); done('landscape'); };
    v.src = objUrl;
  });
}

export const VideoPostForm: React.FC<VideoPostFormProps> = ({
  controller, byosSettings, visibility, selectedCircleId, onSpaceUpdated, onGoToSpace, onStatus,
}) => {
  const { t, formatError, formatProgress } = useI18n();
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [videoUri, setVideoUri] = useState('');
  const [videoMimeType, setVideoMimeType] = useState<string | undefined>(undefined);
  const [posterUri, setPosterUri] = useState('');
  const [orientation, setOrientation] = useState<VideoOrientation>('landscape');
  const [durationSeconds, setDurationSeconds] = useState<number | undefined>(undefined);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [gdriveTooLargeMb, setGdriveTooLargeMb] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const handleVideoUrlChange = (nextUrl: string) => {
    setVideoUri(nextUrl);
    if (nextUrl.trim()) {
      setGdriveTooLargeMb(null);
      const parsed = parseVideoSource(nextUrl, t);
      if (parsed.suggestedOrientation) setOrientation(parsed.suggestedOrientation);
    }
  };

  const handleUploadVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGdriveTooLargeMb(null);

    if (byosSettings?.driverType === 'gdrive' && file.size > GDRIVE_SAFE_VIDEO_BYTES) {
      e.target.value = '';
      setGdriveTooLargeMb((file.size / (1024 * 1024)).toFixed(1));
      onStatus(null, null);
      return;
    }

    const abortCtrl = new AbortController();
    uploadAbortRef.current = abortCtrl;
    setIsBusy(true); setUploadPct(2);
    onStatus(t('video.probing', { name: file.name }), null);
    try {
      const meta = await probeLocalVideoMetadata(file);
      setOrientation(meta.orientation); setDurationSeconds(meta.durationSeconds);
      // V2.0 (ADR-007 / VF-10): Pass File (Blob) directly for 1 MiB streaming SHA-256 + resumable slicing (zero OOM)
      const res = await controller.uploadMediaAttachment(
        file.name, file.type || 'video/mp4', file,
        (pct, label) => { setUploadPct(pct); onStatus(formatProgress(label), null); },
        abortCtrl.signal
      );
      if (!res.ok) { onStatus(null, formatError(res.error)); return; }
      setVideoUri(res.value.uri); setVideoMimeType(res.value.mimeType);
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
      const orient = meta.orientation === 'portrait' ? t('video.orientPortraitShort') : t('video.orientLandscapeShort');
      onStatus(t('video.uploaded', { orient, uri: res.value.uri }), null);
    } catch (cause) {
      onStatus(null, cause instanceof Error ? cause.message : String(cause));
    } finally {
      uploadAbortRef.current = null; setIsBusy(false); setUploadPct(null); e.target.value = '';
    }
  };

  const handleUploadPoster = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsBusy(true);
    onStatus(t('video.uploadingPoster', { name: file.name }), null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await controller.uploadMediaAttachment(file.name, file.type || 'image/jpeg', bytes);
      if (!res.ok) { onStatus(null, formatError(res.error)); return; }
      setPosterUri(res.value.uri);
      onStatus(t('video.uploadedPoster', { uri: res.value.uri }), null);
    } catch (cause) {
      onStatus(null, cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsBusy(false);
      e.target.value = '';
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeVideo = sanitizeSafeHttpsUrl(videoUri);
    if (!safeVideo) { onStatus(null, t('video.emptyUrlGuard')); return; }
    const safePoster = posterUri.trim() ? sanitizeSafeHttpsUrl(posterUri) : '';
    setIsBusy(true);
    setUploadPct(35);
    onStatus(t('video.saving'), null);
    try {
      const tags = tagsInput.split(/[,，]/).map((s) => s.trim().replace(/^#/, '')).filter(Boolean);
      const res = await controller.publishVideoPostAndBroadcast({
        title: title.trim() || t('video.untitled'),
        descriptionMarkdown: desc.trim(),
        videoUri: safeVideo,
        ...(videoMimeType ? { videoMimeType } : {}),
        ...(safePoster ? { posterUri: safePoster } : {}),
        orientation,
        ...(durationSeconds ? { durationSeconds } : {}),
        tags, visibility, circleId: selectedCircleId,
      });
      if (!res.ok) {
        onStatus(null, t('video.errPublish', { code: res.error.code, message: formatError(res.error) }));
        return;
      }
      setUploadPct(100);
      onSpaceUpdated(res.value.manifest);
      setTitle(''); setDesc(''); setTagsInput(''); setVideoUri(''); setPosterUri(''); setDurationSeconds(undefined);
      onStatus(t('video.saved', { uri: res.value.contentUri }), null);
    } catch (cause) {
      onStatus(null, cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsBusy(false);
      setUploadPct(null);
    }
  };

  const isByos = byosSettings?.mode === 'byos';
  const isR2 = isByos && byosSettings.driverType === 'r2';

  return (
    <form onSubmit={(e) => void handlePublish(e)} className="atelier-form">
      <input
        className="title-input atelier-title"
        aria-label={t('video.titleAria')}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t('video.titlePlaceholder')}
        required
      />

      <div className="video-upload-panel">
        <div className="video-source-row">
          <label className="btn-secondary-sm" style={{ cursor: 'pointer' }}>
            {t('video.uploadBtn')}
            <input
              type="file"
              aria-label={t('video.uploadAria')}
              accept="video/mp4,video/webm,video/quicktime,video/*"
              style={{ display: 'none' }}
              disabled={isBusy}
              onChange={(e) => void handleUploadVideoFile(e)}
            />
          </label>
          <span className="muted-count">{t('video.orPaste')}</span>
        </div>

        <input
          aria-label={t('video.urlAria')}
          value={videoUri}
          onChange={(e) => handleVideoUrlChange(e.target.value)}
          placeholder={t('video.urlPlaceholder')}
          required
        />

        {uploadPct !== null && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="upload-progress-bar" style={{ flex: 1 }} role="progressbar" aria-valuenow={uploadPct} aria-valuemin={0} aria-valuemax={100}>
              <div className="upload-progress-fill" style={{ width: `${uploadPct}%` }} />
            </div>
            {uploadAbortRef.current && (
              <>
                <button type="button" className="btn-ghost-xs" data-testid="video-upload-pause-btn" onClick={() => uploadAbortRef.current?.abort('pause')}>⏸</button>
                <button type="button" className="btn-ghost-xs" data-testid="video-upload-cancel-btn" onClick={() => uploadAbortRef.current?.abort('cancel')}>✕</button>
              </>
            )}
          </div>
        )}

        {gdriveTooLargeMb && (
          <div className="large-video-guide" data-testid="gdrive-large-video-guide">
            <strong>{t('video.gdriveTitle', { mb: gdriveTooLargeMb })}</strong>
            <p className="muted-text" style={{ margin: '4px 0 8px' }}>{t('video.gdriveDesc')}</p>
            <div className="guide-options">
              <span>
                <strong>{t('video.gdriveOpt1Title')}</strong>
                {t('video.gdriveOpt1BodyBefore')}
                <a href="https://drive.google.com" target="_blank" rel="noreferrer" className="md-link">{t('video.gdriveOpt1Link')}</a>
                {t('video.gdriveOpt1BodyAfter')}
              </span>
              <span>
                <strong>{t('video.gdriveOpt2Title')}</strong>
                {t('video.gdriveOpt2Body')}
              </span>
            </div>
            <div style={{ marginTop: 10 }}>
              <button type="button" className="btn-primary-sm" onClick={onGoToSpace}>
                {t('video.gdriveMigrateBtn')}
              </button>
            </div>
          </div>
        )}

        <div className="video-options-row">
          <div className="segmented">
            <button type="button" className={orientation === 'landscape' ? 'seg-btn active' : 'seg-btn'} onClick={() => setOrientation('landscape')}>
              {t('video.orientLandscape')}
            </button>
            <button type="button" className={orientation === 'portrait' ? 'seg-btn active' : 'seg-btn'} onClick={() => setOrientation('portrait')}>
              {t('video.orientPortrait')}
            </button>
          </div>

          <label className="utility-chip" style={{ cursor: 'pointer' }}>
            {t('video.uploadPosterBtn')}
            <input type="file" aria-label={t('video.uploadPosterAria')} accept="image/*" style={{ display: 'none' }} disabled={isBusy} onChange={(e) => void handleUploadPoster(e)} />
          </label>
        </div>

        <p className="muted-text" style={{ fontSize: 12 }}>
          {isR2 ? t('video.r2Hint') : t('video.otherHint')}
        </p>
      </div>

      {videoUri.trim() && (
        <VideoPlayerBox
          videoUri={videoUri}
          orientation={orientation}
          {...(posterUri.trim() ? { posterUri: posterUri.trim() } : {})}
          title={title || t('video.previewTitle')}
        />
      )}

      <div className="atelier-meta-row">
        <input className="atelier-meta-input" aria-label={t('video.posterAria')} value={posterUri} onChange={(e) => setPosterUri(e.target.value)} placeholder={t('video.posterPlaceholder')} />
        <input className="atelier-meta-input short" aria-label={t('video.tagsAria')} value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder={t('studio.tagsPlaceholder')} />
      </div>

      <textarea
        aria-label={t('video.descAria')}
        className="atelier-textarea short-post-textarea"
        rows={4}
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder={t('video.descPlaceholder')}
      />

      <div className="atelier-footer">
        <span className="muted-text">
          <span className={isByos ? 'status-dot ok' : 'status-dot muted'} style={{ marginRight: 7 }} />
          {isByos ? t('studio.statusByos', { driver: byosSettings.driverType.toUpperCase() }) : t('video.trialHint')}
        </span>
        <button type="submit" className="btn-primary" disabled={isBusy}>
          {isBusy ? t('video.publishing') : t('video.publishBtn')}
        </button>
      </div>
    </form>
  );
};
