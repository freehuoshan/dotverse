import type {
  ArticleDocumentV1,
  BookNoteDocumentV1,
  SpaceManifestV1,
} from '@research/shared-types';
import { deterministicHash256Hex } from '@research/sdk-adapter';

const LOCAL_GATEWAY_CACHE_PREFIX = 'dotverse:gateway-obj:';
const GLOBAL_GATEWAY_STORAGE = new Map<string, string>();
let gatewaySeeded = false;

export function ensureGatewaySeeded(): void {
  if (!gatewaySeeded) {
    gatewaySeeded = true;
    populateGatewaySeedMap(GLOBAL_GATEWAY_STORAGE);
  }
}

export function readPersistentGatewayCache(uri: string): string | null {
  ensureGatewaySeeded();
  const fromMem = GLOBAL_GATEWAY_STORAGE.get(uri);
  if (fromMem !== undefined) return fromMem;
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const fromLs = globalThis.localStorage.getItem(`${LOCAL_GATEWAY_CACHE_PREFIX}${uri}`);
      if (fromLs !== null) {
        GLOBAL_GATEWAY_STORAGE.set(uri, fromLs);
        return fromLs;
      }
    }
  } catch { /* Ignore sandbox storage restrictions */ }
  return null;
}

export function writePersistentGatewayCache(uri: string, serialized: string): void {
  ensureGatewaySeeded();
  GLOBAL_GATEWAY_STORAGE.set(uri, serialized);
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(`${LOCAL_GATEWAY_CACHE_PREFIX}${uri}`, serialized);
    }
  } catch { /* Ignore quota restrictions */ }
}

export function removePersistentGatewayCache(uri: string): void {
  GLOBAL_GATEWAY_STORAGE.delete(uri);
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.removeItem(`${LOCAL_GATEWAY_CACHE_PREFIX}${uri}`);
    }
  } catch { /* Ignore sandbox restrictions */ }
}

export function computeContentSha256(serializedJson: string): string {
  return `sha256:${deterministicHash256Hex(serializedJson).slice(2)}`;
}

export function populateGatewaySeedMap(store: Map<string, string>): void {
  const linusArticle: ArticleDocumentV1 = {
    schemaVersion: 1,
    id: 'art_linus_1',
    authorDotName: 'linus.yourapp.dot',
    authorAddress: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
    title: 'Zero-Renewal Personal Spaces on Polkadot Products',
    subtitle:
      'Why Bulletin Chain is for code shells and Arweave/R2 is for lifetime notes',
    tags: ['systems', 'polkadot', 'local-first'],
    markdownBody:
      'By pointing all `.dot` contenthashes to a shared viewer template on Bulletin Chain and keeping manifests on Arweave or R2, users get permanent sovereignty with zero 14-day renewal overhead.',
    createdAt: Date.now() - 7200_000,
    updatedAt: Date.now() - 7200_000,
  };

  const linusManifest: SpaceManifestV1 = {
    schemaVersion: 1,
    dotName: 'linus.yourapp.dot',
    ownerAddress: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
    personhoodVerified: true,
    personhoodContextAlias: '0x998877665544',
    profile: {
      displayName: 'Linus (Systems Researcher)',
      bio: 'Building local-first knowledge tools & distributed protocols.',
      theme: 'minimal-dark',
      interests: ['systems', 'polkadot', 'local-first', 'philosophy'],
      readingNow: [
        'Designing Data-Intensive Applications',
        'The Sovereign Individual',
      ],
    },
    storageConfig: {
      primaryDriver: 'arweave',
      publicGatewayPrefix: 'https://arweave.net/',
    },
    items: [
      {
        id: linusArticle.id,
        type: 'article',
        title: linusArticle.title,
        summary:
          'Separating ephemeral Bulletin app bundles from permanent Arweave/R2 user knowledge libraries.',
        tags: linusArticle.tags,
        contentHash: computeContentSha256(JSON.stringify(linusArticle)),
        contentUri: 'https://arweave.net/art_linus_1',
        visibility: 'public',
        createdAt: linusArticle.createdAt,
        updatedAt: linusArticle.updatedAt,
      },
    ],
    circles: [
      {
        circleId: '0xcircle_readers01',
        name: 'Sovereign Readers & Local-First Thinkers',
        role: 'owner',
        joinedAt: Date.now() - 86400_000,
      },
    ],
    updatedAt: Date.now() - 3600_000,
    signature: '0xseeded_linus_sig',
  };

  const saraBookNote: BookNoteDocumentV1 = {
    schemaVersion: 1,
    id: 'book_sara_1',
    authorDotName: 'sara.dot',
    authorAddress: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
    bookIdentifier: 'ISBN:9780374533557',
    bookTitle: 'Thinking, Fast and Slow',
    bookAuthor: 'Daniel Kahneman',
    rating: 5,
    highlights: [
      {
        quote: 'What You See Is All There Is (WYSIATI).',
        location: 'Part I, Chapter 7',
        comment:
          'Crucial for understanding how AI-curated feeds create subtle echo chambers.',
      },
    ],
    markdownReview:
      'In an era where AI agents summarize the web for us, guarding against WYSIATI requires high-trust human reading circles.',
    tags: ['cognitive-science', 'books', 'philosophy'],
    createdAt: Date.now() - 5400_000,
    updatedAt: Date.now() - 5400_000,
  };

  const saraManifest: SpaceManifestV1 = {
    schemaVersion: 1,
    dotName: 'sara.dot',
    ownerAddress: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
    personhoodVerified: true,
    personhoodContextAlias: '0xaabbccddeeff',
    profile: {
      displayName: 'Sara (Cognitive Scientist)',
      bio: 'Exploring human epistemology, AI agents, and high-trust reading communities.',
      theme: 'serif-light',
      interests: ['cognitive-science', 'books', 'philosophy', 'ai-agents'],
      readingNow: ['Thinking, Fast and Slow', 'The Beginning of Infinity'],
    },
    storageConfig: {
      primaryDriver: 'r2',
      publicGatewayPrefix: 'https://pub-demo.r2.dev/',
    },
    items: [
      {
        id: saraBookNote.id,
        type: 'book_note',
        title: `Book Notes: ${saraBookNote.bookTitle}`,
        summary: saraBookNote.markdownReview,
        tags: saraBookNote.tags,
        contentHash: computeContentSha256(JSON.stringify(saraBookNote)),
        contentUri: 'https://pub-demo.r2.dev/sara/book_sara_1.json',
        visibility: 'public',
        createdAt: saraBookNote.createdAt,
        updatedAt: saraBookNote.updatedAt,
      },
    ],
    circles: [
      {
        circleId: '0xcircle_readers01',
        name: 'Sovereign Readers & Local-First Thinkers',
        role: 'member',
        joinedAt: Date.now() - 43200_000,
      },
    ],
    updatedAt: Date.now() - 1800_000,
    signature: '0xseeded_sara_sig',
  };

  store.set('https://arweave.net/art_linus_1', JSON.stringify(linusArticle));
  store.set(
    'https://arweave.net/manifest_linus_v1',
    JSON.stringify(linusManifest)
  );
  store.set(
    'https://pub-demo.r2.dev/sara/book_sara_1.json',
    JSON.stringify(saraBookNote)
  );
  store.set(
    'https://pub-demo.r2.dev/sara/space-manifest.json',
    JSON.stringify(saraManifest)
  );
}
