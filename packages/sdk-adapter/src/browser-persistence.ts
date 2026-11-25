import type { CircleRecordV1, SpaceRecordV1 } from '@research/shared-types';

const LS_STATE_KEY = 'dotverse:persistent-chain-state:v1';
const LS_KV_PREFIX = 'dotverse:local-kv:v1:';
const BROADCAST_CHANNEL_NAME = 'dotverse-statement-store-gossip-v1';

export interface PersistedChainSnapshot {
  readonly contenthashes: readonly [string, string][];
  readonly spaceRecords: readonly [string, SpaceRecordV1][];
  readonly circles: readonly [string, CircleRecordV1][];
}

export function loadPersistedChainState(
  contenthashMap: Map<string, string>,
  spaceRecords: Map<string, SpaceRecordV1>,
  circles: Map<string, CircleRecordV1>
): boolean {
  try {
    if (typeof globalThis.localStorage === 'undefined') return false;
    const raw = globalThis.localStorage.getItem(LS_STATE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as PersistedChainSnapshot;
    for (const [k, v] of parsed.contenthashes) contenthashMap.set(k, v);
    for (const [k, v] of parsed.spaceRecords) spaceRecords.set(k, v);
    for (const [k, v] of parsed.circles) circles.set(k, v);
    return true;
  } catch {
    return false;
  }
}

export function savePersistedChainState(
  contenthashMap: Map<string, string>,
  spaceRecords: Map<string, SpaceRecordV1>,
  circles: Map<string, CircleRecordV1>
): void {
  try {
    if (typeof globalThis.localStorage === 'undefined') return;
    const snapshot: PersistedChainSnapshot = {
      contenthashes: Array.from(contenthashMap.entries()),
      spaceRecords: Array.from(spaceRecords.entries()),
      circles: Array.from(circles.entries()),
    };
    globalThis.localStorage.setItem(LS_STATE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function readPersistedKv(key: string): string | null {
  try {
    if (typeof globalThis.localStorage === 'undefined') return null;
    return globalThis.localStorage.getItem(`${LS_KV_PREFIX}${key}`);
  } catch {
    return null;
  }
}

export function writePersistedKv(key: string, value: string): void {
  try {
    if (typeof globalThis.localStorage === 'undefined') return;
    globalThis.localStorage.setItem(`${LS_KV_PREFIX}${key}`, value);
  } catch {
    // Ignore
  }
}

export function removePersistedKv(key: string): void {
  try {
    if (typeof globalThis.localStorage === 'undefined') return;
    globalThis.localStorage.removeItem(`${LS_KV_PREFIX}${key}`);
  } catch {
    // Ignore
  }
}

export interface GossipBroadcastEvent {
  readonly kind: 'statement' | 'channel' | 'chain-sync';
  readonly topic2: string;
  readonly channelKey?: string;
  readonly payload: unknown;
  readonly signer: string;
}

export function createCrossTabGossipBus(
  onReceive: (evt: GossipBroadcastEvent) => void
): { post: (evt: GossipBroadcastEvent) => void; close: () => void } {
  if (typeof globalThis.BroadcastChannel === 'undefined') {
    return { post: () => undefined, close: () => undefined };
  }
  try {
    const bc = new globalThis.BroadcastChannel(BROADCAST_CHANNEL_NAME);
    bc.onmessage = (ev: MessageEvent<GossipBroadcastEvent>) => {
      if (ev.data && typeof ev.data === 'object') {
        onReceive(ev.data);
      }
    };
    return {
      post: (evt) => bc.postMessage(evt),
      close: () => bc.close(),
    };
  } catch {
    return { post: () => undefined, close: () => undefined };
  }
}
