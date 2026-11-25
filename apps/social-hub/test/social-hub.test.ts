import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_EXTERNAL_GATEWAY_PATTERNS,
  verifySpaceManifestSignature,
} from '@research/shared-types';
import { MockHostAdapter, buildSpaceUrls } from '@research/sdk-adapter';
import {
  buildAgentDiscoveryFeed,
  loadFollowingDots,
  toggleFollowDot,
} from '../src/services/discovery-matcher.js';
import { SocialHubController } from '../src/services/hub-controller.js';
import { detectStandaloneSpaceTarget } from '../src/services/space-mode.js';

describe('@research/social-hub', () => {
  it('verifies product.manifest.json ExternalRequest whitelist matches shared-types', () => {
    const raw = readFileSync(
      resolve(import.meta.dirname, '../product.manifest.json'),
      'utf8'
    );
    const manifest = JSON.parse(raw) as {
      productId: string;
      permissions: { ChainSubmit: boolean; ExternalRequest: string[] };
    };
    expect(manifest.productId).toBe('dotversehub30.dot');
    expect(manifest.permissions.ChainSubmit).toBe(true);
    expect(manifest.permissions.ExternalRequest).toEqual([
      ...ALLOWED_EXTERNAL_GATEWAY_PATTERNS,
    ]);
  });

  it('runs complete onboarding -> public & circle E2EE publishing -> multi-user decryption -> AI discovery -> circle chat -> .dot upgrade flow', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount(); // Connects as Alice
    const controller = new SocialHubController(adapter);

    // 1. Bind subname alice.yourapp.dot
    const bindRes = await controller.bindSubnameAndActivateSpace({
      subLabel: 'alice',
      driverType: 'arweave',
      profile: {
        displayName: 'Alice',
        bio: 'Curating cognitive science and Polkadot architecture',
        theme: 'serif-light',
        interests: ['philosophy', 'cognitive-science', 'polkadot'],
        readingNow: ['Thinking, Fast and Slow'],
      },
    });
    expect(bindRes.ok).toBe(true);

    // 2. Publish a circle-encrypted E2EE article
    const secretMarkdown = '# Circle Only Secret\n\nVerified X25519-AES-256-GCM payload.';
    const artRes = await controller.publishArticleAndBroadcast({
      title: 'Private Circle Seminar Notes',
      summary: 'Encrypted seminar notes for verified circle members.',
      tags: ['polkadot', 'philosophy'],
      markdownBody: secretMarkdown,
      visibility: 'circle',
      circleId: '0xcircle_readers01',
    });
    expect(artRes.ok).toBe(true);
    if (!artRes.ok) return;

    const circleEntry = artRes.value.manifest.items[0];
    expect(circleEntry).toBeDefined();
    if (!circleEntry) return;

    // 3. Switch to Bob (authorized circle member) -> can decrypt and read
    await adapter.connectAccount('5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty');
    const bobRead = await controller.openContentItem(circleEntry);
    expect(bobRead.ok).toBe(true);
    if (bobRead.ok && 'markdownBody' in bobRead.value) {
      expect(bobRead.value.markdownBody).toBe(secretMarkdown);
    }

    // 4. Switch to Dave (outsider not in circle) -> rejected with DECRYPTION_FAILED
    await adapter.connectAccount('5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy');
    const daveRead = await controller.openContentItem(circleEntry);
    expect(daveRead.ok).toBe(false);
    if (!daveRead.ok) {
      expect(daveRead.error.code).toBe('DECRYPTION_FAILED');
    }

    // Switch back to Alice
    await adapter.connectAccount('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY');

    // 5. Publish book note
    const bookRes = await controller.publishBookNoteAndBroadcast({
      bookTitle: 'Thinking, Fast and Slow',
      bookAuthor: 'Daniel Kahneman',
      bookIdentifier: 'ISBN:9780374533557',
      rating: 5,
      quoteHighlight: 'WYSIATI',
      markdownReview: 'Essential reading.',
      tags: ['cognitive-science', 'philosophy'],
    });
    expect(bookRes.ok).toBe(true);

    // 6. Discover verified human spaces (Alice + seeded Linus & Sara)
    const discRes = await controller.discoverSpaces({
      requirePoP: true,
      desiredTags: ['philosophy', 'polkadot'],
    });
    expect(discRes.ok).toBe(true);
    if (discRes.ok) {
      expect(discRes.value.length).toBeGreaterThanOrEqual(3);
    }

    // 7. Send real-time circle chat message over Statement Store
    const chatRes = await controller.sendCircleMessage(
      '0xcircle_readers01',
      'Hello fellow verified readers!'
    );
    expect(chatRes.ok).toBe(true);

    // 8. Upgrade from alice.yourapp.dot to standalone alice.dot
    const upgRes = await controller.upgradeToStandaloneDotDomain('alice.dot');
    expect(upgRes.ok).toBe(true);
    if (upgRes.ok) {
      expect(upgRes.value.dotName).toBe('alice.dot');
    }
  });

  it('routes subname and standalone .dot spaces under the single canonical domain dotversehub30.dot', () => {
    expect(detectStandaloneSpaceTarget('https://dotversehub30.dev-dot.li/', 'dotversehub30.dot')).toBeNull();
    expect(
      detectStandaloneSpaceTarget(
        'https://dotversehub30.dev-dot.li/?space=linus.dotversehub30.dot',
        'dotversehub30.dot'
      )
    ).toBe('linus.dotversehub30.dot');
    expect(
      detectStandaloneSpaceTarget(
        'https://dotversehub30.dev-dot.li/#sara.dotversehub30.dot',
        'dotversehub30.dot'
      )
    ).toBe('sara.dotversehub30.dot');
    expect(
      detectStandaloneSpaceTarget('https://dotversedesk51.app.dev-dot.li/', 'dotversedesk51.dot')
    ).toBe('dotversedesk51.dot');

    const subUrls = buildSpaceUrls('linus.dotversehub30.dot');
    expect(subUrls.hostDotUrl).toBe('https://dotversehub30.dot/?space=linus.dotversehub30.dot');
    expect(subUrls.webGatewayUrl).toBe('https://dotversehub30.dev-dot.li/#linus.dotversehub30.dot');

    const topUrls = buildSpaceUrls('dotversedesk51.dot');
    expect(topUrls.hostDotUrl).toBe('https://dotversedesk51.dot/');
    expect(topUrls.webGatewayUrl).toBe('https://dotversedesk51.dev-dot.li');
  });

  it('auto-restores existing on-chain space on a fresh device and supports edit/delete sync', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount(); // Alice
    const ctrl1 = new SocialHubController(adapter);
    await ctrl1.bindSubnameAndActivateSpace({
      subLabel: 'alice-restore',
      driverType: 'r2',
      profile: { displayName: 'Alice Restore', bio: 'Cross-device test', theme: 'serif-light', interests: ['polkadot'] },
    });
    const pubRes = await ctrl1.publishArticleAndBroadcast({
      title: 'Original Draft Title',
      summary: 'Before edit',
      tags: ['polkadot'],
      markdownBody: '# Hello',
      visibility: 'public',
    });
    expect(pubRes.ok).toBe(true);
    if (!pubRes.ok) return;
    const artId = pubRes.value.manifest.items[0]!.id;

    // Edit in-place (still 0 chain tx, accumulates pendingCount)
    const editRes = await ctrl1.publishArticleAndBroadcast({
      existingId: artId,
      title: 'Edited Final Title',
      summary: 'After edit',
      tags: ['polkadot'],
      markdownBody: '# Hello Edited',
      visibility: 'public',
    });
    expect(editRes.ok).toBe(true);
    if (editRes.ok) {
      expect(editRes.value.manifest.items).toHaveLength(1);
      expect(editRes.value.manifest.items[0]?.title).toBe('Edited Final Title');
    }

    const pendingBefore = await ctrl1.getPendingChainSync();
    expect(pendingBefore.pendingCount).toBe(2);

    // One-click chain sync pushes all batched changes in 1 transaction
    const syncRes = await ctrl1.syncPendingChangesToChain();
    expect(syncRes.ok).toBe(true);
    if (syncRes.ok) {
      expect(syncRes.value.syncedCount).toBe(2);
      expect(syncRes.value.state.pendingCount).toBe(0);
    }

    // Clear Alice's local manifest to simulate fresh device login -> syncAccountContext auto-restores!
    const addr = adapter.getCurrentAccount()!.address;
    await adapter.localKv.remove(`acct:${addr}:manifest`);
    const ctrl2 = new SocialHubController(adapter);
    const restored = await ctrl2.syncAccountContext();
    expect(restored.restoredFromChain).toBe(true);
    expect(restored.manifest?.dotName).toBe('alice-restore.yourapp.dot');
    expect(restored.manifest?.items[0]?.title).toBe('Edited Final Title');

    // Delete item locally (0 chain tx) then one-click sync
    const delRes = await ctrl2.deleteItemAndSyncChain(artId);
    expect(delRes.ok).toBe(true);
    if (delRes.ok) {
      expect(delRes.value.manifest.items).toHaveLength(0);
    }
    const delPending = await ctrl2.getPendingChainSync();
    expect(delPending.pendingCount).toBe(1);
    const syncDelRes = await ctrl2.syncPendingChangesToChain();
    expect(syncDelRes.ok).toBe(true);
  });

  it('supports M3 batch Markdown/Obsidian import, book_list, media_post, private self-E2EE, manifest signature verification, redirectTo, following & Agent feed, and Polkadot Pocket card validation (F-06/F-12/F-15/F-18/F-21/F-25)', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount(); // Alice
    const ctrl = new SocialHubController(adapter);

    await ctrl.bindSubnameAndActivateSpace({
      subLabel: 'alice-m3',
      driverType: 'r2',
      profile: {
        displayName: 'Alice M3 Curator',
        bio: 'Obsidian sovereignty and Polkadot Pocket cards',
        theme: 'serif-light',
        interests: ['obsidian', 'polkadot'],
      },
    });

    // F-12: Batch import 2 Obsidian Markdown notes with YAML frontmatter
    const batchRes = await ctrl.batchImportMarkdownNotes([
      {
        fileName: '01-sovereignty.md',
        rawMarkdown: '---\ntitle: 数据主权第一性原理\ntags: [sovereignty, r2]\n---\n# 数据主权\n\n用户 100% 掌控个人数据。',
      },
      {
        fileName: '02-polkadot-dotns.md',
        rawMarkdown: '# DotNS 独立书房\n\n绑定个人 .dot 域名与轻指针目录 #polkadot #dotns',
      },
    ]);
    expect(batchRes.ok).toBe(true);
    if (!batchRes.ok) return;
    expect(batchRes.value.importedCount).toBe(2);

    // F-12: Publish BookListDocumentV1 (book_list)
    const listRes = await ctrl.publishBookListAndBroadcast({
      title: '2026 主权必读书单',
      description: '精选书目',
      books: [
        { title: 'The Sovereign Individual', author: 'Davidson', status: 'completed' },
        { title: 'Thinking, Fast and Slow', author: 'Kahneman', status: 'reading' },
      ],
      tags: ['books', 'sovereignty'],
      visibility: 'public',
    });
    expect(listRes.ok).toBe(true);

    // F-12: Publish MediaPostDocumentV1 (media_post) with private (self-only E2EE) visibility
    const mediaRes = await ctrl.publishMediaPostAndBroadcast({
      title: '私密手稿日志',
      captionMarkdown: '仅作者本人私钥可解密的图文手稿。',
      mediaItems: [],
      tags: ['private-diary'],
      visibility: 'private',
    });
    expect(mediaRes.ok).toBe(true);
    if (!mediaRes.ok) return;

    const privateEntry = mediaRes.value.manifest.items.find((i) => i.visibility === 'private');
    expect(privateEntry).toBeDefined();
    if (!privateEntry) return;

    // Author (Alice) can decrypt her own private media_post
    const aliceRead = await ctrl.openContentItem(privateEntry);
    expect(aliceRead.ok).toBe(true);

    // Circle member (Bob) CANNOT decrypt Alice's private media_post
    await adapter.connectAccount('5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty');
    const bobReadPrivate = await ctrl.openContentItem(privateEntry);
    expect(bobReadPrivate.ok).toBe(false);

    // Switch back to Alice
    await adapter.connectAccount('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY');

    // F-15: Sync circle membership & verify manifest signature
    const syncCircleRes = await ctrl.syncCircleMembership({
      circleId: '0xcircle_readers01',
      name: '深度共读会',
      role: 'owner',
      joinedAt: Date.now(),
    });
    expect(syncCircleRes.ok).toBe(true);
    if (syncCircleRes.ok && syncCircleRes.value) {
      expect(syncCircleRes.value.manifest.circles).toHaveLength(1);
      expect(verifySpaceManifestSignature(syncCircleRes.value.manifest).ok).toBe(true);
      expect(
        verifySpaceManifestSignature({ ...syncCircleRes.value.manifest, signature: '0xdeadbeef' }).ok
      ).toBe(false);
    }

    // F-06: Stamp redirectTo target
    const redirRes = await ctrl.setSpaceRedirectTarget('alicem3top90.dot');
    expect(redirRes.ok).toBe(true);
    if (redirRes.ok) {
      expect(redirRes.value.manifest.redirectTo).toBe('alicem3top90.dot');
    }

    // F-18 & F-21: Following toggle & Standardized AI Agent Discovery Feed
    const followed1 = await toggleFollowDot(adapter, 'linus.dotversehub30.dot');
    expect(followed1).toContain('linus.dotversehub30.dot');
    expect(await loadFollowingDots(adapter)).toContain('linus.dotversehub30.dot');

    const disc = await ctrl.discoverSpaces({ requirePoP: true });
    expect(disc.ok).toBe(true);
    if (disc.ok) {
      const feed = buildAgentDiscoveryFeed(disc.value, ['polkadot']);
      expect(feed.schemaVersion).toBe(1);
      expect(feed.totalVerifiedSpaces).toBeGreaterThanOrEqual(2);
      expect(feed.spaces[0]?.manifestSignatureValid).toBe(true);
    }

    // F-25: Build & validate Polkadot App Pocket Knowledge Card face against androidLimits
    const pocketRes = await ctrl.syncPocketCard();
    expect(pocketRes.ok).toBe(true);
    if (pocketRes.ok) {
      expect(pocketRes.value.valid).toBe(true);
      expect(pocketRes.value.errorCount).toBe(0);
      expect(pocketRes.value.warningCount).toBe(0);
    }
  });
});
