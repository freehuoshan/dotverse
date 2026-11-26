import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MockHostAdapter, verifyManifestV2 } from '@research/sdk-adapter';
import type { SpaceManifestV1 } from '@research/shared-types';
import { SocialHubController } from '../src/services/hub-controller.js';
import { ManifestConflictModal } from '../src/components/ManifestConflictModal.js';

describe('V2.0 Multi-Device Conflict Detection & Resolution UI (ADR-009 / VF-22 / VAT-08)', () => {
  it('detects remote seq conflict on sync, renders ManifestConflictModal, and losslessly merges both devices', async () => {
    const adapter = new MockHostAdapter(false);
    await adapter.connectAccount();
    const ctrl = new SocialHubController(adapter);

    const bound = await ctrl.bindSubnameAndActivateSpace({
      subLabel: 'conflict-demo',
      driverType: 'r2',
      profile: { displayName: 'Alice', bio: 'Multi-device writer', theme: 'serif-light', interests: ['rust', 'books'] },
    });
    expect(bound.ok).toBe(true);
    if (!bound.ok) return;

    // Device A publishes a local short post (seq 2, pending sync)
    const postA = await ctrl.publishShortPostAndBroadcast({
      bodyMarkdown: 'Post written on Device A',
      mediaItems: [],
      tags: ['dev-a'],
      visibility: 'public',
    });
    expect(postA.ok).toBe(true);
    if (!postA.ok) return;

    // Device B publishes independently and moves the shared registry pointer to a different object.
    const remoteFromB: SpaceManifestV1 = {
      ...postA.value.manifest,
      manifestSeq: 5,
      items: [
        {
          id: 'post_from_device_b',
          type: 'post',
          title: 'Note written on Device B',
          summary: 'From laptop B',
          tags: ['dev-b'],
          contentHash: '0x' + 'b'.repeat(64),
          contentUri: 'https://pub-demo.r2.dev/posts/device-b.json',
          visibility: 'public',
          createdAt: Date.now() + 10,
          updatedAt: Date.now() + 10,
        },
      ],
      updatedAt: Date.now() + 10,
    };
    const deviceB = await ctrl.syncEngine
      .getStorageDriver()
      .putJson(`${remoteFromB.dotName}/space-manifest.json`, remoteFromB);
    if (!deviceB.ok) throw new Error(deviceB.error.message);
    const remoteManifestUri = deviceB.value.uri;
    expect(remoteManifestUri).not.toBe(bound.value.snapshot.manifestUri);
    const { dotNode, dotName, interestsBloom } = bound.value.record;
    expect((await adapter.chain.updateSpacePointer({ dotNode, dotName, interestsBloom, manifestUri: remoteManifestUri })).ok).toBe(true);
    const beforeSync = await ctrl.getPendingChainSync();
    expect(beforeSync.lastSyncedManifestUri).toBe(bound.value.snapshot.manifestUri);

    // 1. Workspace conflict probe detects remoteSeq=5 > localSeq=2
    const detected = await ctrl.checkRemoteManifestConflict();
    expect(detected).not.toBeNull();
    expect(detected?.localSeq).toBe(2);
    expect(detected?.remoteSeq).toBe(5);

    // 2. syncPendingChangesToChain intercepts with VERSION_CONFLICT instead of silently overwriting
    const syncAttempt = await ctrl.syncPendingChangesToChain();
    expect(syncAttempt.ok).toBe(false);
    if (!syncAttempt.ok) {
      expect(syncAttempt.error.code).toBe('VERSION_CONFLICT');
    }
    expect(await ctrl.getPendingChainSync()).toEqual(beforeSync);
    expect((await adapter.chain.getSpaceRecord(dotNode))).toMatchObject({ ok: true, value: { manifestUri: remoteManifestUri } });

    // 3. ManifestConflictModal renders both sequence numbers & remote-only title preview
    const html = renderToStaticMarkup(
      <ManifestConflictModal
        conflict={detected!}
        busy={false}
        errorText={null}
        onResolve={() => undefined}
        onClose={() => undefined}
      />
    );
    expect(html).toContain('manifest-conflict-modal');
    expect(html).toContain('seq #5');
    expect(html).toContain('seq #2');
    expect(html).toContain('Note written on Device B');
    expect(html).toContain('conflict-merge-btn');
    expect(html).toContain('conflict-force-btn');

    // 4. Resolving with 'merge' keeps BOTH Device A and Device B items & advances manifestSeq to 6 (verified-v2!)
    const merged = await ctrl.resolveRemoteManifestConflict('merge', detected!);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.value.manifest.manifestSeq).toBe(6);
    const mergedIds = merged.value.manifest.items.map((i) => i.id);
    expect(mergedIds).toContain('post_from_device_b');
    expect(mergedIds.some((id) => id.startsWith('post_'))).toBe(true);
    expect(merged.value.manifest.items.length).toBe(2);
    const verified = verifyManifestV2(merged.value.manifest);
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.value.level).toBe('verified-v2');

    // A fresh update with the same sequence as the merge is still a conflict when the pointer moves.
    const newer = await ctrl.syncEngine.getStorageDriver().putJson(`${dotName}/space-manifest.json`, {
      ...remoteFromB,
      manifestSeq: 6,
    });
    if (!newer.ok) throw new Error(newer.error.message);
    expect((await adapter.chain.updateSpacePointer({ dotNode, dotName, interestsBloom, manifestUri: newer.value.uri })).ok).toBe(true);
    const retry = await ctrl.syncPendingChangesToChain();
    expect(retry).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT' } });
    const latest = await ctrl.checkRemoteManifestConflict();
    expect(latest).toMatchObject({ remoteManifestUri: newer.value.uri, localSeq: 6, remoteSeq: 6 });
    const forced = await ctrl.resolveRemoteManifestConflict('force-local', latest!);
    expect(forced).toMatchObject({ ok: true, value: { manifest: { manifestSeq: 7 } } });
    if (!forced.ok) throw new Error(forced.error.message);
    expect(await ctrl.syncPendingChangesToChain()).toMatchObject({ ok: true, value: { manifestUri: forced.value.manifestUri } });
    expect(await adapter.chain.getSpaceRecord(dotNode)).toMatchObject({ ok: true, value: { manifestUri: forced.value.manifestUri } });
    expect((await ctrl.getPendingChainSync()).resolvedRemoteManifest).toBeUndefined();
  });
});
