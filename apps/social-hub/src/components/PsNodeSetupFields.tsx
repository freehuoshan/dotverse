import React, { useState } from 'react';
import type { PolkadotProductAdapter } from '@research/sdk-adapter';
import { useI18n } from '../i18n/index.js';
import {
  claimAndLoginPsNode,
  hasActivePsNodeSession,
  loginPsNodeWithChallenge,
  logoutPsNodeSession,
  probePsNodeOrigin,
  type PsNodeProbeReport,
} from '../services/ps-node-ops.js';

export interface PsNodeSetupFieldsProps {
  readonly adapter: PolkadotProductAdapter;
  readonly isActiveDriver: boolean;
  readonly origin: string;
  readonly spaceId: string;
  readonly busy: boolean;
  readonly onActivatePsNode: () => void;
  readonly onOriginChange: (val: string) => void;
  readonly onSpaceIdChange: (val: string) => void;
  readonly onNotice: (msg: string) => void;
}

/**
 * V2.0 Phase 2D Self-Hosted `ps-node` Configuration Panel (T-10 / ADR-010).
 * Folded inside "Storage Sovereignty → Advanced Self-Hosted Node" so default R2/Pinata UX stays clean.
 * Pairing code & Bearer token stay strictly in volatile memory (NEVER written to LocalKvStore).
 */
