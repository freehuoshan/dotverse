import {
  assertStatementSize,
  ok,
  type AppError,
  type Result,
} from '@research/shared-types';
import {
  getStatementStore,
  isInsideContainerSync,
  requestPermission,
  requestResourceAllocation,
  type HexString,
  type HostStatementStore,
  type HostSubscription,
} from '@parity/product-sdk-host';
import { createCrossTabGossipBus } from './browser-persistence.js';
import { blake2b256, bytesToHex, hexToBytes, utf8ToBytes } from './dotns-utils.js';
import type { StatementStoreAdapter, StatementSubscription } from './types.js';

function topicToHex(topic2: string): HexString {
  return `0x${bytesToHex(blake2b256(utf8ToBytes(`dotverse:v1:${topic2}`)))}`;
}

const APP_ROOT_TOPIC = topicToHex('app:dotverse');

interface WireEnvelope<T = unknown> {
  readonly k: 'stmt' | 'chan';
  readonly c?: string;
  readonly s: string;
  readonly p: T;
}

/**
 * Production StatementStoreAdapter backed by `@parity/product-sdk-host`
 * (`getStatementStore` + `createProofAuthorized` + `submit` + `subscribe`),
 * strictly gated by `assertStatementSize <= 512` (Invariant 3).
 */
export class HostStatementAdapter implements StatementStoreAdapter {
  private readonly getActiveAddress: () => string;
  private hostStorePromise: Promise<HostStatementStore | null> | null = null;
  private submitPermRequested = false;
  private readonly topicSubs = new Map<string, Set<(p: unknown, s: string) => void>>();
  private readonly hostTopicSubs = new Map<string, HostSubscription>();
  private readonly channelValues = new Map<string, unknown>();
  private readonly channelSubs = new Map<string, Set<(k: string, v: unknown, s: string) => void>>();
  private readonly seenDigests = new Set<string>();
  private readonly gossipBus: ReturnType<typeof createCrossTabGossipBus>;

  constructor(getActiveAddress: () => string) {
    this.getActiveAddress = getActiveAddress;
    this.gossipBus = createCrossTabGossipBus((evt) => {
      if (evt.kind === 'statement') {
        this.topicSubs.get(evt.topic2)?.forEach((h) => h(evt.payload, evt.signer));
      } else if (evt.kind === 'channel' && evt.channelKey) {
        const key = evt.channelKey;
        this.channelValues.set(`${evt.topic2}::${key}`, evt.payload);
        this.channelSubs.get(evt.topic2)?.forEach((h) => h(key, evt.payload, evt.signer));
      }
    });
  }

  private async ensureStore(): Promise<HostStatementStore | null> {
    if (!isInsideContainerSync()) return null;
    if (!this.hostStorePromise) {
      this.hostStorePromise = getStatementStore().catch(() => null);
    }
    return this.hostStorePromise;
  }

  private ensureHostTopicSubscription(topic2: string): void {
    if (!isInsideContainerSync() || this.hostTopicSubs.has(topic2)) return;
    void this.ensureStore().then((store) => {
      if (!store || this.hostTopicSubs.has(topic2)) return;
      try {
        const tHex = topicToHex(topic2);
        const sub = store.subscribe({ matchAll: [APP_ROOT_TOPIC, tHex] }, (page) => {
          for (const stmt of page.statements) {
            if (!stmt.data) continue;
            const digest = `${stmt.data.slice(0, 48)}:${stmt.expiry?.toString() ?? '0'}`;
            if (this.seenDigests.has(digest)) continue;
            this.seenDigests.add(digest);
            try {
              const raw = new TextDecoder().decode(hexToBytes(stmt.data.slice(2)));
              const parsed = JSON.parse(raw) as WireEnvelope;
              if (parsed.k === 'stmt') {
                this.topicSubs.get(topic2)?.forEach((h) => h(parsed.p, parsed.s));
              } else if (parsed.k === 'chan' && parsed.c) {
                const ck = parsed.c;
                this.channelValues.set(`${topic2}::${ck}`, parsed.p);
                this.channelSubs.get(topic2)?.forEach((h) => h(ck, parsed.p, parsed.s));
              }
            } catch {
              // Ignore malformed external statements
            }
          }
        });
        this.hostTopicSubs.set(topic2, sub);
      } catch {
        // Host may not support statement store in minimal iframe builds
      }
    });
  }

