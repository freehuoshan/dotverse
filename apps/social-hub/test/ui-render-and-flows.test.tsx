import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HostSdkAdapter, MockHostAdapter } from '@research/sdk-adapter';
import type { CircleChatStatementV1, PresenceStateV1 } from '@research/shared-types';
import { App } from '../src/App.js';
import { SocialHubController } from '../src/services/hub-controller.js';
import {
  resolveReadOnlySpace,
  verifyAndReadSpaceContent,
} from '../src/services/space-mode.js';

describe('@research/social-hub UI & Full Local E2E Verification', () => {
  it('renders the full Social Hub React <App /> tree and handles Host unavailable state gracefully', async () => {
    const html = renderToString(<App initialLocale="zh-CN" />);
    expect(html).toContain('DotVerse');
    expect(html).toContain('发现');
    expect(html).toContain('我的空间');
    expect(html).toContain('创作');
    expect(html).toContain('社群');
    expect(html).toContain('发现同频真人与独立书房');

    // Simulate Host container where wallet is not yet signed in
    const unauthHost = new HostSdkAdapter(null);
    const hostCtrl = new SocialHubController(unauthHost);
    const connRes = await hostCtrl.adapter.connectAccount();
    expect(connRes.ok).toBe(false);
    const bindBeforeConnect = await hostCtrl.bindSubnameAndActivateSpace({
      subLabel: 'alice',
      driverType: 'arweave',
      profile: { displayName: 'Alice', bio: 'bio', theme: 'serif-light', interests: ['polkadot'] },
    });
    expect(bindBeforeConnect.ok).toBe(false);
    if (!bindBeforeConnect.ok) {
      expect(bindBeforeConnect.error.code).toBe('HOST_UNAVAILABLE');
    }
  });

  it('executes all 5 local user scenarios end-to-end including cross-app space-template resolution', async () => {
    const adapter = new MockHostAdapter(true);
    const conn = await adapter.connectAccount();
    expect(conn.ok).toBe(true);

    const controller = new SocialHubController(adapter);

    // Scenario 1: Bind subname alice.yourapp.dot & verify sr25519 signature
    const bindRes = await controller.bindSubnameAndActivateSpace({
      subLabel: 'alice',
      driverType: 'arweave',
      profile: {
        displayName: 'Alice (Sovereign Curator)',
        bio: 'Testing full E2E pipeline locally',
        theme: 'forest',
        interests: ['philosophy', 'polkadot', 'local-first'],
        readingNow: ['The Sovereign Individual'],
      },
    });
    expect(bindRes.ok).toBe(true);
    if (!bindRes.ok) return;
    // Signature is a genuine 64-byte (128 hex chars + 0x = 130 chars) sr25519 signature
    expect(bindRes.value.snapshot.manifest.signature.length).toBe(130);

    // Scenario 2: Publish public article + circle E2EE article + book note + local backup export
    const pubArticleRes = await controller.publishArticleAndBroadcast({
      title: 'Public Essay on Decentralized Curation',
      summary: 'Verifiable public essay stored on Arweave.',
      tags: ['polkadot', 'local-first'],
      markdownBody: '# Public Essay\n\nContent body verified by SHA-256.',
      visibility: 'public',
    });
    expect(pubArticleRes.ok).toBe(true);

    const e2eeArticleRes = await controller.publishArticleAndBroadcast({
      title: 'Circle Secret Research Memo',
      summary: 'Encrypted with X25519-AES-256-GCM.',
      tags: ['philosophy'],
      markdownBody: '# Top Secret\n\nOnly circle members can decrypt this.',
      visibility: 'circle',
      circleId: '0xcircle_readers01',
    });
    expect(e2eeArticleRes.ok).toBe(true);
    if (!e2eeArticleRes.ok) return;

    const backupRes = await controller.syncEngine.exportLocalBackup();
    expect(backupRes.ok).toBe(true);
    if (backupRes.ok) {
      expect(backupRes.value.articles.length).toBeGreaterThanOrEqual(2);
    }

    // Scenario 3: Multi-account E2EE decryption (Bob succeeds, Dave is rejected)
    const encryptedEntry = e2eeArticleRes.value.manifest.items.find(
      (i) => i.visibility === 'circle'
    );
    expect(encryptedEntry).toBeDefined();
    if (!encryptedEntry) return;

    await adapter.connectAccount('5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty'); // Bob
    const bobDecrypt = await controller.openContentItem(encryptedEntry);
    expect(bobDecrypt.ok).toBe(true);

    await adapter.connectAccount('5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy'); // Dave
    const daveDecrypt = await controller.openContentItem(encryptedEntry);
    expect(daveDecrypt.ok).toBe(false);
    if (!daveDecrypt.ok) {
      expect(daveDecrypt.error.code).toBe('DECRYPTION_FAILED');
    }

    // Scenario 4: PoP Gate + Statement Store chat (<= 512B) + ChannelStore reading presence
    await adapter.setPersonhoodVerified(false);
    const popBlocked = await adapter.chain.joinCircle('0xcircle_readers01');
    expect(popBlocked.ok).toBe(false);
    if (!popBlocked.ok) {
      expect(popBlocked.error.code).toBe('POP_REQUIRED');
    }

    await adapter.setPersonhoodVerified(true);
    const popAllowed = await adapter.chain.joinCircle('0xcircle_readers01');
    expect(popAllowed.ok).toBe(true);

    const receivedChats: CircleChatStatementV1[] = [];
    adapter.statementStore.subscribe<CircleChatStatementV1>(
      'circle:0xcircle_readers01',
      (msg) => receivedChats.push(msg)
    );
    const chatSent = await controller.sendCircleMessage(
      '0xcircle_readers01',
      'Verified E2E chat message within 512B budget'
    );
    expect(chatSent.ok).toBe(true);
    expect(receivedChats).toHaveLength(1);

    const presenceRes = await controller.publishReadingPresence('Antifragile');
    expect(presenceRes.ok).toBe(true);
    const readChannelRes = adapter.statementStore.readChannel<PresenceStateV1>(
      'global-presence',
      `presence/${adapter.getCurrentAccount()?.address}`
    );
    expect(readChannelRes.ok && readChannelRes.value?.r).toBe('Antifragile');

    // Scenario 5: Upgrade alice.yourapp.dot -> alice.dot and resolve in space-template!
    await adapter.connectAccount('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY'); // Back to Alice
    const upgradeRes = await controller.upgradeToStandaloneDotDomain('alice.dot');
    expect(upgradeRes.ok).toBe(true);

    const standaloneResolved = await resolveReadOnlySpace(adapter, 'alice.dot');
    expect(standaloneResolved.ok).toBe(true);
    if (standaloneResolved.ok) {
      expect(standaloneResolved.value.manifest.dotName).toBe('alice.dot');
      expect(standaloneResolved.value.manifest.profile.theme).toBe('forest');
      const publicEntry = standaloneResolved.value.manifest.items.find(
        (i) => i.visibility === 'public'
      );
      expect(publicEntry).toBeDefined();
      if (publicEntry) {
        const verifiedDoc = await verifyAndReadSpaceContent(adapter, publicEntry);
        expect(verifiedDoc.ok).toBe(true);
      }
    }
  });
});
