import React, { useEffect, useState } from 'react';
import type {
  ContentIndexEntryV1, SpaceManifestV1, SpaceRecordV1, SpaceTheme,
  StorageDriverType, UserByosStorageSettingsV1,
} from '@research/shared-types';
import { CANONICAL_HUB_DOMAIN, buildSpaceUrls, validateStandaloneDotLabel } from '@research/sdk-adapter';
import type { ReadableContentDocument, SocialHubController } from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import type { HubTab } from './TopNavBar.js';
import { DiscoverReaderModal } from './DiscoverReaderModal.js';
import { MySpaceHeroCard } from './MySpaceHeroCard.js';
import { PublishedItemsCard } from './PublishedItemsCard.js';
import { StorageSovereigntyCard } from './StorageSovereigntyCard.js';

interface OnboardingPanelProps {
  readonly controller: SocialHubController;
  readonly activeManifest: SpaceManifestV1 | null;
  readonly byosSettings: UserByosStorageSettingsV1 | null;
  readonly chainManifestUri: string | null;
  readonly ownedSpaces?: readonly SpaceRecordV1[];
  readonly initialCreateMode?: 'subname' | 'standalone';
  readonly onByosChanged: (next: UserByosStorageSettingsV1) => void;
  readonly onSpaceUpdated: (manifest: SpaceManifestV1) => void;
  readonly onSwitchOwnedSpace?: (record: SpaceRecordV1) => Promise<boolean>;
  readonly onEditItem: (entry: ContentIndexEntryV1) => void;
  readonly onNavigateTab: (tab: HubTab) => void;
  readonly onOpenSpaceInApp: (dotName: string) => void;
}

