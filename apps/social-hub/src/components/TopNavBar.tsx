import React, { useEffect, useRef, useState } from 'react';
import type { SpaceRecordV1 } from '@research/shared-types';
import { DEVNET_TEST_ACCOUNTS, type AccountSession } from '@research/sdk-adapter';
import { LocaleSwitcher, useI18n, type TranslationKey } from '../i18n/index.js';

export type HubTab = 'discover' | 'space' | 'write' | 'circles';

const MOCK_ACCOUNT_KEYS: readonly { readonly key: TranslationKey; readonly address: string }[] = [
  { key: 'account.mockAlice', address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY' },
  { key: 'account.mockBob', address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty' },
  { key: 'account.mockCharlie', address: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y' },
  { key: 'account.mockDave', address: '5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy' },
];

const DEVNET_LABEL_KEYS: readonly TranslationKey[] = [
  'account.devAlice',
  'account.devBob',
  'account.devCharlie',
  'account.devDave',
];

const NAV_ITEMS: readonly { id: HubTab; labelKey: TranslationKey; icon: string }[] = [
  { id: 'discover', labelKey: 'nav.discover', icon: '✦' },
  { id: 'space', labelKey: 'nav.space', icon: '⌂' },
  { id: 'write', labelKey: 'nav.write', icon: '✎' },
  { id: 'circles', labelKey: 'nav.circles', icon: '◎' },
];

interface TopNavBarProps {
  readonly activeTab: HubTab;
  readonly onSelectTab: (tab: HubTab) => void;
  readonly onQuickWrite?: () => void;
  readonly hasActiveSpace: boolean;
  readonly activeDotName: string | null;
  readonly adapterMode: 'host' | 'mock';
  readonly session: AccountSession | null;
  readonly onConnectHost: () => Promise<void>;
  readonly onUseDevAccount: (preferredAddr?: string) => Promise<void>;
  readonly onSwitchAccount: (addr: string) => Promise<void>;
  readonly onTogglePoP: () => Promise<void>;
  readonly onRefreshPoP?: () => Promise<void>;
  readonly ownedSpaces?: readonly SpaceRecordV1[];
  readonly onSwitchOwnedSpace?: (record: SpaceRecordV1) => Promise<boolean>;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeTab, onSelectTab, onQuickWrite, hasActiveSpace, activeDotName,
  adapterMode, session, onConnectHost, onUseDevAccount, onSwitchAccount,
  onTogglePoP, onRefreshPoP, ownedSpaces, onSwitchOwnedSpace,
}) => {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [uiTheme, setUiTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = globalThis.localStorage?.getItem('dotverse:ui-theme-v2');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', uiTheme);
    }
    try {
      globalThis.localStorage?.setItem('dotverse:ui-theme-v2', uiTheme);
    } catch { /* ignore sandbox storage restrictions */ }
  }, [uiTheme]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selectableAccounts =
    adapterMode === 'host'
      ? DEVNET_TEST_ACCOUNTS.map((a, idx) => ({
          address: a.address,
          label: DEVNET_LABEL_KEYS[idx] ? t(DEVNET_LABEL_KEYS[idx]!) : a.label,
        }))
      : MOCK_ACCOUNT_KEYS.map((a) => ({ address: a.address, label: t(a.key) }));

  const isDevAccountInList = session
    ? selectableAccounts.some((a) => a.address === session.address)
    : false;

  const themeLabel = uiTheme === 'light' ? t('theme.toDark') : t('theme.toLight');

  return (
    <header className="navbar app-rail">
      <div className="navbar-inner">
        <div className="rail-brand-row">
          <button type="button" className="brand-logo" onClick={() => onSelectTab('discover')}>
            <span className="brand-seal" aria-hidden="true">{t('brand.seal')}</span>
            <span className="brand-text-group">
              <span className="brand-name">DotVerse</span>
              <span className="brand-tagline">{t('brand.tagline')}</span>
            </span>
          </button>

          <div className="rail-controls">
            <LocaleSwitcher compact />
            <button
              type="button"
              className="theme-toggle-btn desktop-only-toggle"
              data-testid="theme-toggle-btn"
              aria-label={themeLabel}
              title={themeLabel}
              onClick={() => setUiTheme((cur) => (cur === 'light' ? 'dark' : 'light'))}
            >
              {uiTheme === 'light' ? '☾' : '☀'}
            </button>
          </div>
        </div>

        <button
          type="button"
          className="btn-primary rail-quick-write"
          onClick={() => {
            if (onQuickWrite) onQuickWrite();
            else onSelectTab('write');
          }}
        >
          {t('nav.quickWrite')}
        </button>

        <nav className="nav-tabs" aria-label={t('nav.aria')}>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              className={activeTab === item.id ? 'nav-tab active' : 'nav-tab'}
              onClick={() => onSelectTab(item.id)}
            >
              <span className="nav-tab-icon" aria-hidden="true">{item.icon}</span>
              <span className="nav-tab-label">{t(item.labelKey)}</span>
              {item.id === 'space' && hasActiveSpace && (
                <span className="nav-live-dot" title={activeDotName ?? t('nav.spaceActive')} />
              )}
            </button>
          ))}
        </nav>

        <div className="nav-right-group">
          <div className="nav-account" ref={menuRef}>
            {session ? (
              <>
                <button
                  type="button"
                  className="account-chip"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((o) => !o)}
                >
                  <span
                    className={session.popVerified ? 'status-dot ok' : 'status-dot muted'}
                    title={session.popVerified ? t('account.popVerifiedTitle') : t('account.popUnverifiedTitle')}
                  />
                  <span className="account-name">
                    {activeDotName ?? session.displayName.slice(0, 14)}
                  </span>
                  <span className="chevron" aria-hidden="true">▾</span>
                </button>

                {menuOpen && (
                  <div className="account-popover" role="menu">
                    <div className="popover-section">
                      <div className="popover-title">{session.displayName}</div>
                      <div className="popover-sub">
                        {session.address.slice(0, 10)}...{session.address.slice(-6)}
                      </div>
                      <div className="popover-sub" title={session.contextAlias}>
                        Ring-VRF: {session.contextAlias.slice(0, 14)}...
                      </div>
                      <div className="popover-sub" title={session.x25519PublicKeyHex}>
                        X25519: 0x{session.x25519PublicKeyHex.slice(0, 12)}...
                      </div>
                      <div className="popover-row">
                        <span className={session.popVerified ? 'badge-verified' : 'badge-warn'}>
                          {session.popVerified
                            ? t('account.popVerifiedBadge', { standing: session.popStanding ?? 'PoP' })
                            : t('account.popUnverifiedBadge', { standing: session.popStanding ?? 'NotEnrolled' })}
                        </span>
                        {session.isDevFallback ? (
                          <button type="button" className="btn-link" onClick={() => void onTogglePoP()}>
                            {t('account.toggleTestPop')}
                          </button>
                        ) : (
                          onRefreshPoP && (
                            <button type="button" className="btn-link" onClick={() => void onRefreshPoP()}>
                              {t('account.refreshPop')}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {ownedSpaces && ownedSpaces.length > 1 && onSwitchOwnedSpace && (
                      <div className="popover-section">
                        <label className="popover-label">
                          {t('hero.switchSpaceAria')}
                          <select
                            data-testid="nav-owned-space-switcher"
                            value={activeDotName ?? ownedSpaces[0]!.dotName}
                            onChange={(e) => {
                              const rec = ownedSpaces.find((s) => s.dotName === e.target.value);
                              if (!rec) return;
                              setMenuOpen(false);
                              void onSwitchOwnedSpace(rec);
                            }}
                          >
                            {ownedSpaces.map((s) => (
                              <option key={s.dotName} value={s.dotName}>{s.dotName}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}

                    {session.isDevFallback && (
                      <div className="popover-section">
                        <label className="popover-label">
                          {t('account.switchTestIdentity')}
                          <select
                            value={isDevAccountInList ? session.address : selectableAccounts[0]!.address}
                            onChange={(e) => void onSwitchAccount(e.target.value)}
                          >
                            {selectableAccounts.map((a) => (
                              <option key={a.address} value={a.address}>{a.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}

                    <div className="popover-actions">
                      {session.isDevFallback ? (
                        <button
                          type="button"
                          className="btn-secondary-sm full"
                          onClick={() => { setMenuOpen(false); void onConnectHost(); }}
                        >
                          {t('account.switchBackHost')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost full"
                          onClick={() => void onUseDevAccount()}
                        >
                          {t('account.useDevAccount')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="connect-actions">
                <button type="button" className="btn-primary-sm" onClick={() => void onConnectHost()}>
                  {t('account.connectWallet')}
                </button>
                <button type="button" className="btn-ghost-sm" onClick={() => void onUseDevAccount()}>
                  {t('account.testAccount')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