export const PsNodeSetupFields: React.FC<PsNodeSetupFieldsProps> = ({
  adapter,
  isActiveDriver,
  origin,
  spaceId,
  busy,
  onActivatePsNode,
  onOriginChange,
  onSpaceIdChange,
  onNotice,
}) => {
  const { t, formatError } = useI18n();
  const [pairingCode, setPairingCode] = useState('');
  const [working, setWorking] = useState(false);
  const [probe, setProbe] = useState<PsNodeProbeReport | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState(() => hasActivePsNodeSession(adapter, origin));

  const disabled = busy || working;

  const handleProbe = async () => {
    setWorking(true);
    setErrMsg(null);
    const res = await probePsNodeOrigin(adapter, origin, spaceId || undefined);
    setWorking(false);
    if (!res.ok) {
      setErrMsg(formatError(res.error));
      return;
    }
    setProbe(res.value);
    setLoggedIn(res.value.loggedIn);
    if (res.value.spaceId) onSpaceIdChange(res.value.spaceId);
    const maxGb = (res.value.info.limits.max_file_size / (1024 * 1024 * 1024)).toFixed(1);
    onNotice(
      t('storage.psNodeProbeOk', {
        software: `${res.value.info.software.name} ${res.value.info.software.version}`,
        maxGb,
        state: res.value.info.claimed ? t('storage.psNodeClaimed') : t('storage.psNodeUnclaimed'),
      })
    );
  };

  const handleClaim = async () => {
    const code = pairingCode.trim();
    if (!code) return;
    setWorking(true);
    setErrMsg(null);
    const res = await claimAndLoginPsNode(adapter, origin, code);
    setPairingCode('');
    setWorking(false);
    if (!res.ok) {
      setErrMsg(formatError(res.error));
      return;
    }
    setLoggedIn(true);
    onSpaceIdChange(res.value.spaceId);
    onNotice(t('storage.psNodeSessionActive', { spaceId: `${res.value.spaceId.slice(0, 14)}...` }));
  };

  const handleLogin = async () => {
    setWorking(true);
    setErrMsg(null);
    const res = await loginPsNodeWithChallenge(adapter, origin, spaceId || undefined);
    setWorking(false);
    if (!res.ok) {
      setErrMsg(formatError(res.error));
      return;
    }
    setLoggedIn(true);
    onSpaceIdChange(res.value.spaceId);
    onNotice(t('storage.psNodeSessionActive', { spaceId: `${res.value.spaceId.slice(0, 14)}...` }));
  };

  const handleLogout = async () => {
    setWorking(true);
    setErrMsg(null);
    await logoutPsNodeSession(adapter, origin);
    setWorking(false);
    setLoggedIn(false);
    onNotice(t('storage.psNodeSessionEmpty'));
  };

  const isDelegationExpired = probe?.delegation?.status === 'expired';

  return (
    <div className="clean-form" style={{ marginTop: 8 }} data-testid="ps-node-panel">
      <p className="muted-text">{t('preset.psNode.hint')}</p>

      {!isActiveDriver ? (
        <button
          type="button"
          data-testid="activate-ps-node-btn"
          className="btn-secondary-sm full"
          disabled={disabled}
          onClick={onActivatePsNode}
        >
          {t('storage.psNodeSwitchBtn')}
        </button>
      ) : (
        <>
          <label className="field">
            <span>{t('storage.psNodeOriginLabel')}</span>
            <input
              data-testid="ps-node-origin-input"
              value={origin}
              onChange={(e) => {
                onOriginChange(e.target.value);
                setLoggedIn(hasActivePsNodeSession(adapter, e.target.value));
              }}
              placeholder="https://space.example.com"
            />
          </label>

          <label className="field">
            <span>{t('storage.psNodeSpaceIdLabel')}</span>
            <input
              data-testid="ps-node-spaceid-input"
              value={spaceId}
              onChange={(e) => onSpaceIdChange(e.target.value)}
              placeholder="ps1..."
            />
          </label>

          <div className="sovereignty-drawer-btns" style={{ marginTop: 4 }}>
            <button
              type="button"
              data-testid="ps-node-probe-btn"
              className="btn-ghost-xs full"
              disabled={disabled || !origin.trim()}
              onClick={() => void handleProbe()}
            >
              {t('storage.psNodeProbeBtn')}
            </button>
            {!loggedIn ? (
              <button
                type="button"
                data-testid="ps-node-login-btn"
                className="btn-secondary-sm full"
                disabled={disabled || !origin.trim()}
                onClick={() => void handleLogin()}
              >
                {t('storage.psNodeLoginBtn')}
              </button>
            ) : (
              <button
                type="button"
                data-testid="ps-node-logout-btn"
                className="btn-ghost-xs full"
                disabled={disabled}
                onClick={() => void handleLogout()}
              >
                {t('storage.psNodeLogoutBtn')}
              </button>
            )}
          </div>

          <div
            className={loggedIn ? 'alert-ok' : 'muted-text'}
            style={{ fontSize: 12, marginTop: 6 }}
            data-testid="ps-node-session-badge"
          >
            {loggedIn
              ? t('storage.psNodeSessionActive', { spaceId: spaceId ? `${spaceId.slice(0, 14)}...` : 'active' })
              : t('storage.psNodeSessionEmpty')}
          </div>

          {isDelegationExpired && (
            <div className="alert-warn" data-testid="ps-node-delegation-warning" style={{ marginTop: 6 }}>
              {t('storage.psNodeDelegationExpired')}
            </div>
          )}

          {(!probe?.info.claimed || !spaceId) && (
            <div style={{ marginTop: 8 }}>
              <label className="field">
                <span>{t('storage.psNodePairingLabel')}</span>
                <input
                  type="password"
                  data-testid="ps-node-pairing-input"
                  value={pairingCode}
                  onChange={(e) => setPairingCode(e.target.value)}
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                />
              </label>
              <button
                type="button"
                data-testid="ps-node-claim-btn"
                className="btn-ghost-xs full"
                style={{ marginTop: 6 }}
                disabled={disabled || !origin.trim() || !pairingCode.trim()}
                onClick={() => void handleClaim()}
              >
                {t('storage.psNodeClaimBtn')}
              </button>
            </div>
          )}

          {errMsg && <div className="alert-warn" style={{ marginTop: 6 }}>{errMsg}</div>}
        </>
      )}
    </div>
  );
};