export const OnboardingPanel: React.FC<OnboardingPanelProps> = ({
  controller, activeManifest, byosSettings, chainManifestUri, ownedSpaces,
  initialCreateMode = 'subname', onByosChanged, onSpaceUpdated, onSwitchOwnedSpace,
  onEditItem, onNavigateTab, onOpenSpaceInApp,
}) => {
  const { t, formatError, formatProgress, formatCleanupNote } = useI18n();
  const [createMode, setCreateMode] = useState<'subname' | 'standalone'>(initialCreateMode);
  const [subLabel, setSubLabel] = useState('alice');
  const [displayName, setDisplayName] = useState(activeManifest?.profile.displayName ?? 'Alice');
  const [bio, setBio] = useState(() => activeManifest?.profile.bio ?? t('space.defaultBio'));
  const [interestsInput, setInterestsInput] = useState(activeManifest?.profile.interests.join(', ') ?? 'philosophy, cognitive-science, polkadot, local-first, books');
  const [readingNowInput, setReadingNowInput] = useState(activeManifest?.profile.readingNow?.join('; ') ?? 'Thinking, Fast and Slow');
  const [driverType, setDriverType] = useState<StorageDriverType>(byosSettings?.driverType ?? activeManifest?.storageConfig.primaryDriver ?? 'r2');
  const [theme, setTheme] = useState<SpaceTheme>(activeManifest?.profile.theme ?? 'serif-light');
  const [standaloneDot, setStandaloneDot] = useState(() => `alicespace${Math.floor(10 + (Date.now() % 89))}.dot`);
  const [editingProfile, setEditingProfile] = useState(!activeManifest);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<ReadableContentDocument | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => { setCreateMode(initialCreateMode); }, [initialCreateMode]);
  useEffect(() => {
    setEditingProfile(!activeManifest);
    if (!activeManifest) return;
    const dotParts = activeManifest.dotName.split('.');
    if (dotParts.length >= 3 && dotParts[0]) setSubLabel(dotParts[0]);
    setDisplayName(activeManifest.profile.displayName); setBio(activeManifest.profile.bio);
    setInterestsInput(activeManifest.profile.interests.join(', '));
    setReadingNowInput(activeManifest.profile.readingNow?.join('; ') ?? '');
    setTheme(activeManifest.profile.theme); setDriverType(byosSettings?.driverType ?? activeManifest.storageConfig.primaryDriver);
  }, [activeManifest?.dotName, activeManifest?.updatedAt]);

  const parentSuffix = controller.adapter.mode === 'host' ? `.${CANONICAL_HUB_DOMAIN}` : '.yourapp.dot';
  const labelValidation = validateStandaloneDotLabel(standaloneDot, true);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    const interests = interestsInput.split(',').map((s) => s.trim()).filter(Boolean);
    const readingNow = readingNowInput.split(';').map((s) => s.trim()).filter(Boolean);
    const profile = { displayName, bio, theme, interests, readingNow };

    if (!activeManifest && createMode === 'standalone') {
      if (controller.adapter.mode === 'host' && !labelValidation.ok) {
        setErrorMsg(formatError(labelValidation.error));
        return;
      }
      setIsBusy(true); setErrorMsg(null);
      setStatusMsg(t('space.statusBindingStandalone', { dotName: standaloneDot }));
      const res = await controller.bindStandaloneDotAndActivateSpace({
        dotName: standaloneDot, driverType, profile,
        onProgress: (step) => setStatusMsg(formatProgress(step)),
      });
      setIsBusy(false);
      if (!res.ok) { setStatusMsg(null); setErrorMsg(t('space.errBind', { code: res.error.code, message: formatError(res.error) })); return; }
      setStatusMsg(t('space.statusBoundStandalone', { dotName: res.value.record.dotName }));
      setEditingProfile(false); onSpaceUpdated(res.value.snapshot.manifest);
      return;
    }

    setIsBusy(true); setErrorMsg(null); setStatusMsg(t('space.statusBindingSubname'));
    const res = await controller.bindSubnameAndActivateSpace({ subLabel, driverType, profile });
    setIsBusy(false);
    if (!res.ok) { setStatusMsg(null); setErrorMsg(t('space.errBind', { code: res.error.code, message: formatError(res.error) })); return; }
    setStatusMsg(t('space.statusBoundSubname', { dotName: res.value.record.dotName }));
    setEditingProfile(false); onSpaceUpdated(res.value.snapshot.manifest);
  };

  const handleOpenMySpaceHost = async () => {
    if (!activeManifest) return;
    const { hostDotUrl } = buildSpaceUrls(activeManifest.dotName);
    const navRes = await controller.adapter.navigateTo(hostDotUrl);
    if (!navRes.ok) { setErrorMsg(formatError(navRes.error)); return; }
    setStatusMsg(t('space.statusHostOpened', { url: hostDotUrl }));
  };

  const handleCopyMySpace = async () => {
    if (!activeManifest) return;
    const { webGatewayUrl } = buildSpaceUrls(activeManifest.dotName);
    try { await navigator.clipboard.writeText(webGatewayUrl); setStatusMsg(t('space.statusCopiedUrl', { url: webGatewayUrl })); }
    catch { setStatusMsg(t('space.statusUrlFallback', { url: webGatewayUrl })); }
  };

  const handleUpgradeDot = async () => {
    if (controller.adapter.mode === 'host' && !labelValidation.ok) { setErrorMsg(formatError(labelValidation.error)); return; }
    setIsBusy(true); setErrorMsg(null);
    setStatusMsg(t('space.statusUpgrading', { dotName: standaloneDot }));
    const res = await controller.upgradeToStandaloneDotDomain(standaloneDot, (step) => setStatusMsg(formatProgress(step)));
    setIsBusy(false);
    if (!res.ok) {
      setStatusMsg(null);
      setErrorMsg(t('space.errUpgrade', { code: res.error.code, message: formatError(res.error) }));
      return;
    }
    const localRes = await controller.syncEngine.getLocalManifest();
    if (localRes.ok && localRes.value) onSpaceUpdated(localRes.value);
    setStatusMsg(t('space.statusUpgraded', { dotName: res.value.dotName }));
    setShowUpgrade(false);
  };

  const handlePreviewItem = async (item: ContentIndexEntryV1) => {
    setErrorMsg(null);
    const res = await controller.openContentItem(item);
    if (!res.ok) { setErrorMsg(t('space.errOpen', { message: formatError(res.error) })); return; }
    setPreviewDoc(res.value);
  };

  const handleDeleteItem = async (item: ContentIndexEntryV1) => {
    setIsBusy(true); setErrorMsg(null);
    setStatusMsg(t('space.statusDeleting', { title: item.title }));
    const res = await controller.deleteItemAndSyncChain(item.id);
    setIsBusy(false);
    if (!res.ok) { setStatusMsg(null); setErrorMsg(t('space.errDelete', { message: formatError(res.error) })); return; }
    onSpaceUpdated(res.value.manifest);
    const cleaned = res.value.remoteDeletedCount ? t('space.statusCleanedCount', { count: res.value.remoteDeletedCount }) : '';
    const note = res.value.remoteCleanupNote ? ` (${formatCleanupNote(res.value.remoteCleanupNote)})` : '';
    setStatusMsg(t('space.statusDeleted', { title: item.title, cleaned, note }));
  };

  return (
    <section className="view-section">
      {activeManifest && (
        <MySpaceHeroCard
          controller={controller} manifest={activeManifest} editingProfile={editingProfile} showUpgrade={showUpgrade}
          {...(ownedSpaces ? { ownedSpaces } : {})} {...(onSwitchOwnedSpace ? { onSwitchOwnedSpace } : {})}
          onToggleEdit={() => setEditingProfile((v) => !v)} onToggleUpgrade={() => setShowUpgrade((v) => !v)}
          onNavigateTab={onNavigateTab} onOpenInHost={handleOpenMySpaceHost} onOpenInApp={onOpenSpaceInApp}
          onCopyUrl={handleCopyMySpace} onManifestUpdated={onSpaceUpdated}
        />
      )}

      {statusMsg && <div className="alert-ok">{statusMsg}</div>}
      {errorMsg && <div className="alert-warn">{errorMsg}</div>}

      <div className="space-workspace-grid">
        <div className="space-main-col">
          {(!activeManifest || editingProfile) && (
            <div className="clean-card">
              <div className="card-heading">
                <h2>{activeManifest ? t('space.updateTitle') : t('space.createTitle')}</h2>
                <p>{createMode === 'standalone' && !activeManifest ? t('space.standaloneDesc') : t('space.subnameDesc')}</p>
              </div>
              {!activeManifest && (
                <div className="segmented" style={{ marginBottom: 18 }}>
                  <button type="button" className={createMode === 'subname' ? 'seg-btn active' : 'seg-btn'} onClick={() => setCreateMode('subname')}>
                    {t('space.modeSubname', { suffix: parentSuffix })}
                  </button>
                  <button type="button" className={createMode === 'standalone' ? 'seg-btn active' : 'seg-btn'} onClick={() => setCreateMode('standalone')}>
                    {t('space.modeStandalone')}
                  </button>
                </div>
              )}
              <form onSubmit={(e) => void handleActivate(e)} className="clean-form">
                <div className="form-row-2">
                  {!activeManifest && createMode === 'standalone' ? (
                    <label className="field">
                      <span>{t('space.fieldStandalone')}</span>
                      <input value={standaloneDot} onChange={(e) => setStandaloneDot(e.target.value)} placeholder="alicespace30.dot" disabled={isBusy} required />
                    </label>
                  ) : (
                    <label className="field">
                      <span>{t('space.fieldSubLabel')}</span>
                      <div className="domain-input-group">
                        <input value={subLabel} onChange={(e) => setSubLabel(e.target.value)} placeholder="alice" disabled={isBusy} required />
                        <span className="domain-suffix">{parentSuffix}</span>
                      </div>
                    </label>
                  )}
                  <label className="field">
                    <span>{t('space.fieldDisplayName')}</span>
                    <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} disabled={isBusy} required />
                  </label>
                </div>
                {!activeManifest && createMode === 'standalone' && !labelValidation.ok && (
                  <p className="hint-warn" style={{ marginTop: -8 }}>{formatError(labelValidation.error)}</p>
                )}
                <label className="field">
                  <span>{t('space.fieldBio')}</span>
                  <input value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t('space.bioPlaceholder')} disabled={isBusy} />
                </label>
                <div className="form-row-2">
                  <label className="field">
                    <span>{t('space.fieldInterests')}</span>
                    <input value={interestsInput} onChange={(e) => setInterestsInput(e.target.value)} disabled={isBusy} />
                  </label>
                  <label className="field">
                    <span>{t('space.fieldReadingNow')}</span>
                    <input value={readingNowInput} onChange={(e) => setReadingNowInput(e.target.value)} disabled={isBusy} />
                  </label>
                </div>
                <details className="advanced-drawer">
                  <summary>{t('space.advancedSummary')}</summary>
                  <div className="form-row-2" style={{ marginTop: 12 }}>
                    <label className="field">
                      <span>{t('space.fieldDriver')}</span>
                      <select value={driverType} onChange={(e) => setDriverType(e.target.value as StorageDriverType)} disabled={isBusy}>
                        <option value="r2">Cloudflare R2</option>
                        <option value="ipfs">Pinata IPFS</option>
                        <option value="gdrive">Google Drive</option>
                        <option value="arweave">Arweave</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>{t('space.fieldTheme')}</span>
                      <select value={theme} onChange={(e) => setTheme(e.target.value as SpaceTheme)} disabled={isBusy}>
                        <option value="serif-light">{t('space.themePaper')}</option>
                        <option value="minimal-dark">{t('space.themeDark')}</option>
                        <option value="forest">{t('space.themeForest')}</option>
                      </select>
                    </label>
                  </div>
                </details>
                <div className="form-footer">
                  <button type="submit" className="btn-primary" disabled={isBusy}>
                    {isBusy
                      ? t('space.submitBusy')
                      : activeManifest
                        ? t('space.submitUpdate')
                        : createMode === 'standalone'
                          ? t('space.submitStandalone')
                          : t('space.submitSubname')}
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeManifest && showUpgrade && (
            <div className="clean-card">
              <div className="card-heading">
                <h3>{t('space.upgradeTitle')}</h3>
                <p>{t('space.upgradeDesc')}</p>
              </div>
              <div className="upgrade-input-row">
                <input value={standaloneDot} onChange={(e) => setStandaloneDot(e.target.value)} placeholder="alicespace30.dot" disabled={isBusy} />
                <button type="button" className="btn-primary" disabled={isBusy} onClick={() => void handleUpgradeDot()}>
                  {isBusy ? t('space.upgradeBusy') : t('space.upgradeBtn')}
                </button>
              </div>
              {!labelValidation.ok && <p className="hint-warn">{formatError(labelValidation.error)}</p>}
            </div>
          )}

          {activeManifest && (
            <PublishedItemsCard
              items={activeManifest.items}
              isBusy={isBusy}
              onPreviewItem={(item) => void handlePreviewItem(item)}
              onEditItem={onEditItem}
              onDeleteItem={(item) => void handleDeleteItem(item)}
            />
          )}
        </div>

        <div className="space-side-col">
          <StorageSovereigntyCard
            controller={controller}
            activeManifest={activeManifest}
            byosSettings={byosSettings}
            chainManifestUri={chainManifestUri}
            onByosChanged={onByosChanged}
            onSpaceUpdated={onSpaceUpdated}
          />
        </div>
      </div>

      {previewDoc && <DiscoverReaderModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}
    </section>
  );
};
