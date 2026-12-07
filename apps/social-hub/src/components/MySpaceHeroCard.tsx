import React, { useState } from 'react';
import type { SpaceManifestV1, SpaceRecordV1 } from '@research/shared-types';
import { buildSpaceUrls, requestPocketKnowledgeCard, verifyManifestV2, type PocketCardValidationReceipt } from '@research/sdk-adapter';
import type { SocialHubController } from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import type { HubTab } from './TopNavBar.js';
import { getAvatarGradient, getMonogram } from './avatar-utils.js';

interface MySpaceHeroCardProps {
  readonly controller?: SocialHubController;
  readonly manifest: SpaceManifestV1;
  readonly editingProfile: boolean;
  readonly showUpgrade: boolean;
  readonly onToggleEdit: () => void;
  readonly onToggleUpgrade: () => void;
  readonly onNavigateTab: (tab: HubTab) => void;
  readonly onOpenInHost: () => Promise<void>;
  readonly onOpenInApp: (dotName: string) => void;
  readonly onCopyUrl: () => Promise<void>;
  readonly onManifestUpdated?: (manifest: SpaceManifestV1) => void;
  readonly ownedSpaces?: readonly SpaceRecordV1[];
  readonly onSwitchOwnedSpace?: (record: SpaceRecordV1) => Promise<boolean>;
}

