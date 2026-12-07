import React, { useEffect, useState } from 'react';
import { createProductAdapter, detectHostProductDomain, type AccountSession } from '@research/sdk-adapter';
import type {
  AppError, ContentIndexEntryV1, SpaceManifestV1,
  SpaceRecordV1, SpaceUpdateSignalV1, UserByosStorageSettingsV1,
} from '@research/shared-types';
import {
  SocialHubController, type ConflictResolutionStrategy,
  type ManifestConflictState, type PendingChainSyncStateV1,
} from './services/hub-controller.js';
import { detectCanonicalHostEntryRedirect } from './services/multi-space-ops.js';
import { EMPTY_PENDING_SYNC } from './services/pending-chain-sync.js';
import { detectStandaloneSpaceTarget } from './services/space-mode.js';
import { I18nProvider, useI18n, type LocaleCode } from './i18n/index.js';
import { TopNavBar, type HubTab } from './components/TopNavBar.js';
import { PendingSyncBar } from './components/PendingSyncBar.js';
import { ManifestConflictModal } from './components/ManifestConflictModal.js';
import { WorkspaceBanners } from './components/WorkspaceBanners.js';
import { OnboardingPanel } from './components/OnboardingPanel.js';
import { StudioEditorPanel } from './components/StudioEditorPanel.js';
import { DiscoveryPlazaPanel } from './components/DiscoveryPlazaPanel.js';
import { CirclesPanel } from './components/CirclesPanel.js';
import { StandaloneSpaceView } from './components/StandaloneSpaceView.js';

