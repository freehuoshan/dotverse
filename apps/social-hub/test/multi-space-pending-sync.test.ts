import { expect, it, vi } from 'vitest';
import { MockHostAdapter } from '@research/sdk-adapter';
import { SocialHubController } from '../src/services/hub-controller.js';

it('keeps the local manifest and pending sync intact when switching spaces before sync', async () => {
  const adapter = new MockHostAdapter(false);
  await adapter.connectAccount();
  const controller = new SocialHubController(adapter);
  const bind = (subLabel: string) => controller.bindSubnameAndActivateSpace({
    subLabel, driverType: 'r2',
    profile: { displayName: subLabel, bio: '', theme: 'serif-light', interests: [] },
  });
  const other = await bind('otherroom');
  const active = await bind('activeroom');
  if (!other.ok || !active.ok) throw new Error('Space setup failed');

  const published = await controller.publishShortPostAndBroadcast({
    bodyMarkdown: 'Keep my unsynced post', mediaItems: [], tags: ['books'], visibility: 'public',
  });
  if (!published.ok) throw new Error(published.error.message);
  const pending = await controller.getPendingChainSync();
  expect(pending.pendingCount).toBe(1);

  const read = vi.spyOn(adapter.chain, 'getContentBlob');
  expect(await controller.switchOwnedSpace(other.value.record)).toMatchObject({
    ok: false, error: { i18nKey: 'err.spaceSwitchPending' },
  });
  expect(read).not.toHaveBeenCalled();
  expect(await controller.getPendingChainSync()).toEqual(pending);
  expect(await controller.syncEngine.getLocalManifest()).toEqual({ ok: true, value: published.value.manifest });

  expect(await controller.syncPendingChangesToChain()).toMatchObject({ ok: true, value: { manifestUri: pending.pendingManifestUri } });
  expect(await controller.switchOwnedSpace(other.value.record)).toMatchObject({
    ok: true, value: { manifest: { dotName: other.value.record.dotName }, pendingSync: { pendingCount: 0 } },
  });
  const saved = await adapter.chain.getSpaceRecord(active.value.record.dotNode);
  expect(saved).toMatchObject({ ok: true, value: { manifestUri: pending.pendingManifestUri } });
});
