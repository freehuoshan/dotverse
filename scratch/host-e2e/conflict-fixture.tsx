import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MockHostAdapter, createProductAdapter } from '@research/sdk-adapter';
import { appErr } from '@research/shared-types';
import { PendingSyncBar } from '../../apps/social-hub/src/components/PendingSyncBar.js';
import { ManifestConflictModal } from '../../apps/social-hub/src/components/ManifestConflictModal.js';
import { MySpaceHeroCard } from '../../apps/social-hub/src/components/MySpaceHeroCard.js';
import { DiscoveryPlazaPanel } from '../../apps/social-hub/src/components/DiscoveryPlazaPanel.js';
import { I18nProvider } from '../../apps/social-hub/src/i18n/index.js';
import { App } from '../../apps/social-hub/src/App.js';
import { SocialHubController, type ManifestConflictState } from '../../apps/social-hub/src/services/hub-controller.js';
import '../../apps/social-hub/src/styles-tokens.css';
import '../../apps/social-hub/src/styles.css';
import '../../apps/social-hub/src/styles-space.css';
import '../../apps/social-hub/src/styles-workspace.css';

const hostAdapter = createProductAdapter({ mode: 'host' });

async function seedConflict() {
  const chainFixture = new MockHostAdapter(false);
  await chainFixture.connectAccount();
  const controller = new SocialHubController(chainFixture);
  const bound = await controller.bindSubnameAndActivateSpace({
    subLabel: 'conflict-acceptance',
    driverType: 'r2',
    profile: { displayName: 'Alice', bio: '', theme: 'serif-light', interests: [] },
  });
  if (!bound.ok) throw new Error(bound.error.message);
  const post = await controller.publishShortPostAndBroadcast({
    bodyMarkdown: 'Device A post', mediaItems: [], tags: [], visibility: 'public',
  });
  if (!post.ok) throw new Error(post.error.message);

  const { dotNode, dotName, interestsBloom } = bound.value.record;
  const remote = await controller.syncEngine.getStorageDriver().putJson(`${dotName}/space-manifest.json`, {
    ...post.value.manifest,
    manifestSeq: 5,
    items: [{ ...post.value.manifest.items[0], id: 'post_from_device_b', title: 'Device B post' }],
  });
  if (!remote.ok) throw new Error(remote.error.message);
  const moved = await chainFixture.chain.updateSpacePointer({ dotNode, dotName, interestsBloom, manifestUri: remote.value.uri });
  if (!moved.ok) throw new Error(moved.error.message);
  return { controller, manifest: post.value.manifest, pending: await controller.getPendingChainSync() };
}

type Seed = Awaited<ReturnType<typeof seedConflict>>;

function ConflictFixture({ controller, manifest, pending }: Seed) {
  const [active, setActive] = useState(manifest);
  const [sync, setSync] = useState(pending);
  const [conflict, setConflict] = useState<ManifestConflictState | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorText, setError] = useState<string | null>(null);
  return (
    <I18nProvider initialLocale="zh-CN">
      <button type="button" onClick={() => void hostAdapter.navigateTo('polkadot://app.conflict-acceptance.dotversehub30.dot/')}>
        打开独立书房
      </button>
      <PendingSyncBar
        activeManifest={active} pendingSync={sync} controller={controller}
        onConflictDetected={setConflict}
        onSynced={(receipt) => { setActive(receipt.manifest); setSync(receipt.state); }}
      />
      <ul aria-label="已保存内容">
        {active.items.map((entry) => <li key={entry.id}>{entry.title}</li>)}
      </ul>
      {conflict && (
        <ManifestConflictModal
          conflict={conflict} busy={busy} errorText={errorText}
          onClose={() => setConflict(null)}
          onResolve={async (strategy) => {
            setBusy(true);
            const resolved = await controller.resolveRemoteManifestConflict(strategy, conflict);
            setBusy(false);
            if (!resolved.ok) {
              setError(resolved.error.message);
              return;
            }
            setActive(resolved.value.manifest);
            setSync(await controller.getPendingChainSync());
            setConflict(null);
          }}
        />
      )}
    </I18nProvider>
  );
}

const root = createRoot(document.getElementById('root')!);
async function renderSwitchFixture(offlineCircles: boolean) {
  const adapter = new MockHostAdapter(offlineCircles);
  await adapter.connectAccount();
  const controller = new SocialHubController(adapter);
  for (const subLabel of ['otherroom', 'activeroom']) {
    const bound = await controller.bindSubnameAndActivateSpace({
      subLabel, driverType: 'r2', profile: { displayName: subLabel, bio: '', theme: 'serif-light', interests: [] },
    });
    if (!bound.ok) throw new Error(bound.error.message);
  }
  const post = await controller.publishShortPostAndBroadcast({
    bodyMarkdown: 'Pending workspace post', mediaItems: [], tags: [], visibility: 'public',
  });
  if (!post.ok) throw new Error(post.error.message);
  if (offlineCircles) {
    const read = adapter.chain.listCircles.bind(adapter.chain);
    let failures = 3;
    adapter.chain.listCircles = () => failures-- > 0
      ? Promise.resolve(appErr('HOST_UNAVAILABLE', 'QA fixture: circle directory unavailable'))
      : read();
  }
  root.render(<App controller={controller} initialLocale="zh-CN" />);
}

async function renderFixture() {
  const query = new URLSearchParams(location.search);
  if (query.has('switch-space')) return renderSwitchFixture(query.has('offline-circles'));
  const seed = await seedConflict();
  if (query.has('pocket')) {
    // Chain data is a fixture. Staging the face and navigation go through the real WASM host.
    Object.defineProperty(seed.controller.adapter, 'mode', { value: 'host' });
    root.render(<I18nProvider initialLocale="en"><MySpaceHeroCard controller={seed.controller} manifest={seed.manifest}
      editingProfile={false} showUpgrade={false} onToggleEdit={() => undefined} onToggleUpgrade={() => undefined}
      onNavigateTab={() => undefined} onOpenInHost={async () => undefined}
      onOpenInApp={() => undefined} onCopyUrl={async () => undefined} /></I18nProvider>);
    return;
  }
  if (!query.has('discover')) {
    root.render(<ConflictFixture {...seed} />);
    return;
  }
  const manifestUri = 'https://example.com/dotverse-host-test/space-manifest.json';
  const adapter = seed.controller.adapter;
  adapter.ensureRemoteOrigin = (uri) => hostAdapter.ensureRemoteOrigin!(uri);
  const custom = await seed.controller.bindingService.bindSubnameSpace({
    parentDomain: 'dotversehub30.dot', subLabel: 'custom-domain', manifestUri, interests: ['books'],
  });
  if (!custom.ok) throw new Error(custom.error.message);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    if (input !== manifestUri) return realFetch(input, init);
    return Promise.resolve(Response.json({
      ...seed.manifest,
      dotName: custom.value.dotName,
      profile: { ...seed.manifest.profile, displayName: 'Custom domain loaded' },
      storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://example.com/dotverse-host-test/' },
      items: seed.manifest.items.map((item) => ({
        ...item,
        contentUri: `https://example.com/dotverse-host-test/posts/${item.id}.json`,
      })),
    }));
  };
  root.render(
    <I18nProvider initialLocale="zh-CN">
      <DiscoveryPlazaPanel controller={seed.controller} refreshVersion={0} onOpenSpaceInApp={() => undefined} />
    </I18nProvider>
  );
}
void renderFixture().catch((error) => {
  root.render(<output role="alert">{String(error)}</output>);
});
