import React, { useState } from 'react';
import type {
  AttachmentRefV1,
  ContentVisibility,
  SpaceManifestV1,
  UserByosStorageSettingsV1,
} from '@research/shared-types';
import type { SocialHubController } from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';

interface ShortPostFormProps {
  readonly controller: SocialHubController;
  readonly byosSettings: UserByosStorageSettingsV1 | null;
  readonly visibility: ContentVisibility;
  readonly selectedCircleId: string;
  readonly onSpaceUpdated: (manifest: SpaceManifestV1) => void;
  readonly onStatus: (msg: string | null, err?: string | null) => void;
}

export const ShortPostForm: React.FC<ShortPostFormProps> = ({
  controller,
  byosSettings,
  visibility,
  selectedCircleId,
  onSpaceUpdated,
  onStatus,
}) => {
  const { t, formatError, formatProgress } = useI18n();
  const [body, setBody] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [mediaItems, setMediaItems] = useState<readonly AttachmentRefV1[]>([]);
  const [isBusy, setIsBusy] = useState(false);

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsBusy(true);
    onStatus(t('post.uploadingFiles', { count: files.length }), null);
    try {
      const uploaded: AttachmentRefV1[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        if (!f) continue;
        if (byosSettings?.driverType === 'gdrive' && f.size > 15 * 1024 * 1024) {
          onStatus(null, t('post.gdriveTooLarge', { name: f.name }));
          return;
        }
        const bytes = new Uint8Array(await f.arrayBuffer());
        const res = await controller.uploadMediaAttachment(
          f.name,
          f.type || 'application/octet-stream',
          bytes,
          (_pct, label) => onStatus(formatProgress(label), null)
        );
        if (!res.ok) {
          onStatus(null, formatError(res.error));
          return;
        }
        uploaded.push(res.value);
      }
      setMediaItems((prev) => [...prev, ...uploaded]);
      onStatus(t('post.uploadedFiles', { count: uploaded.length }), null);
    } catch (cause) {
      onStatus(null, cause instanceof Error ? cause.message : String(cause));
    } finally {
      e.target.value = '';
      setIsBusy(false);
    }
  };

  const handleRemoveMedia = (idx: number) => {
    setMediaItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() && mediaItems.length === 0) {
      onStatus(null, t('post.emptyGuard'));
      return;
    }
    setIsBusy(true);
    onStatus(t('post.saving'), null);
    try {
      const tags = tagsInput
        .split(/[,，]/)
        .map((s) => s.trim().replace(/^#/, ''))
        .filter(Boolean);
      const res = await controller.publishShortPostAndBroadcast({
        bodyMarkdown: body.trim(),
        mediaItems,
        tags,
        visibility,
        circleId: selectedCircleId,
      });
      if (!res.ok) {
        onStatus(null, t('post.errPublish', { code: res.error.code, message: formatError(res.error) }));
        return;
      }
      onSpaceUpdated(res.value.manifest);
      setBody('');
      setTagsInput('');
      setMediaItems([]);
      onStatus(t('post.saved', { uri: res.value.contentUri }), null);
    } catch (cause) {
      onStatus(null, cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsBusy(false);
    }
  };

  const isByos = byosSettings?.mode === 'byos';

  return (
    <form onSubmit={(e) => void handlePublish(e)} className="atelier-form short-post-form">
      <textarea
        aria-label={t('post.bodyAria')}
        className="atelier-textarea short-post-textarea"
        rows={6}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={t('post.bodyPlaceholder')}
      />

      {mediaItems.length > 0 && (
        <div className="composer-media-strip">
          {mediaItems.map((m, idx) => (
            <div key={`${m.uri}_${idx}`} className="composer-media-thumb">
              {m.mimeType.startsWith('image/') ? (
                <img src={m.uri} alt={m.name} />
              ) : (
                <div className="composer-video-chip">🎬 {m.name}</div>
              )}
              <button
                type="button"
                className="thumb-remove-btn"
                aria-label={t('post.removeAria', { name: m.name })}
                onClick={() => handleRemoveMedia(idx)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="atelier-meta-row">
        <label className="utility-chip" style={{ cursor: 'pointer' }}>
          {t('post.addMediaBtn')}
          <input
            type="file"
            aria-label={t('post.addMediaAria')}
            accept="image/*,video/*"
            multiple
            style={{ display: 'none' }}
            disabled={isBusy}
            onChange={(e) => void handleUploadFiles(e)}
          />
        </label>
        <input
          className="atelier-meta-input short"
          aria-label={t('post.tagsAria')}
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder={t('post.tagsPlaceholder')}
        />
      </div>

      <div className="atelier-footer">
        <span className="muted-text">
          <span className={isByos ? 'status-dot ok' : 'status-dot muted'} style={{ marginRight: 7 }} />
          {isByos
            ? t('studio.statusByos', { driver: byosSettings.driverType.toUpperCase() })
            : t('post.trialHint')}
        </span>
        <button type="submit" className="btn-primary" disabled={isBusy}>
          {isBusy ? t('post.publishing') : t('post.publishBtn')}
        </button>
      </div>
    </form>
  );
};
