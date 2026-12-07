import { getHostLocalStorage, getPocketManager, navigateTo } from '@parity/product-sdk-host';
import { androidLimits, validateFace, type RendererNode } from '@parity/product-sdk-renderer';
import { buildSpaceUrls } from './dotns-utils.js';
import { KNOWLEDGE_CARD_ID, KNOWLEDGE_CARD_STORAGE_KEY } from './host-pocket-card.js';

const text = (value: string): RendererNode => ({ tag: 'Text', value: {
  modifiers: [], props: { style: 'TitleMediumRegular', color: 'FgPrimary' },
  children: [{ tag: 'String', value: { text: value } }],
} });

export const POCKET_CARD_PREVIEW = text('DotVerse Knowledge Card');
const fallback = text('DotVerse - choose a space in the app to personalize this card.');

async function loadFace(): Promise<RendererNode> {
  try {
    const storage = await getHostLocalStorage();
    if (!storage) return fallback;
    const json = await storage.readString(KNOWLEDGE_CARD_STORAGE_KEY);
    if (json && validateFace(json, { host: androidLimits }).ok) return JSON.parse(json) as RendererNode;
  } catch {
    // A missing or invalid staged face never blocks the default rendering.
  }
  return fallback;
}

async function startPocketWorker(): Promise<void> {
  const pocket = await getPocketManager();
  if (!pocket) return;
  pocket.drawCard(KNOWLEDGE_CARD_ID, async (send) => send(await loadFace()));
  pocket.subscribeCardAction(KNOWLEDGE_CARD_ID, (event) => {
    const key = event.actionId;
    // The action is derived from our ASCII card label, never an arbitrary URL.
    const match = /^open:([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:dot|testnet))$/.exec(key);
    if (match?.[1]) void navigateTo(buildSpaceUrls(match[1]).hostDotUrl);
  });
}

void startPocketWorker().catch((error: unknown) => console.error('DotVerse Pocket:', error));
