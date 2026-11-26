import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockHostAdapter, clearGrantedRemoteOriginsCache } from '@research/sdk-adapter';
import { MarkdownRenderer } from '../src/components/MarkdownRenderer.js';
import { SocialHubController } from '../src/services/hub-controller.js';
import { clearDiscoveryManifestCaches } from '../src/services/discovery-matcher.js';

describe('V2.0 Phase 2A Discover Deferred Origin Permission (VF-17 / VAT-02)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearGrantedRemoteOriginsCache();
    clearDiscoveryManifestCaches();
  });
  it('returns custom-domain spaces as deferred cards with ZERO permission prompts during Discover batch load', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const permSpy = vi.spyOn(adapter, 'ensureRemoteOrigin');
    const controller = new SocialHubController(adapter);

    // Register a space on a custom non-whitelisted HTTPS domain
    await controller.bindingService.bindSubnameSpace({
      parentDomain: 'yourapp.dot',
      subLabel: 'customhost',
      manifestUri: 'https://media.alice-sovereign.org/space-manifest.json',
      interests: ['books'],
    });
    // Also register a malicious SSRF loopback URI -> must be silently skipped
    await controller.bindingService.bindSubnameSpace({
      parentDomain: 'yourapp.dot',
      subLabel: 'evilssrf',
      manifestUri: 'https://127.0.0.1/admin/manifest.json',
      interests: ['evil'],
    });

    const discRes = await controller.discoverSpaces({ requirePoP: false });
    expect(discRes.ok).toBe(true);
    if (!discRes.ok) return;

    // ZERO runtime permission popups triggered during Discover batch load!
    expect(permSpy).toHaveBeenCalledTimes(0);

    // SSRF space was dropped completely
    expect(discRes.value.some((c) => c.record.dotName.includes('evilssrf'))).toBe(false);

    // Custom HTTPS domain appears as a clean deferred card awaiting explicit user click
    const customCard = discRes.value.find((c) => c.record.dotName.includes('customhost'));
    expect(customCard).toBeTruthy();
    expect(customCard?.requiresOriginPermission).toBe(true);
    expect(customCard?.remoteOriginHost).toBe('media.alice-sovereign.org');
  });

  it('loads and validates a custom-domain manifest after explicit permission grant without static whitelist rejection', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const controller = new SocialHubController(adapter);

    const customManifest = {
      schemaVersion: 1 as const,
      dotName: 'alicecustom.dotversehub30.dot',
      ownerAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      personhoodVerified: true,
      profile: {
        displayName: 'Alice Custom',
        bio: 'Hosted on my own custom R2 domain',
        theme: 'serif-light' as const,
        interests: ['books', 'sovereignty'],
      },
      storageConfig: {
        primaryDriver: 'r2' as const,
        publicGatewayPrefix: 'https://media.alice-sovereign.org/',
      },
      items: [
        {
          id: 'post_custom_1',
          type: 'post' as const,
          title: 'Hello from custom domain',
          summary: 'Served via ADR-006 dynamic origin',
          tags: ['sovereignty'],
          contentHash: 'sha256:0x1234',
          contentUri: 'https://media.alice-sovereign.org/posts/post_custom_1.json',
          visibility: 'public' as const,
          createdAt: 1764000000000,
          updatedAt: 1764000000000,
        },
      ],
      circles: [],
      updatedAt: 1764000000000,
      signature: '0x00',
    };

    await controller.bindingService.bindSubnameSpace({
      parentDomain: 'yourapp.dot',
      subLabel: 'alicecustom',
      manifestUri: 'https://media.alice-sovereign.org/space-manifest.json',
      interests: ['books', 'sovereignty'],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        if (String(input) === 'https://media.alice-sovereign.org/space-manifest.json') {
          return new Response(JSON.stringify(customManifest), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('Not Found', { status: 404 });
      })
    );

    const authRes = await controller.adapter.ensureRemoteOrigin?.(
      'https://media.alice-sovereign.org/space-manifest.json'
    );
    expect(authRes?.ok).toBe(true);

    const discRes = await controller.discoverSpaces({ requirePoP: false });
    expect(discRes.ok).toBe(true);
    if (discRes.ok) {
      const loaded = discRes.value.find((c) => c.manifest.dotName === 'alicecustom.dotversehub30.dot');
      expect(loaded).toBeTruthy();
      expect(loaded?.requiresOriginPermission).toBeFalsy();
      expect(loaded?.manifest.storageConfig.publicGatewayPrefix).toBe('https://media.alice-sovereign.org/');
      expect(loaded?.manifest.items[0]?.contentUri).toBe(
        'https://media.alice-sovereign.org/posts/post_custom_1.json'
      );
    }

    // MarkdownRenderer renders images/links on the granted custom domain, while still neutralizing ungranted domains & XSS
    const mdHtml = renderToStaticMarkup(
      React.createElement(MarkdownRenderer, {
        content: [
          '![pic](https://media.alice-sovereign.org/media/pic.png)',
          '[phish](https://evil-ungranted.example.com/x)',
          '![ssrf](https://127.0.0.1/secret.png)',
        ].join('\n\n'),
      })
    );
    expect(mdHtml).toContain('src="https://media.alice-sovereign.org/media/pic.png"');
    expect(mdHtml).not.toContain('href="https://evil-ungranted.example.com');
    expect(mdHtml).not.toContain('src="https://127.0.0.1');
  });
});
