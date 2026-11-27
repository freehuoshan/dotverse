import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SpaceRecordV1, UserByosStorageSettingsV1 } from '@research/shared-types';
import {
  MockHostAdapter,
  decryptByosSettingsWithKey,
  deriveStrictHostByosVaultKey,
  encryptByosSettingsWithKey,
  randomBytes,
  verifyManifestV2,
} from '@research/sdk-adapter';
import { SocialHubController } from '../src/services/hub-controller.js';
import { detectCanonicalHostEntryRedirect } from '../src/services/multi-space-ops.js';
import { I18nProvider } from '../src/i18n/index.js';
import { WorkspaceBanners } from '../src/components/WorkspaceBanners.js';
import { MySpaceHeroCard } from '../src/components/MySpaceHeroCard.js';

describe('v2.1.0: Cross-Device E2EE BYOS Vault, Multi-Space Switcher & Canonical Host Guard', () => {
  it('enforces strict Host entropy (no public-address fallback), strips ps-node tokens, and rejects wrong keys', async () => {
    const devKey = await deriveStrictHostByosVaultKey({
      address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      isInsideHost: false,
      isDevFallback: true,
    });
    expect(devKey.ok).toBe(false);

    const keyA = randomBytes(32);
    const keyB = randomBytes(32);
    const psSettings: UserByosStorageSettingsV1 = {
      driverType: 'ps-node',
      mode: 'byos',
      publicGatewayPrefix: 'https://space.example.com/',
      authorizationToken: 'SECRET_BEARER_MUST_NOT_ENCRYPT',
      psNodeSpaceId: 'ps1' + 'aa'.repeat(32),
      updatedAt: Date.now(),
    };
    const enc = encryptByosSettingsWithKey(psSettings, keyA);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    expect(JSON.stringify(enc.value)).not.toContain('SECRET_BEARER_MUST_NOT_ENCRYPT');
    expect(decryptByosSettingsWithKey(enc.value, keyB).ok).toBe(false);

    const dec = decryptByosSettingsWithKey(enc.value, keyA);
    expect(dec.ok).toBe(true);
    if (dec.ok) {
      expect(dec.value.authorizationToken).toBeUndefined();
      expect(dec.value.psNodeSpaceId).toBe('ps1' + 'aa'.repeat(32));
    }
  });

  it('auto-encrypts R2 BYOS settings into manifest on Device A and auto-decrypts on fresh Device B', async () => {
    const sharedWalletEntropy = randomBytes(32);

    // Device A (macOS): connects wallet, configures R2 S3, binds jon123
    const deviceA = new MockHostAdapter(false);
    deviceA.setMockVaultKey32(sharedWalletEntropy);
    await deviceA.connectAccount();
    const ctrlA = new SocialHubController(deviceA);

    const r2Settings: UserByosStorageSettingsV1 = {
      driverType: 'r2',
      mode: 'byos',
      r2AuthMode: 's3',
      publicGatewayPrefix: 'https://pub-vaultdemo.r2.dev/',
      uploadEndpoint: 'https://acc123.r2.cloudflarestorage.com/my-bucket',
      r2AccessKeyId: 'AKIA_TEST_KEY_ID',
      r2SecretAccessKey: 'SUPER_SECRET_R2_KEY_VALUE',
      syncVaultAcrossDevices: true,
      updatedAt: Date.now(),
    };
    // Save settings in repo (without live network upload in unit test, bind using trial driver then inspect manifest)
    await ctrlA.syncEngine.saveByosSettings(r2Settings);
    const bound1 = await ctrlA.bindSubnameAndActivateSpace({
      subLabel: 'jon123',
      driverType: 'r2',
      profile: { displayName: 'Jon', bio: 'Main space', theme: 'serif-light', interests: ['polkadot'] },
    });
    expect(bound1.ok).toBe(true);
    if (!bound1.ok) return;

    const manifestA = bound1.value.snapshot.manifest;
    expect(manifestA.encryptedByosVault).toBeDefined();
    expect(JSON.stringify(manifestA)).not.toContain('SUPER_SECRET_R2_KEY_VALUE');
    expect(verifyManifestV2(manifestA).ok).toBe(true);

    // Also create a second space (jon2343) owned by the same account
    const bound2 = await ctrlA.bindSubnameAndActivateSpace({
      subLabel: 'jon2343',
      driverType: 'r2',
      profile: { displayName: 'Jon Alt', bio: 'Second space', theme: 'forest', interests: ['books'] },
    });
    expect(bound2.ok).toBe(true);
    if (!bound2.ok) return;

    // Device B (fresh Linux): empty local KV, same chain state, same wallet entropy
    const deviceB = new MockHostAdapter(false);
    deviceB.setMockVaultKey32(sharedWalletEntropy);
    await deviceB.connectAccount();
    // Seed chain records & on-chain mirror from Device A to simulate shared Asset Hub
    const recordsA = await deviceA.chain.listSpaceRecords();
    expect(recordsA.ok).toBe(true);
    if (!recordsA.ok) return;
    for (const r of recordsA.value) {
      const blob = await deviceA.chain.getContentBlob(r.manifestUri);
      if (blob.ok && blob.value) await deviceB.chain.putContentBlob(r.manifestUri, blob.value);
      await deviceB.chain.registerSubname({
        parentDomain: 'yourapp.dot',
        label: r.dotName.split('.')[0]!,
        ownerAddress: r.owner,
        initialManifestUri: r.manifestUri,
        interestsBloom: r.interestsBloom,
      });
    }

    const ctrlB = new SocialHubController(deviceB);
    const syncedB = await ctrlB.syncAccountContext();
    expect(syncedB.manifest).not.toBeNull();
    expect(syncedB.ownedSpaces.length).toBe(2);
    expect(syncedB.vaultRestoredFromManifest).toBe(true);
    expect(syncedB.byos?.driverType).toBe('r2');
    expect(syncedB.byos?.r2AccessKeyId).toBe('AKIA_TEST_KEY_ID');
    expect(syncedB.byos?.r2SecretAccessKey).toBe('SUPER_SECRET_R2_KEY_VALUE');

    // Switch between jon123 and jon2343 on Device B
    const otherRecord = syncedB.ownedSpaces.find((s) => s.dotName !== syncedB.manifest?.dotName)!;
    const switched = await ctrlB.switchOwnedSpace(otherRecord);
    expect(switched.ok).toBe(true);
    if (switched.ok) {
      expect(switched.value.manifest.dotName).toBe(otherRecord.dotName);
    }

    // Opting out strips encryptedByosVault on next manifest update
    await ctrlA.syncEngine.saveByosSettings({ ...r2Settings, syncVaultAcrossDevices: false });
    const noVaultSnap = await ctrlA.syncEngine.initOrUpdateSpaceManifest({
      dotName: manifestA.dotName,
      profile: manifestA.profile,
      storageConfig: manifestA.storageConfig,
    });
    expect(noVaultSnap.ok).toBe(true);
    if (noVaultSnap.ok) {
      expect(noVaultSnap.value.manifest.encryptedByosVault).toBeUndefined();
    }
  });

  it('detects Host root domain mismatch and renders canonical banner + multi-space switcher', async () => {
    expect(
      detectCanonicalHostEntryRedirect({ adapterMode: 'host', hostDomain: 'dotversehub30.dot', standaloneTarget: null })
    ).toBe('polkadot://app.dotversehub30.dot/');
    expect(
      detectCanonicalHostEntryRedirect({ adapterMode: 'host', hostDomain: 'app.dotversehub30.dot', standaloneTarget: null })
    ).toBeNull();
    expect(
      detectCanonicalHostEntryRedirect({ adapterMode: 'host', hostDomain: 'dotversehub30.dot', standaloneTarget: 'jon123.dotversehub30.dot' })
    ).toBeNull();
    expect(
      detectCanonicalHostEntryRedirect({ adapterMode: 'mock', hostDomain: 'dotversehub30.dot', standaloneTarget: null })
    ).toBeNull();

    const bannerHtml = renderToStaticMarkup(
      <I18nProvider>
        <WorkspaceBanners
          hasSession={true}
          connectError={null}
          canonicalHostUrl="polkadot://app.dotversehub30.dot/"
          restoredDotName={null}
          vaultRestoredDriver="r2"
          recentGossip={null}
          onTryDevAccount={() => {}}
          onSwitchCanonicalHost={() => {}}
          onDismissCanonicalHost={() => {}}
          onDismissRestored={() => {}}
          onDismissVaultRestored={() => {}}
          onDismissGossip={() => {}}
        />
      </I18nProvider>
    );
    expect(bannerHtml).toContain('canonical-host-entry-banner');
    expect(bannerHtml).toContain('vault-restored-banner');
    expect(bannerHtml).toContain('R2');

    const ownedSpaces: SpaceRecordV1[] = [
      { owner: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', dotNode: '0x01', dotName: 'jon123.dotversehub30.dot', manifestUri: 'https://pub-demo.r2.dev/a.json', interestsBloom: '0x00', popVerified: true, updatedAt: 2 },
      { owner: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', dotNode: '0x02', dotName: 'jon2343.dotversehub30.dot', manifestUri: 'https://pub-demo.r2.dev/b.json', interestsBloom: '0x00', popVerified: true, updatedAt: 1 },
    ];
    const heroHtml = renderToStaticMarkup(
      <I18nProvider>
        <MySpaceHeroCard
          manifest={{
            schemaVersion: 1,
            dotName: 'jon123.dotversehub30.dot',
            ownerAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
            personhoodVerified: true,
            profile: { displayName: 'Jon', bio: 'bio', theme: 'serif-light', interests: [] },
            storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://pub-demo.r2.dev/' },
            items: [],
            circles: [],
            updatedAt: 1,
            signature: '0x00',
          }}
          ownedSpaces={ownedSpaces}
          onSwitchOwnedSpace={async () => {}}
          editingProfile={false}
          showUpgrade={false}
          onToggleEdit={() => {}}
          onToggleUpgrade={() => {}}
          onNavigateTab={() => {}}
          onOpenInHost={async () => {}}
          onOpenInApp={() => {}}
          onCopyUrl={async () => {}}
        />
      </I18nProvider>
    );
    expect(heroHtml).toContain('owned-space-switcher');
    expect(heroHtml).toContain('jon123.dotversehub30.dot');
    expect(heroHtml).toContain('jon2343.dotversehub30.dot');
  });

  it('rejects demo placeholder pub-demo.r2.dev and incomplete R2 S3 configs before overwriting or probing', async () => {
    const { validateByosCompleteness } = await import('../src/services/migration-ui-ops.js');
    const demoPlaceholder: UserByosStorageSettingsV1 = {
      driverType: 'r2', mode: 'byos', r2AuthMode: 's3',
      publicGatewayPrefix: 'https://pub-demo.r2.dev',
      uploadEndpoint: 'https://acc123.r2.cloudflarestorage.com/bucket',
      r2AccessKeyId: 'ak', r2SecretAccessKey: 'sk', updatedAt: Date.now(),
    };
    expect(validateByosCompleteness(demoPlaceholder).ok).toBe(false);

    const missingS3Endpoint: UserByosStorageSettingsV1 = {
      driverType: 'r2', mode: 'byos', r2AuthMode: 's3',
      publicGatewayPrefix: 'https://pub-83c64692e285413496f22ba45846a744.r2.dev/',
      r2AccessKeyId: 'ak', r2SecretAccessKey: 'sk', updatedAt: Date.now(),
    };
    expect(validateByosCompleteness(missingS3Endpoint).ok).toBe(false);

    const completeR2: UserByosStorageSettingsV1 = {
      ...missingS3Endpoint,
      uploadEndpoint: 'https://acc123.r2.cloudflarestorage.com/dotverse-jon2343',
    };
    expect(validateByosCompleteness(completeR2).ok).toBe(true);
  });
});
