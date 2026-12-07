import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockHostAdapter } from '@research/sdk-adapter';
import { I18nProvider } from '../src/i18n/index.js';
import { SocialHubController } from '../src/services/hub-controller.js';
import { hubDiagnostics } from '../src/services/diagnostics.js';
import { StorageSovereigntyCard } from '../src/components/StorageSovereigntyCard.js';

describe('Product-Grade Controller & UI Edge Cases (EC-07, EC-08, EC-09)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('EC-07: Discovery Plaza safely skips malformed/poisoned remote manifests without crashing and logs to FlightRecorder', async () => {
    const manifestUri = 'https://pub-demo.r2.dev/invalid-manifest.json';
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const controller = new SocialHubController(adapter);
    hubDiagnostics.clear();

    // Inject a poisoned SpaceRecord whose manifest JSON is missing `profile.interests`
    await adapter.chain.putContentBlob(
      manifestUri,
      JSON.stringify({ schemaVersion: 1, dotName: 'broken.dot', broken: true })
    );
    await controller.bindingService.bindSubnameSpace({
      parentDomain: 'yourapp.dot',
      subLabel: 'poisoned',
      manifestUri,
      interests: ['broken'],
    });

    const discRes = await controller.discoverSpaces({ requirePoP: false });
    expect(discRes.ok).toBe(true);
    if (!discRes.ok) return;
    expect(discRes.value.some((c) => c.manifest.dotName === 'broken.dot')).toBe(false);
    expect(hubDiagnostics.getEvents().some((e) => e.action === 'discover.skipInvalidManifest')).toBe(true);

    // EC-11: Negative TTL cache skips repeated fetches of broken/401 manifests on subsequent Discover refreshes
    const eventsBeforeSecondDiscover = hubDiagnostics.getEvents().filter((e) => e.action === 'discover.skipInvalidManifest').length;
    const discRes2 = await controller.discoverSpaces({ requirePoP: false });
    expect(discRes2.ok).toBe(true);
    const eventsAfterSecondDiscover = hubDiagnostics.getEvents().filter((e) => e.action === 'discover.skipInvalidManifest').length;
    expect(eventsAfterSecondDiscover).toBe(eventsBeforeSecondDiscover);
  });

  it('EC-08: Rapid same-millisecond publishes generate unique IDs without overwriting earlier items', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const controller = new SocialHubController(adapter);
    await controller.bindSubnameAndActivateSpace({
      subLabel: 'rapidtest',
      driverType: 'r2',
      profile: { displayName: 'Rapid', bio: 'Rapid test', theme: 'serif-light', interests: ['qa'] },
    });

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1764500000000);
    try {
      const p1 = await controller.publishShortPostAndBroadcast({
        bodyMarkdown: 'Post A', mediaItems: [], tags: ['a'], visibility: 'public',
      });
      const p2 = await controller.publishShortPostAndBroadcast({
        bodyMarkdown: 'Post B', mediaItems: [], tags: ['b'], visibility: 'public',
      });
      const v1 = await controller.publishVideoPostAndBroadcast({
        title: 'Vid A', descriptionMarkdown: '', videoUri: 'https://youtu.be/111', orientation: 'landscape', tags: ['v'], visibility: 'public',
      });
      const v2 = await controller.publishVideoPostAndBroadcast({
        title: 'Vid B', descriptionMarkdown: '', videoUri: 'https://youtu.be/222', orientation: 'portrait', tags: ['v'], visibility: 'public',
      });
      expect(p1.ok && p2.ok && v1.ok && v2.ok).toBe(true);
    } finally {
      nowSpy.mockRestore();
    }

    const mRes = await controller.syncEngine.getLocalManifest();
    expect(mRes.ok && mRes.value?.items.length).toBe(4);
    const ids = new Set(mRes.ok && mRes.value ? mRes.value.items.map((i) => i.id) : []);
    expect(ids.size).toBe(4);
  });

  it('EC-03 & EC-09: StorageSovereigntyCard warns when switching storage without migrating and exposes redacted __DOTVERSE_DIAG__', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const controller = new SocialHubController(adapter);
    await controller.bindSubnameAndActivateSpace({
      subLabel: 'legacywarn',
      driverType: 'r2',
      profile: { displayName: 'Legacy', bio: 'bio', theme: 'serif-light', interests: ['r2'] },
    });
    await controller.publishArticleAndBroadcast({
      title: 'Stored on Demo R2',
      summary: 'Old',
      tags: ['old'],
      markdownBody: 'Body on old storage',
      visibility: 'public',
    });

    // Switch to a brand-new R2 bucket WITHOUT migrating
    const nextByos = {
      driverType: 'r2' as const,
      mode: 'byos' as const,
      publicGatewayPrefix: 'https://pub-brandnew-bucket.r2.dev/',
      uploadEndpoint: 'https://acct123.r2.cloudflarestorage.com/new-bucket',
      r2AuthMode: 's3' as const,
      r2AccessKeyId: 'ak_secret_test',
      r2SecretAccessKey: 'sk_super_secret_should_never_leak',
      updatedAt: Date.now(),
    };
    const upload = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    expect(await controller.configureByosStorage(nextByos)).toMatchObject({ ok: true });
    expect(upload).toHaveBeenCalledWith(expect.stringContaining(`${nextByos.uploadEndpoint}/`), expect.objectContaining({ method: 'PUT' }));
    const mRes = await controller.syncEngine.getLocalManifest();
    expect(mRes.ok && mRes.value?.storageConfig.publicGatewayPrefix).toBe(nextByos.publicGatewayPrefix);

    const cardEl = React.createElement(StorageSovereigntyCard, {
      controller,
      activeManifest: mRes.ok ? mRes.value : null,
      byosSettings: nextByos,
      chainManifestUri: null,
      onByosChanged: () => undefined,
      onSpaceUpdated: () => undefined,
    });
    const html = renderToString(
      React.createElement(I18nProvider, { initialLocale: 'zh-CN', children: cardEl })
    );
    expect(html).toContain('legacy-storage-warning');
    expect(html).toContain('pub-demo.r2.dev');

    const diag = (globalThis as unknown as { __DOTVERSE_DIAG__?: { exportSnapshot: () => unknown } }).__DOTVERSE_DIAG__;
    expect(diag).toBeDefined();
    const dumped = JSON.stringify(diag!.exportSnapshot());
    expect(dumped).toContain('storage.configure');
    expect(dumped).not.toContain('sk_super_secret_should_never_leak');
  });
});
