import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MockHostAdapter } from '@research/sdk-adapter';
import { I18nProvider } from '../src/i18n/index.js';
import { StorageSetupWizard } from '../src/components/StorageSetupWizard.js';
import { MigrationPreflightModal } from '../src/components/MigrationPreflightModal.js';

describe('Phase 2D: Collapsed ps-node UI & Migration Downgrade Notice (T-10)', () => {
  it('keeps ps-node collapsed by default under Advanced Self-Hosted Node when R2 is active', async () => {
    const adapter = new MockHostAdapter(false);
    await adapter.connectAccount();

    const html = renderToStaticMarkup(
      <I18nProvider>
        <StorageSetupWizard
          adapter={adapter}
          driverType="r2"
          r2AuthMode="s3"
          gatewayPrefix="https://pub-my-space.r2.dev/"
          uploadEndpoint=""
          token=""
          r2AccessKeyId=""
          r2SecretAccessKey=""
          psNodeSpaceId=""
          busy={false}
          onSelectDriver={() => {}}
          onR2AuthModeChange={() => {}}
          onGatewayPrefixChange={() => {}}
          onUploadEndpointChange={() => {}}
          onTokenChange={() => {}}
          onR2AccessKeyIdChange={() => {}}
          onR2SecretAccessKeyChange={() => {}}
          onPsNodeSpaceIdChange={() => {}}
          onAutoProvisionR2={async () => {}}
          onCopied={() => {}}
        />
      </I18nProvider>
    );

    // Top-level 95% scenario cards remain R2 & Pinata
    expect(html).toContain('scenario-card-r2');
    expect(html).toContain('scenario-card-ipfs');
    // ps-node drawer is present and collapsed (no `open=""` attribute)
    expect(html).toContain('data-testid="ps-node-advanced-drawer"');
    expect(html).not.toMatch(/data-testid="ps-node-advanced-drawer"[^>]*\bopen\b/);
    expect(html).toContain('activate-ps-node-btn');
    expect(html).not.toContain('ps-node-origin-input');
  });

  it('expands ps-node controls when ps-node driver is selected', async () => {
    const adapter = new MockHostAdapter(false);
    await adapter.connectAccount();

    const html = renderToStaticMarkup(
      <I18nProvider>
        <StorageSetupWizard
          adapter={adapter}
          driverType="ps-node"
          r2AuthMode="s3"
          gatewayPrefix="https://space.example.com/"
          uploadEndpoint=""
          token=""
          r2AccessKeyId=""
          r2SecretAccessKey=""
          psNodeSpaceId=""
          busy={false}
          onSelectDriver={() => {}}
          onR2AuthModeChange={() => {}}
          onGatewayPrefixChange={() => {}}
          onUploadEndpointChange={() => {}}
          onTokenChange={() => {}}
          onR2AccessKeyIdChange={() => {}}
          onR2SecretAccessKeyChange={() => {}}
          onPsNodeSpaceIdChange={() => {}}
          onAutoProvisionR2={async () => {}}
          onCopied={() => {}}
        />
      </I18nProvider>
    );

    expect(html).toContain('ps-node-origin-input');
    expect(html).toContain('ps-node-probe-btn');
    expect(html).toContain('ps-node-login-btn');
    expect(html).toContain('ps-node-pairing-input');
    expect(html).toContain('ps-node-session-badge');
  });

  it('renders ps-node -> R2 auth downgrade notice in MigrationPreflightModal', () => {
    const html = renderToStaticMarkup(
      <MigrationPreflightModal
        plan={{
          totalItems: 2,
          alreadyOnTargetCount: 0,
          toMigrateJsonCount: 2,
          toMigrateMediaUris: [],
          externalLinksPreservedCount: 0,
          encryptedEnvelopesCount: 0,
          unreachableItemIds: [],
          oversizedMediaUris: [],
          blockers: [],
          notices: ['从自托管节点 (ps-node) 迁移至静态存储 (R2) 时，节点动态鉴权将降级为公开链接 + 端到端加密'],
          canProceedDirectly: true,
        }}
        targetLabel="R2"
        busy={false}
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );

    expect(html).toContain('migration-preflight-notices');
    expect(html).toContain('ps-node');
    expect(html).toContain('R2');
  });
});