export const MySpaceHeroCard: React.FC<MySpaceHeroCardProps> = ({
  controller, manifest, editingProfile, showUpgrade, onToggleEdit, onToggleUpgrade,
  onNavigateTab, onOpenInHost, onOpenInApp, onCopyUrl, onManifestUpdated,
  ownedSpaces, onSwitchOwnedSpace,
}) => {
  const { t, formatError } = useI18n();
  const urls = buildSpaceUrls(manifest.dotName);
  const sigRes = verifyManifestV2(manifest);
  const sigValid = sigRes.ok;

  const [showRedirectForm, setShowRedirectForm] = useState(false);
  const [redirectTarget, setRedirectTarget] = useState(manifest.redirectTo ?? 'alice90.dot');
  const [pocketReceipt, setPocketReceipt] = useState<PocketCardValidationReceipt | null>(null);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [openingPocket, setOpeningPocket] = useState(false);

  const handleSaveRedirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!controller) return;
    setLocalErr(null);
    setLocalMsg(t('hero.redirectSaving'));
    const res = await controller.setSpaceRedirectTarget(redirectTarget);
    if (!res.ok) {
      setLocalMsg(null);
      setLocalErr(formatError(res.error));
      return;
    }
    onManifestUpdated?.(res.value.manifest);
    setShowRedirectForm(false);
    setLocalMsg(t('hero.redirectSaved', { target: res.value.manifest.redirectTo ?? redirectTarget }));
  };

  const handleGeneratePocketCard = async () => {
    if (!controller) return;
    setLocalErr(null);
    const res = await controller.syncPocketCard();
    if (!res.ok) {
      setLocalErr(formatError(res.error));
      return;
    }
    setPocketReceipt(res.value);
    setLocalMsg(t('hero.pocketGenerated'));
  };

  const handleAddPocketCard = async () => {
    setLocalErr(null);
    setOpeningPocket(true);
    try {
      const result = await requestPocketKnowledgeCard(manifest);
      if (!result.ok) setLocalErr(formatError(result.error));
    } finally { setOpeningPocket(false); }
  };

  return (
    <div className="space-hero-card space-identity-banner">
      <div className="identity-top-row">
        <div className="identity-left">
          <div
            className="avatar-badge lg"
            style={{ background: getAvatarGradient(manifest.dotName) }}
            aria-hidden="true"
          >
            {getMonogram(manifest.profile.displayName || manifest.dotName)}
          </div>
          <div className="identity-info">
            <div className="identity-name-line">
              <h2>{manifest.profile.displayName}</h2>
              {ownedSpaces && ownedSpaces.length > 1 && onSwitchOwnedSpace ? (
                <select
                  aria-label={t('hero.switchSpaceAria')}
                  data-testid="owned-space-switcher"
                  className="dot-pill dark"
                  value={manifest.dotName}
                  onChange={(e) => {
                    const target = ownedSpaces.find((s) => s.dotName === e.target.value);
                    if (!target) return;
                    setLocalMsg(t('hero.switchingSpace', { dotName: target.dotName }));
                    void onSwitchOwnedSpace(target).then((switched) =>
                      setLocalMsg(switched ? t('hero.switchedSpace', { dotName: target.dotName }) : null)
                    );
                  }}
                >
                  {ownedSpaces.map((s) => (
                    <option key={s.dotName} value={s.dotName}>{s.dotName}</option>
                  ))}
                </select>
              ) : (
                <span className="dot-pill dark">{manifest.dotName}</span>
              )}
              {sigValid && <span className="badge-verified">{t('preview.badgeSigFull')}</span>}
              {manifest.circles.length > 0 && (
                <span className="tag-chip">{t('hero.circlesCount', { count: manifest.circles.length })}</span>
              )}
            </div>
            <p className="identity-bio">{manifest.profile.bio}</p>
            {manifest.profile.interests.length > 0 && (
              <div className="tag-list" style={{ marginTop: 8 }}>
                {manifest.profile.interests.slice(0, 6).map((tag) => (
                  <span key={tag} className="tag-chip">#{tag}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="identity-primary-cta">
          <button type="button" className="btn-primary" onClick={() => onNavigateTab('write')}>
            {t('hero.writeNew')}
          </button>
          <button type="button" className="btn-ghost-sm" onClick={() => onOpenInApp(manifest.dotName)}>
            {t('hero.previewStandalone')}
          </button>
        </div>
      </div>

      {manifest.redirectTo && (
        <div className="alert-subtle redirect-banner" style={{ marginTop: 14, marginBottom: 0 }}>
          <span>
            {t('hero.redirectConfigured')} <strong>{manifest.redirectTo}</strong>
          </span>
          <button
            type="button"
            className="btn-link"
            onClick={() => onOpenInApp(manifest.redirectTo!)}
          >
            {t('hero.redirectTest', { target: manifest.redirectTo })}
          </button>
        </div>
      )}

      <div className="space-utility-rail">
        <div className="utility-rail-links">
          <button type="button" className="utility-link" onClick={() => void onOpenInHost()}>
            {t('hero.openInHost')}
          </button>
          <span className="rail-sep" aria-hidden="true">·</span>
          <button type="button" className="utility-link" onClick={() => void onCopyUrl()} title={urls.webGatewayUrl}>
            {t('hero.copyLink')}
          </button>
          <span className="rail-sep" aria-hidden="true">·</span>
          <button type="button" className="utility-link" onClick={onToggleEdit}>
            {editingProfile ? t('hero.collapseEdit') : t('hero.editProfile')}
          </button>
          <span className="rail-sep" aria-hidden="true">·</span>
          <button type="button" className="utility-link" onClick={onToggleUpgrade}>
            {showUpgrade ? t('hero.collapseUpgrade') : t('hero.upgradeDot')}
          </button>
          {controller && (
            <>
              <span className="rail-sep" aria-hidden="true">·</span>
              <button
                type="button"
                className="utility-link"
                onClick={() => setShowRedirectForm((v) => !v)}
              >
                {showRedirectForm ? t('hero.collapseRedirect') : t('hero.configRedirect')}
              </button>
              <span className="rail-sep" aria-hidden="true">·</span>
              <button
                type="button"
                className="utility-link"
                onClick={() => void handleGeneratePocketCard()}
              >
                {t('hero.generatePocket')}
              </button>
            </>
          )}
        </div>
        <span className="muted-count">{t('hero.itemsCount', { count: manifest.items.length })}</span>
      </div>

      {showRedirectForm && (
        <form onSubmit={(e) => void handleSaveRedirect(e)} className="byos-config-drawer">
          <div className="form-row-2">
            <label className="field">
              <span>{t('hero.redirectLabel')}</span>
              <input
                aria-label={t('hero.redirectAria')}
                value={redirectTarget}
                onChange={(e) => setRedirectTarget(e.target.value)}
                placeholder={t('hero.redirectPlaceholder')}
                required
              />
            </label>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button type="submit" className="btn-primary-sm">
                {t('hero.redirectSave')}
              </button>
            </div>
          </div>
        </form>
      )}

      {localMsg && <div className="alert-ok" style={{ marginTop: 12 }}>{localMsg}</div>}
      {localErr && <div className="alert-warn" style={{ marginTop: 12 }}>{localErr}</div>}

      {pocketReceipt && (
        <div className="backup-preview pocket-card-preview" style={{ marginTop: 12 }}>
          <div className="space-modal-header">
            <strong>
              {t('hero.pocketCardTitle', {
                dotName: pocketReceipt.dotName,
                status: pocketReceipt.valid ? t('hero.pocketValid') : t('hero.pocketInvalid'),
              })}
            </strong>
            <button
              type="button"
              className="btn-link"
              style={{ color: '#cbd5e1' }}
              onClick={() => setPocketReceipt(null)}
            >
              {t('action.collapse')}
            </button>
          </div>
          {controller?.adapter.mode === 'host' && (
            <button type="button" className="btn-primary-sm" disabled={openingPocket} onClick={() => void handleAddPocketCard()}>
              {t('hero.addPocket')}
            </button>
          )}
          <pre>{pocketReceipt.jsonPreview}</pre>
        </div>
      )}
    </div>
  );
};
