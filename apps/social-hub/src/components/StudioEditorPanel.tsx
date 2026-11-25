import React, { useEffect, useRef, useState } from 'react';
import type {
  AttachmentRefV1, CircleRecordV1, ContentIndexEntryV1,
  ContentVisibility, SpaceManifestV1, UserByosStorageSettingsV1,
} from '@research/shared-types';
import type { MarkdownNoteImportInput, SocialHubController } from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import { MarkdownRenderer } from './MarkdownRenderer.js';
import { ShortPostForm } from './ShortPostForm.js';
import { VideoPostForm } from './VideoPostForm.js';

interface StudioEditorPanelProps {
  readonly controller: SocialHubController;
  readonly activeManifest: SpaceManifestV1 | null;
  readonly byosSettings: UserByosStorageSettingsV1 | null;
  readonly editingEntry: ContentIndexEntryV1 | null;
  readonly onSelectEditing?: (entry: ContentIndexEntryV1) => void;
  readonly onClearEditing: () => void;
  readonly onSpaceUpdated: (manifest: SpaceManifestV1) => void;
  readonly onGoToSpace: () => void;
}

type StudioMode = 'article' | 'post' | 'video';

export const StudioEditorPanel: React.FC<StudioEditorPanelProps> = ({
  controller, activeManifest, byosSettings, editingEntry,
  onSelectEditing, onClearEditing, onSpaceUpdated, onGoToSpace,
}) => {
  const { t, formatError } = useI18n();
  const skipNextEditFetchRef = useRef<string | null>(null);
  const dirtyDraftRef = useRef(false);
  const [mode, setMode] = useState<StudioMode>('article');
  const [previewMode, setPreviewMode] = useState(false);
  const [visibility, setVisibility] = useState<ContentVisibility>('public');
  const [circles, setCircles] = useState<readonly CircleRecordV1[]>([]);
  const [selectedCircleId, setSelectedCircleId] = useState('0xcircle_readers01');
  const [circleKeyCount, setCircleKeyCount] = useState(3);
  const [isBusy, setIsBusy] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);

  const [artTitle, setArtTitle] = useState('');
  const [artSummary, setArtSummary] = useState('');
  const [artTags, setArtTags] = useState('');
  const [artBody, setArtBody] = useState('');
  const [attachments, setAttachments] = useState<readonly AttachmentRefV1[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [backupJson, setBackupJson] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (editingEntry) {
      dirtyDraftRef.current = false;
      if (skipNextEditFetchRef.current === editingEntry.id) { skipNextEditFetchRef.current = null; return () => { active = false; }; }
      setMode('article'); setArtTitle(editingEntry.title); setArtSummary(editingEntry.summary);
      setArtTags(editingEntry.tags.join(', ')); setVisibility(editingEntry.visibility);
      void controller.openContentItem(editingEntry).then((res) => {
        if (!active || !res.ok || !('markdownBody' in res.value)) return;
        setArtBody(res.value.markdownBody); setAttachments(res.value.attachments ?? []);
      });
      return () => { active = false; };
    }
    dirtyDraftRef.current = false;
    void controller.syncEngine.loadEditorDraft('article').then((draftRes) => {
      if (!active) return;
      const d = draftRes.ok ? draftRes.value : null;
      const isLegacyOrPublished = Boolean(
        d && (d.title === '为什么 AI 时代的真实社交会退回真人验证的小圈子' || activeManifest?.items.some((item) => item.title === d.title))
      );
      if (!d || isLegacyOrPublished || (!d.title?.trim() && !d.body?.trim())) {
        if (d) void controller.syncEngine.clearEditorDraft('article');
        setArtTitle(''); setArtSummary(''); setArtTags(''); setArtBody(''); setAttachments([]); setDraftSavedAt(null);
        return;
      }
      setArtTitle(d.title ?? ''); setArtSummary(d.summary ?? ''); setArtTags(d.tags ?? ''); setArtBody(d.body ?? ''); setDraftSavedAt(d.updatedAt);
    });
    return () => { active = false; };
  }, [controller, editingEntry, activeManifest?.ownerAddress]);

  useEffect(() => {
    void controller.adapter.chain.listCircles().then((cRes) => {
      if (cRes.ok && cRes.value.length > 0) {
        setCircles(cRes.value);
        if (!cRes.value.some((c) => c.circleId === selectedCircleId)) setSelectedCircleId(cRes.value[0]!.circleId);
      }
    });
  }, [controller]);

  useEffect(() => {
    if (visibility !== 'circle') return;
    void controller.adapter.chain.getCircleMembers(selectedCircleId).then((mRes) => { if (mRes.ok) setCircleKeyCount(mRes.value.length); });
  }, [controller, visibility, selectedCircleId]);

  useEffect(() => {
    if (editingEntry || !dirtyDraftRef.current || (!artTitle.trim() && !artBody.trim())) return undefined;
    const timer = setTimeout(() => {
      const now = Date.now();
      void controller.syncEngine.saveEditorDraft('article', { title: artTitle, summary: artSummary, tags: artTags, body: artBody, updatedAt: now });
      setDraftSavedAt(now);
    }, 600);
    return () => clearTimeout(timer);
  }, [controller, editingEntry, artTitle, artSummary, artTags, artBody]);

  const handleUploadMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsBusy(true); setErrorMsg(null); setStatusMsg(t('studio.uploadingMedia', { name: file.name }));
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await controller.uploadMediaAttachment(file.name, file.type || 'application/octet-stream', bytes);
      if (!res.ok) { setStatusMsg(null); setErrorMsg(formatError(res.error)); return; }
      if (!editingEntry) dirtyDraftRef.current = true;
      setAttachments((prev) => [...prev, res.value]);
      const snippet = res.value.mimeType.startsWith('image/') ? `\n\n![${res.value.name}](${res.value.uri})\n` : `\n\n[📎 ${res.value.name}](${res.value.uri})\n`;
      setArtBody((prev) => `${prev}${snippet}`);
      setStatusMsg(t('studio.uploadedMedia', { uri: res.value.uri }));
    } catch (cause) { setStatusMsg(null); setErrorMsg(cause instanceof Error ? cause.message : String(cause)); } finally { e.target.value = ''; setIsBusy(false); }
  };

  const handleBatchMarkdownFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsBusy(true); setErrorMsg(null); setStatusMsg(t('studio.importingMd', { count: files.length }));
    try {
      const notes: MarkdownNoteImportInput[] = [];
      for (let i = 0; i < files.length; i += 1) { if (files[i]) notes.push({ fileName: files[i]!.name, rawMarkdown: await files[i]!.text() }); }
      const res = await controller.batchImportMarkdownNotes(notes, visibility, selectedCircleId);
      if (!res.ok) { setStatusMsg(null); setErrorMsg(t('studio.errImportMd', { code: res.error.code, message: formatError(res.error) })); return; }
      onSpaceUpdated(res.value.snapshot.manifest);
      setStatusMsg(t('studio.importedMd', { count: res.value.importedCount, uri: res.value.snapshot.manifestUri }));
    } catch (cause) { setStatusMsg(null); setErrorMsg(cause instanceof Error ? cause.message : String(cause)); } finally { e.target.value = ''; setIsBusy(false); }
  };

  const handleStartNewArticle = async () => {
    dirtyDraftRef.current = false; skipNextEditFetchRef.current = null;
    await controller.syncEngine.clearEditorDraft('article');
    onClearEditing();
    setArtTitle(''); setArtSummary(''); setArtTags(''); setArtBody(''); setAttachments([]); setDraftSavedAt(null); setErrorMsg(null); setStatusMsg(t('studio.switchedBlank'));
  };

  const handleInsertTemplate = (snippet: string) => {
    if (!editingEntry) dirtyDraftRef.current = true;
    setArtBody((prev) => (prev.trim() ? `${prev}\n\n${snippet}` : snippet));
  };

  const handlePublishArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsBusy(true); setErrorMsg(null);
    setStatusMsg(editingEntry ? t('studio.updatingArticle') : t('studio.savingArticle'));
    try {
      const tags = artTags.split(/[,，]/).map((s) => s.trim().replace(/^#/, '')).filter(Boolean);
      const cleanExcerpt = artBody.replace(/!\[([^\]]*)\]\([^)]+\)/g, '[$1]').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^\s*[-*+]\s+/gm, '').replace(/[#*`>]/g, '').trim();
      const summary = artSummary.trim() || cleanExcerpt.slice(0, 120) || artTitle.trim();
      const res = await controller.publishArticleAndBroadcast({
        ...(editingEntry ? { existingId: editingEntry.id } : {}),
        title: artTitle, summary, tags, markdownBody: artBody,
        attachments, visibility, circleId: selectedCircleId,
      });
      if (!res.ok) { setStatusMsg(null); setErrorMsg(t('studio.errSaveArticle', { code: res.error.code, message: formatError(res.error) })); return; }
      dirtyDraftRef.current = false;
      await controller.syncEngine.clearEditorDraft('article');
      setDraftSavedAt(null); onSpaceUpdated(res.value.manifest);
      const saved = editingEntry ? res.value.manifest.items.find((i) => i.id === editingEntry.id) : res.value.manifest.items[0];
      if (saved && onSelectEditing) { skipNextEditFetchRef.current = saved.id; onSelectEditing(saved); }
      const vis = visibility === 'circle' ? t('visibility.labelCircle') : visibility === 'private' ? t('visibility.labelPrivate') : t('visibility.labelPublic');
      setStatusMsg(t(editingEntry ? 'studio.articleUpdated' : 'studio.articleSaved', { vis, uri: res.value.contentUri }));
    } catch (cause) {
      setStatusMsg(null); setErrorMsg(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportBackup = async () => {
    const res = await controller.syncEngine.exportLocalBackup();
    if (res.ok) setBackupJson(JSON.stringify(res.value, null, 2));
  };

  const isByos = byosSettings?.mode === 'byos';

  return (
    <section className="view-section studio-atelier-wrap">
      {!activeManifest && (
        <div className="alert-subtle">
          <span>{t('studio.noSpaceNotice')}</span>
          <button type="button" className="btn-link" onClick={onGoToSpace}>{t('studio.goActivate')}</button>
        </div>
      )}

      {editingEntry && (
        <div className="alert-subtle">
          <span>{t('studio.editingNotice')}<strong>{editingEntry.title}</strong>{t('studio.editingHint')}</span>
          <button type="button" className="btn-link" data-testid="new-blank-article-btn" onClick={() => void handleStartNewArticle()}>
            {t('studio.newBlankArticle')}
          </button>
        </div>
      )}

      <div className="clean-card studio-atelier-card">
        <div className="atelier-top-bar">
          <div className="segmented">
            <button type="button" className={mode === 'article' ? 'seg-btn active' : 'seg-btn'} onClick={() => setMode('article')}>{t('studio.tabArticle')}</button>
            <button type="button" className={mode === 'post' ? 'seg-btn active' : 'seg-btn'} onClick={() => setMode('post')}>{t('studio.tabPost')}</button>
            <button type="button" className={mode === 'video' ? 'seg-btn active' : 'seg-btn'} onClick={() => setMode('video')}>{t('studio.tabVideo')}</button>
          </div>
          <div className="atelier-actions-right">
            <select aria-label={t('visibility.selectAria')} className="compact-select" value={visibility} onChange={(e) => setVisibility(e.target.value as ContentVisibility)}>
              <option value="public">{t('visibility.optPublic')}</option>
              <option value="circle">{t('visibility.optCircle')}</option>
              <option value="private">{t('visibility.optPrivate')}</option>
            </select>
            {visibility === 'circle' && (
              <select aria-label={t('studio.circleSelectAria')} className="compact-select" value={selectedCircleId} onChange={(e) => setSelectedCircleId(e.target.value)}>
                {circles.length === 0
                  ? <option value="0xcircle_readers01">{t('studio.circleDefaultOption', { count: circleKeyCount })}</option>
                  : circles.map((c) => (<option key={c.circleId} value={c.circleId}>{t('studio.circleOption', { name: c.name, count: circleKeyCount })}</option>))}
              </select>
            )}
          </div>
        </div>

        <div className="atelier-sub-bar">
          <div className="atelier-sub-left">
            <label className="utility-chip" style={{ cursor: 'pointer' }} title={t('studio.importMdTitle')}>
              {t('studio.importMdBtn')}
              <input type="file" aria-label={t('studio.importMdAria')} accept=".md,.markdown,.txt" multiple style={{ display: 'none' }} disabled={isBusy} onChange={(e) => void handleBatchMarkdownFiles(e)} />
            </label>
            {mode === 'article' && (
              <>
                <label className="utility-chip" style={{ cursor: 'pointer' }}>
                  {t('studio.uploadMediaBtn')}
                  <input type="file" accept="image/*,.pdf,video/*" style={{ display: 'none' }} onChange={(e) => void handleUploadMedia(e)} />
                </label>
                <button type="button" className="utility-chip" onClick={() => setPreviewMode((p) => !p)}>{previewMode ? t('studio.previewOn') : t('studio.previewOff')}</button>
                <button type="button" className="utility-chip" onClick={() => handleInsertTemplate(t('studio.tplBookNote'))}>{t('studio.insertBookNote')}</button>
                <button type="button" className="utility-chip" onClick={() => handleInsertTemplate(t('studio.tplBookList'))}>{t('studio.insertBookList')}</button>
                <button type="button" className="utility-chip" data-testid="toolbar-new-blank-btn" onClick={() => void handleStartNewArticle()}>{t('studio.newBlank')}</button>
              </>
            )}
          </div>
          <button type="button" className="utility-link" onClick={() => void handleExportBackup()}>{t('studio.exportBackup')}</button>
        </div>

        {mode === 'article' ? (
          <form onSubmit={(e) => void handlePublishArticle(e)} className="atelier-form">
            <input className="title-input atelier-title" aria-label={t('studio.titleAria')} value={artTitle} onChange={(e) => { if (!editingEntry) dirtyDraftRef.current = true; setArtTitle(e.target.value); }} placeholder={t('studio.titlePlaceholder')} required />
            <div className="atelier-meta-row">
              <input className="atelier-meta-input" value={artSummary} onChange={(e) => { if (!editingEntry) dirtyDraftRef.current = true; setArtSummary(e.target.value); }} placeholder={t('studio.summaryPlaceholder')} />
              <input className="atelier-meta-input short" value={artTags} onChange={(e) => { if (!editingEntry) dirtyDraftRef.current = true; setArtTags(e.target.value); }} placeholder={t('studio.tagsPlaceholder')} />
            </div>
            {previewMode ? (
              <div className="md-preview-box"><MarkdownRenderer content={artBody} /></div>
            ) : (
              <textarea aria-label={t('studio.bodyAria')} className="atelier-textarea" rows={13} value={artBody} onChange={(e) => { if (!editingEntry) dirtyDraftRef.current = true; setArtBody(e.target.value); }} placeholder={t('studio.bodyPlaceholder')} required />
            )}
            <div className="atelier-footer">
              <span className="muted-text">
                <span className={isByos ? 'status-dot ok' : 'status-dot muted'} style={{ marginRight: 7 }} />
                {isByos ? t('studio.statusByos', { driver: byosSettings.driverType.toUpperCase() }) : t('studio.statusTrial')}
                {draftSavedAt && !editingEntry ? t('studio.draftSaved') : ''}
              </span>
              <button type="submit" className="btn-primary" disabled={isBusy}>
                {isBusy ? t('studio.saving') : editingEntry ? t('studio.saveEdit') : t('studio.saveArticle')}
              </button>
            </div>
          </form>
        ) : mode === 'post' ? (
          <ShortPostForm
            controller={controller} byosSettings={byosSettings} visibility={visibility} selectedCircleId={selectedCircleId}
            onSpaceUpdated={onSpaceUpdated} onStatus={(msg, err) => { setStatusMsg(msg); setErrorMsg(err ?? null); }}
          />
        ) : (
          <VideoPostForm
            controller={controller} byosSettings={byosSettings} visibility={visibility} selectedCircleId={selectedCircleId}
            onSpaceUpdated={onSpaceUpdated} onGoToSpace={onGoToSpace} onStatus={(msg, err) => { setStatusMsg(msg); setErrorMsg(err ?? null); }}
          />
        )}

        {statusMsg && <div className="alert-ok" style={{ marginTop: 14 }}>{statusMsg}</div>}
        {errorMsg && <div className="alert-warn" style={{ marginTop: 14 }}>{errorMsg}</div>}
        {backupJson && (
          <div className="backup-preview">
            <div className="space-modal-header">
              <strong>{t('studio.backupTitle')}</strong>
              <button type="button" className="btn-link" style={{ color: '#cbd5e1' }} onClick={() => setBackupJson(null)}>{t('action.collapse')}</button>
            </div>
            <pre>{backupJson}</pre>
          </div>
        )}
      </div>
    </section>
  );
};