const AppInner: React.FC<Pick<AppProps, 'controller'>> = ({ controller: providedController }) => {
  const { t, formatError } = useI18n();
  const [controller] = useState(() => providedController ?? new SocialHubController(createProductAdapter({ mode: 'auto', seedPeers: true })));
  const [standaloneTarget, setStandaloneTarget] = useState<string | null>(() =>
    detectStandaloneSpaceTarget()
  );
  const [activeTab, setActiveTab] = useState<HubTab>('discover');
  const [onboardingMode, setOnboardingMode] = useState<'subname' | 'standalone'>('subname');
  const [discoverFocusQuery, setDiscoverFocusQuery] = useState('');
  const [session, setSession] = useState<AccountSession | null>(null);
  const [connectError, setConnectError] = useState<AppError | null>(null);
  const [activeManifest, setActiveManifest] = useState<SpaceManifestV1 | null>(null);
  const [byosSettings, setByosSettings] = useState<UserByosStorageSettingsV1 | null>(null);
  const [chainManifestUri, setChainManifestUri] = useState<string | null>(null);
  const [pendingSync, setPendingSync] = useState<PendingChainSyncStateV1>(EMPTY_PENDING_SYNC);
  const [ownedSpaces, setOwnedSpaces] = useState<readonly SpaceRecordV1[]>([]);
  const [canonicalHostUrl, setCanonicalHostUrl] = useState<string | null>(null);
  const [restoredDotName, setRestoredDotName] = useState<string | null>(null);
  const [vaultRestoredDriver, setVaultRestoredDriver] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState<ContentIndexEntryV1 | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [recentGossip, setRecentGossip] = useState<SpaceUpdateSignalV1 | null>(null);
  const [manifestConflict, setManifestConflict] = useState<ManifestConflictState | null>(null);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [conflictErr, setConflictErr] = useState<string | null>(null);
  const [spaceSwitchError, setSpaceSwitchError] = useState<AppError | null>(null);
  const handleSpaceUpdated = (manifest: SpaceManifestV1) => {
    setActiveManifest(manifest);
    setRefreshVersion((v) => v + 1);
    void controller.getPendingChainSync().then((st) => {
      setPendingSync(st);
      if (st.lastSyncedManifestUri) setChainManifestUri(st.lastSyncedManifestUri);
    });
  };

  const hydrateAccountWorkspace = async () => {
    const synced = await controller.syncAccountContext();
    setActiveManifest(synced.manifest); setByosSettings(synced.byos);
    setChainManifestUri(synced.chainManifestUri); setPendingSync(synced.pendingSync);
    setOwnedSpaces(synced.ownedSpaces); setEditingEntry(null); setSpaceSwitchError(null);
    setRestoredDotName(synced.restoredFromChain && synced.manifest ? synced.manifest.dotName : null);
    setVaultRestoredDriver(synced.vaultRestoredFromManifest && synced.byos ? synced.byos.driverType : null);
    setManifestConflict(null);
    if (synced.manifest) {
      const account = controller.adapter.getCurrentAccount()?.address;
      void controller.checkRemoteManifestConflict().then((c) => {
        if (c && account === controller.adapter.getCurrentAccount()?.address) setManifestConflict(c);
      });
    }
  };

  const handleSwitchOwnedSpace = async (record: SpaceRecordV1) => {
    const res = await controller.switchOwnedSpace(record);
    setSpaceSwitchError(res.ok ? null : res.error);
    if (!res.ok) return false;
    setActiveManifest(res.value.manifest); setByosSettings(res.value.byos);
    setChainManifestUri(res.value.chainManifestUri); setPendingSync(res.value.pendingSync);
    setVaultRestoredDriver(res.value.vaultRestoredFromManifest && res.value.byos ? res.value.byos.driverType : null);
    setEditingEntry(null); setManifestConflict(null); setRefreshVersion((v) => v + 1);
    return true;
  };

  const handleResolveConflict = async (strategy: ConflictResolutionStrategy) => {
    if (!manifestConflict) return;
    setResolvingConflict(true);
    setConflictErr(null);
    const res = await controller.resolveRemoteManifestConflict(strategy, manifestConflict);
    setResolvingConflict(false);
    if (!res.ok) {
      setConflictErr(formatError(res.error));
      return;
    }
    setManifestConflict(null);
    setByosSettings(controller.getActiveByosSettings());
    handleSpaceUpdated(res.value.manifest);
  };

  const initHostWalletSession = async () => {
    setConnectError(null);
    const conn = await controller.adapter.connectAccount();
    if (conn.ok) {
      setSession(conn.value);
      await hydrateAccountWorkspace();
    } else {
      setSession(null);
      setActiveManifest(null);
      setByosSettings(null);
      setConnectError(conn.error);
    }
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      const hostDomain = await detectHostProductDomain();
      if (!active) return;
      const detected = detectStandaloneSpaceTarget(
        typeof globalThis.location !== 'undefined' ? globalThis.location.href : '',
        hostDomain
      );
      if (detected) {
        setStandaloneTarget(detected);
        return;
      }
      setCanonicalHostUrl(detectCanonicalHostEntryRedirect({ adapterMode: controller.adapter.mode, hostDomain, standaloneTarget: null }));
      await initHostWalletSession();
    })();

    const onHashChange = () => {
      const next = detectStandaloneSpaceTarget();
      if (next) setStandaloneTarget(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      active = false;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [controller]);

  useEffect(() => {
    if (standaloneTarget) return undefined;
    const sub = controller.adapter.statementStore.subscribe<SpaceUpdateSignalV1>(
      'discovery-feed',
      (signal) => {
        setRecentGossip(signal);
        setRefreshVersion((v) => v + 1);
      }
    );
    return () => sub.unsubscribe();
  }, [controller, standaloneTarget]);

  const handleUseDevAccount = async (preferredAddr?: string) => {
    setConnectError(null);
    const res = controller.adapter.connectDevTestAccount
      ? await controller.adapter.connectDevTestAccount(preferredAddr)
      : await controller.adapter.connectAccount(preferredAddr);
    if (res.ok) {
      setSession(res.value);
      await hydrateAccountWorkspace();
    } else {
      setConnectError(res.error);
    }
  };

  const handleSwitchAccount = async (addr: string) => {
    if (session?.isDevFallback && controller.adapter.connectDevTestAccount) {
      await handleUseDevAccount(addr);
      return;
    }
    const conn = await controller.adapter.connectAccount(addr);
    if (conn.ok) {
      setSession(conn.value);
      setConnectError(null);
      await hydrateAccountWorkspace();
    }
  };

  const handleTogglePoP = async () => {
    if (!session) return;
    const res = await controller.adapter.setPersonhoodVerified(!session.popVerified);
    if (res.ok) setSession(res.value);
  };

  const handleRefreshPoP = async () => {
    if (!session || !controller.adapter.refreshPersonhoodState) return;
    const res = await controller.adapter.refreshPersonhoodState();
    if (res.ok) setSession(res.value);
  };

  const handleExitStandalone = (focusDot?: string) => {
    try {
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState(null, '', window.location.pathname || '/');
      }
    } catch { /* sandboxed iframe may disallow replaceState */ }
    setDiscoverFocusQuery(focusDot ?? '');
    setActiveTab('discover');
    setStandaloneTarget(null);
    if (!session) void initHostWalletSession();
  };

  if (standaloneTarget) {
    return <StandaloneSpaceView adapter={controller.adapter} targetDot={standaloneTarget} onExitToHub={handleExitStandalone} />;
  }

  return (
    <div className="app-shell">
      <TopNavBar
        activeTab={activeTab} onSelectTab={setActiveTab}
        onQuickWrite={() => { setEditingEntry(null); setActiveTab('write'); }}
        hasActiveSpace={Boolean(activeManifest)} activeDotName={activeManifest?.dotName ?? null}
        adapterMode={controller.adapter.mode} session={session}
        onConnectHost={initHostWalletSession} onUseDevAccount={handleUseDevAccount}
        onSwitchAccount={handleSwitchAccount} onTogglePoP={handleTogglePoP} onRefreshPoP={handleRefreshPoP}
        ownedSpaces={ownedSpaces} onSwitchOwnedSpace={handleSwitchOwnedSpace}
      />

      <main className="page-container">
        <WorkspaceBanners
          hasSession={Boolean(session)} connectError={connectError} canonicalHostUrl={canonicalHostUrl}
          restoredDotName={restoredDotName} vaultRestoredDriver={vaultRestoredDriver} recentGossip={recentGossip}
          onTryDevAccount={() => void handleUseDevAccount()}
          onSwitchCanonicalHost={() => { if (canonicalHostUrl) void controller.adapter.navigateTo(canonicalHostUrl); }}
          onDismissCanonicalHost={() => setCanonicalHostUrl(null)}
          onDismissRestored={() => setRestoredDotName(null)}
          onDismissVaultRestored={() => setVaultRestoredDriver(null)}
          onDismissGossip={() => setRecentGossip(null)}
        />
        {spaceSwitchError && <div role="alert" className="alert-warn">{formatError(spaceSwitchError)}</div>}
        <PendingSyncBar
          controller={controller} activeManifest={activeManifest} pendingSync={pendingSync}
          onConflictDetected={(c) => { setConflictErr(null); setManifestConflict(c); }}
          onSynced={({ manifest, manifestUri, state }) => {
            setActiveManifest(manifest); setChainManifestUri(manifestUri);
            setPendingSync(state); setSpaceSwitchError(null); setRefreshVersion((v) => v + 1);
          }}
        />
        {manifestConflict && (
          <ManifestConflictModal
            conflict={manifestConflict} busy={resolvingConflict} errorText={conflictErr}
            onResolve={(s) => void handleResolveConflict(s)}
            onClose={() => setManifestConflict(null)}
          />
        )}

        {activeTab === 'discover' && (
          <DiscoveryPlazaPanel
            controller={controller} refreshVersion={refreshVersion} initialQuery={discoverFocusQuery}
            hasActiveSpace={Boolean(activeManifest)}
            onStartOnboarding={(mode) => { setOnboardingMode(mode); setActiveTab('space'); }}
            onOpenSpaceInApp={(dot) => setStandaloneTarget(dot)}
          />
        )}

        {activeTab === 'space' && (
          <OnboardingPanel
            controller={controller} activeManifest={activeManifest} byosSettings={byosSettings}
            chainManifestUri={chainManifestUri} ownedSpaces={ownedSpaces} initialCreateMode={onboardingMode}
            onByosChanged={setByosSettings} onSpaceUpdated={handleSpaceUpdated}
            onSwitchOwnedSpace={handleSwitchOwnedSpace}
            onEditItem={(entry) => { setEditingEntry(entry); setActiveTab('write'); }}
            onNavigateTab={(tab) => {
              if (tab === 'write') { setEditingEntry(null); void controller.syncEngine.clearEditorDraft('article'); }
              setActiveTab(tab);
            }}
            onOpenSpaceInApp={(dot) => setStandaloneTarget(dot)}
          />
        )}

        {activeTab === 'write' && (
          <StudioEditorPanel
            controller={controller} activeManifest={activeManifest} byosSettings={byosSettings}
            editingEntry={editingEntry} onSelectEditing={setEditingEntry} onClearEditing={() => setEditingEntry(null)}
            onSpaceUpdated={handleSpaceUpdated} onGoToSpace={() => setActiveTab('space')}
          />
        )}

        {activeTab === 'circles' && (
          <CirclesPanel controller={controller} activeManifest={activeManifest} onSpaceUpdated={handleSpaceUpdated} />
        )}
      </main>
    </div>
  );
};

export interface AppProps {
  readonly initialLocale?: LocaleCode;
  readonly controller?: SocialHubController;
}

export const App: React.FC<AppProps> = ({ initialLocale, ...props }) => (
  <I18nProvider {...(initialLocale ? { initialLocale } : {})}>
    <AppInner {...props} />
  </I18nProvider>
);
