import { describe, expect, it, vi } from 'vitest';
import { MockHostAdapter } from '@research/sdk-adapter';
import { SocialHubController } from '../src/services/hub-controller.js';

describe('V2.0 Phase 2A Discover Deferred Origin Permission (VF-17 / VAT-02)', () => {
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
});