  private async publishOverHost(
    topic2: string,
    envelope: WireEnvelope,
    ttlSeconds: number,
    channelKey?: string
  ): Promise<void> {
    const store = await this.ensureStore();
    if (!store) return;
    try {
      if (!this.submitPermRequested) {
        this.submitPermRequested = true;
        await Promise.all([
          requestResourceAllocation([{ tag: 'StatementStoreAllowance', value: undefined }]).catch(() => null),
          requestPermission({ tag: 'StatementSubmit', value: undefined }).catch(() => null),
        ]);
      }
      const dataBytes = utf8ToBytes(JSON.stringify(envelope));
      const dataHex: HexString = `0x${bytesToHex(dataBytes)}`;
      const topics: HexString[] = [APP_ROOT_TOPIC, topicToHex(topic2)];
      const expiry = BigInt(Math.floor(Date.now() / 1000) + Math.max(30, ttlSeconds));
      const channelHex: HexString | undefined = channelKey
        ? topicToHex(`chan:${topic2}:${channelKey}`)
        : undefined;
      const unsigned = {
        topics,
        data: dataHex,
        expiry,
        ...(channelHex ? { channel: channelHex } : {}),
      };
      const digest = `${dataHex.slice(0, 48)}:${expiry.toString()}`;
      this.seenDigests.add(digest);
      const proof = await store.createProofAuthorized(unsigned);
      await store.submit({ ...unsigned, proof });
    } catch {
      // Local + cross-tab delivery already succeeded; don't block UX if user declines StatementSubmit
    }
  }

  async publish<T>(
    topic2: string,
    payload: T,
    ttlSeconds = 120
  ): Promise<Result<number, AppError>> {
    const guard = assertStatementSize(payload);
    if (!guard.ok) return guard;

    const signer = this.getActiveAddress();
    this.topicSubs.get(topic2)?.forEach((h) => h(payload, signer));
    this.gossipBus.post({ kind: 'statement', topic2, payload, signer });

    const envelope: WireEnvelope<T> = { k: 'stmt', s: signer.slice(0, 16), p: payload };
    if (assertStatementSize(envelope).ok) {
      void this.publishOverHost(topic2, envelope, ttlSeconds);
    } else {
      void this.publishOverHost(topic2, { k: 'stmt', s: '', p: payload }, ttlSeconds);
    }
    return ok(guard.value);
  }

  subscribe<T>(
    topic2: string,
    handler: (payload: T, signerAddress: string) => void
  ): StatementSubscription {
    this.ensureHostTopicSubscription(topic2);
    const subs = this.topicSubs.get(topic2) ?? new Set();
    this.topicSubs.set(topic2, subs);
    const wrapped = (p: unknown, s: string) => handler(p as T, s);
    subs.add(wrapped);
    return { unsubscribe: () => subs.delete(wrapped) };
  }

  async writeChannel<T>(
    topic2: string,
    channelKey: string,
    payload: T
  ): Promise<Result<number, AppError>> {
    const guard = assertStatementSize(payload);
    if (!guard.ok) return guard;

    const signer = this.getActiveAddress();
    this.channelValues.set(`${topic2}::${channelKey}`, payload);
    this.channelSubs.get(topic2)?.forEach((h) => h(channelKey, payload, signer));
    this.gossipBus.post({ kind: 'channel', topic2, channelKey, payload, signer });

    const envelope: WireEnvelope<T> = {
      k: 'chan',
      c: channelKey.slice(0, 32),
      s: signer.slice(0, 16),
      p: payload,
    };
    void this.publishOverHost(topic2, envelope, 300, channelKey);
    return ok(guard.value);
  }

  readChannel<T>(topic2: string, channelKey: string): Result<T | null, AppError> {
    return ok((this.channelValues.get(`${topic2}::${channelKey}`) as T | undefined) ?? null);
  }

  onChannelChange<T>(
    topic2: string,
    handler: (channelKey: string, value: T, signerAddress: string) => void
  ): StatementSubscription {
    this.ensureHostTopicSubscription(topic2);
    const subs = this.channelSubs.get(topic2) ?? new Set();
    this.channelSubs.set(topic2, subs);
    const wrapped = (k: string, v: unknown, s: string) => handler(k, v as T, s);
    subs.add(wrapped);
    return { unsubscribe: () => subs.delete(wrapped) };
  }
}
