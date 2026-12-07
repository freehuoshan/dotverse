import { appErr, ok, type AppError, type Result, type SpaceManifestV1 } from '@research/shared-types';
import { getHostLocalStorage, isInsideContainerSync, navigateTo } from '@parity/product-sdk-host';
import {
  androidLimits,
  validateFace,
  type RendererNode,
} from '@parity/product-sdk-renderer';
import { CANONICAL_HUB_DOMAIN } from './dotns-utils.js';

export const KNOWLEDGE_CARD_ID = 'dotverse-space-card';
export const KNOWLEDGE_CARD_STORAGE_KEY = 'dotverse:pocket:space-card:v1';

export interface PocketCardValidationReceipt {
  readonly cardId: string;
  readonly dotName: string;
  readonly face: RendererNode;
  readonly jsonPreview: string;
  readonly valid: boolean;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly hostSynced: boolean;
}

function toAsciiSafe(input: string, fallback: string): string {
  const cleaned = input.replace(/[^\x20-\x7E]/g, '').trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

function textNode(
  text: string,
  style: 'HeadlineLarge' | 'TitleMediumRegular' | 'BodyLargeRegular' | 'BodyMediumRegular' | 'BodySmallRegular',
  color: 'FgPrimary' | 'FgSecondary' | 'FgTertiary' | 'FgSuccess'
): RendererNode {
  return {
    tag: 'Text',
    value: {
      modifiers: [],
      props: { style, color },
      children: [{ tag: 'String', value: { text } }],
    },
  };
}

/**
 * F-25: Build a protocol-compliant Polkadot App Pocket Knowledge Card face (`RendererNode`)
 * for a user's `.dot` space and validate it against `androidLimits` via `@parity/product-sdk-renderer`.
 */
export function buildDotVersePocketCardFace(
  manifest: SpaceManifestV1
): PocketCardValidationReceipt {
  const dotName = toAsciiSafe(manifest.dotName, 'reader.dotversehub30.dot').slice(0, 42);
  const displayName = toAsciiSafe(manifest.profile.displayName, dotName).slice(0, 36);
  const interests = manifest.profile.interests
    .map((t) => toAsciiSafe(t, '').slice(0, 20))
    .filter((t) => t.length > 0)
    .slice(0, 4)
    .join(' / ')
    .slice(0, 64);
  const driverLabel = manifest.storageConfig.primaryDriver.toUpperCase();
  const itemCount = manifest.items.filter((item) => item.visibility === 'public').length;
  const popBadge = manifest.personhoodVerified ? 'PoP Verified' : 'Trial Reader';

  const face: RendererNode = {
    tag: 'Column',
    value: {
      modifiers: [
        { tag: 'FillWidth', value: true },
        { tag: 'Padding', value: { top: 20, end: 20, bottom: 20, start: 20 } },
        {
          tag: 'Background',
          value: { color: 'BgSurfaceContainer', shape: { tag: 'Rounded', value: 20 } },
        },
      ],
      props: { verticalArrangement: 'SpaceBetween' },
      children: [
        {
          tag: 'Row',
          value: {
            modifiers: [{ tag: 'FillWidth', value: true }],
            props: { horizontalArrangement: 'SpaceBetween', verticalAlignment: 'Center' },
            children: [
              textNode(dotName, 'TitleMediumRegular', 'FgPrimary'),
              textNode(popBadge, 'BodySmallRegular', 'FgSuccess'),
            ],
          },
        },
        textNode(
          `Curator: ${displayName} | ${itemCount} items on ${driverLabel}`,
          'BodyMediumRegular',
          'FgSecondary'
        ),
        textNode(
          `Topics: ${interests || 'web3 / reading / sovereignty'}`,
          'BodySmallRegular',
          'FgTertiary'
        ),
        {
          tag: 'Button',
          value: {
            modifiers: [{ tag: 'Margin', value: { top: 12, end: 0, bottom: 0, start: 0 } }],
            props: {
              text: `Open ${dotName}`,
              variant: 'Primary',
              clickAction: `open:${dotName}`,
            },
            children: [],
          },
        },
      ],
    },
  };

  const jsonPreview = `${JSON.stringify(face, null, 2)}\n`;
  const verdict = validateFace(jsonPreview, { host: androidLimits });

  return {
    cardId: KNOWLEDGE_CARD_ID,
    dotName,
    face,
    jsonPreview,
    valid: verdict.ok && verdict.warnings.length === 0,
    errorCount: verdict.errors.length,
    warningCount: verdict.warnings.length,
    hostSynced: false,
  };
}

/**
 * F-25: Build the preview without writing or displaying anything in the host.
 */
export async function syncPocketKnowledgeCard(
  manifest: SpaceManifestV1
): Promise<Result<PocketCardValidationReceipt, AppError>> {
  const receipt = buildDotVersePocketCardFace(manifest);
  if (!receipt.valid) {
    return appErr(
      'INVALID_SCHEMA',
      `Pocket card face failed androidLimits validation (${receipt.errorCount} errors, ${receipt.warningCount} warnings)`
    );
  }
  return ok(receipt);
}

/** Stage the validated face for the worker and let the native host handle consent. */
export async function requestPocketKnowledgeCard(manifest: SpaceManifestV1): Promise<Result<void, AppError>> {
  if (!isInsideContainerSync()) return appErr('HOST_UNAVAILABLE', 'Pocket requires the Polkadot App');
  const receipt = await syncPocketKnowledgeCard(manifest);
  if (!receipt.ok) return receipt;
  try {
    const storage = await getHostLocalStorage();
    if (!storage) return appErr('HOST_UNAVAILABLE', 'Pocket local storage unavailable');
    await storage.writeString(KNOWLEDGE_CARD_STORAGE_KEY, JSON.stringify(receipt.value.face));
    const url = new URL('polkadotapp://pocket/add');
    url.searchParams.set('product', CANONICAL_HUB_DOMAIN);
    url.searchParams.set('card', KNOWLEDGE_CARD_ID);
    const nav = await navigateTo(url.href);
    return nav.ok ? ok(undefined) : appErr('HOST_UNAVAILABLE', nav.error.message, nav.error);
  } catch (cause) {
    return appErr('HOST_UNAVAILABLE', 'Could not open Pocket', cause);
  }
}
