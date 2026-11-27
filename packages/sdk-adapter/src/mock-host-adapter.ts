import {
  appErr,
  assertStatementSize,
  ok,
  type AppError,
  type CircleRecordV1,
  type EncryptedByosVaultV1,
  type Result,
  type SpaceManifestV1,
  type SpaceRecordV1,
  type UserByosStorageSettingsV1,
} from '@research/shared-types';
import { DevProvider, type SignerAccount } from '@parity/product-sdk-signer';
import {
  createCrossTabGossipBus,
  loadPersistedChainState,
  readPersistedKv,
  removePersistedKv,
  savePersistedChainState,
  writePersistedKv,
} from './browser-persistence.js';
import {
  CANONICAL_HUB_DOMAIN,
  bytesToHex,
  nacl,
  sha256,
  utf8ToBytes,
} from './dotns-utils.js';
import { deriveAccountX25519Keypair, deriveRfc0024ProductAlias } from './host-individuality.js';
import { ensureRemoteOriginPermission } from './host-remote-permission.js';
import { signManifestV2WithHostOrSeed } from './manifest-crypto.js';
import { decryptByosSettingsWithKey, encryptByosSettingsWithKey } from './byos-vault-crypto.js';
import { resolvePsNodeControllerIdentity, signPsNodeProtocolMessage } from './ps-node-signer.js';
import { buildMockChainAdapter } from './mock-chain-adapter.js';
import { populateMockEcosystemSeed } from './mock-seed.js';
import type {
  AccountSession,
  DotnsChainAdapter,
  EncryptionKeyMaterial,
  LocalKvStoreAdapter,
  PolkadotProductAdapter,
  StatementStoreAdapter,
  StatementSubscription,
} from './types.js';

const DEFAULT_DEV_ADDRESS = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY';

export class MockHostAdapter implements PolkadotProductAdapter {
  readonly mode = 'mock' as const;
  private currentAccount: AccountSession | null = null;
  private activeSignerAccount: SignerAccount | null = null;
  private readonly devProvider = new DevProvider({
    names: ['Alice', 'Bob', 'Charlie', 'Dave'],
  });
  private readonly kvMap = new Map<string, string>();
  private readonly contenthashMap = new Map<string, string>();
  private readonly spaceRecords = new Map<string, SpaceRecordV1>();
  private readonly circles = new Map<string, CircleRecordV1>();
  private readonly blobStore = new Map<string, string>();
  private readonly topicSubscribers = new Map<string, Set<(p: unknown, s: string) => void>>();
  private readonly channelValues = new Map<string, unknown>();
  private readonly channelSubscribers = new Map<string, Set<(k: string, v: unknown, s: string) => void>>();
  private readonly gossipBus: ReturnType<typeof createCrossTabGossipBus>;
  private mockVaultKey32: Uint8Array | null = null;

  readonly localKv: LocalKvStoreAdapter;
  readonly statementStore: StatementStoreAdapter;
  readonly chain: DotnsChainAdapter;

  constructor(seedPeers = true) {
    this.localKv = this.createLocalKv();
    this.statementStore = this.createStatementStore();
    this.gossipBus = createCrossTabGossipBus((evt) => {
      if (evt.kind === 'statement') {
        this.topicSubscribers.get(evt.topic2)?.forEach((h) => h(evt.payload, evt.signer));
      } else if (evt.kind === 'channel' && evt.channelKey) {
        const key = evt.channelKey;
        this.channelValues.set(`${evt.topic2}::${key}`, evt.payload);
        this.channelSubscribers.get(evt.topic2)?.forEach((h) => h(key, evt.payload, evt.signer));
      } else if (evt.kind === 'chain-sync') {
        loadPersistedChainState(this.contenthashMap, this.spaceRecords, this.circles);
      }
    });
    this.chain = buildMockChainAdapter({
      contenthashMap: this.contenthashMap,
      spaceRecords: this.spaceRecords,
      circles: this.circles,
      blobStore: this.blobStore,
      getAccount: () => this.currentAccount,
      onMutate: () => {
        savePersistedChainState(this.contenthashMap, this.spaceRecords, this.circles);
        this.gossipBus.post({
          kind: 'chain-sync',
          topic2: 'chain',
          payload: null,
          signer: this.currentAccount?.address ?? DEFAULT_DEV_ADDRESS,
        });
      },
    });
    if (seedPeers) {
      populateMockEcosystemSeed(this.contenthashMap, this.spaceRecords, this.circles);
      loadPersistedChainState(this.contenthashMap, this.spaceRecords, this.circles);
    }
  }

  async connectAccount(preferredAddress?: string): Promise<Result<AccountSession, AppError>> {
    const devRes = await this.devProvider.connect();
    if (!devRes.ok || devRes.value.length === 0) {
      return appErr('HOST_UNAVAILABLE', 'Failed to initialize Substrate sr25519 DevProvider');
    }
    const chosen =
      (preferredAddress ? devRes.value.find((a) => a.address === preferredAddress) : undefined) ??
      devRes.value[0];
    if (!chosen) return appErr('HOST_UNAVAILABLE', 'No dev account available');
    this.activeSignerAccount = chosen;
    const addr = preferredAddress ?? chosen.address;
    const alias = this.deriveContextAlias(addr, CANONICAL_HUB_DOMAIN);
    const keyMat = await deriveAccountX25519Keypair(addr, false);
    this.currentAccount = {
      address: addr,
      displayName: `${chosen.name ?? 'Alice'} (离线模拟账户)`,
      popVerified: true,
      popStanding: 'Member',
      contextAlias: alias,
      x25519PublicKeyHex: keyMat.publicKeyHex,
      isDevFallback: true,
    };
    return ok(this.currentAccount);
  }

  async connectDevTestAccount(preferredAddress?: string): Promise<Result<AccountSession, AppError>> {
    return this.connectAccount(preferredAddress);
  }

  getCurrentAccount(): AccountSession | null {
    return this.currentAccount;
  }

  async setPersonhoodVerified(verified: boolean): Promise<Result<AccountSession, AppError>> {
    if (!this.currentAccount) return appErr('HOST_UNAVAILABLE', 'Connect account first');
    this.currentAccount = { ...this.currentAccount, popVerified: verified, popStanding: verified ? 'Member' : 'NotEnrolled' };
    return ok(this.currentAccount);
  }

  async refreshPersonhoodState(): Promise<Result<AccountSession, AppError>> {
    return this.currentAccount ? ok(this.currentAccount) : appErr('HOST_UNAVAILABLE', 'Connect account first');
  }

  async getEncryptionKeyMaterial(): Promise<Result<EncryptionKeyMaterial, AppError>> {
    if (!this.currentAccount) return appErr('HOST_UNAVAILABLE', 'Connect account first');
    return ok(await deriveAccountX25519Keypair(this.currentAccount.address, false));
  }

  deriveContextAlias(address: string, context: string): string { return deriveRfc0024ProductAlias(address, context); }
  readonly navigatedUrls: string[] = [];

  async navigateTo(url: string): Promise<Result<void, AppError>> {
    this.navigatedUrls.push(url);
    if (typeof window !== 'undefined' && typeof window.open === 'function') window.open(url, '_blank', 'noopener,noreferrer');
    return ok(undefined);
  }

  async ensureRemoteOrigin(url: string): Promise<Result<void, AppError>> {
    const res = await ensureRemoteOriginPermission(url, { isInsideHost: false });
    return res.ok ? ok(undefined) : res;
  }

  async signManifestV2(unsigned: Omit<SpaceManifestV1, 'signature'>): Promise<Result<SpaceManifestV1, AppError>> {
    return signManifestV2WithHostOrSeed(unsigned, { address: this.currentAccount?.address ?? DEFAULT_DEV_ADDRESS, isInsideHost: false, isDevFallback: true });
  }

  getPsNodeControllerIdentity() {
    if (!this.currentAccount) return appErr('HOST_UNAVAILABLE', 'Connect account first');
    return ok(resolvePsNodeControllerIdentity({
      address: this.currentAccount.address, isInsideHost: false, isDevFallback: true,
    }));
  }

  signPsNodeMessage(message: string) {
    if (!this.currentAccount) return Promise.resolve(appErr('HOST_UNAVAILABLE', 'Cannot sign without an active account'));
    return signPsNodeProtocolMessage({
      address: this.currentAccount.address, message, isInsideHost: false, isDevFallback: true,
    });
  }

  setMockVaultKey32(key32: Uint8Array | null): void { this.mockVaultKey32 = key32; }

  async encryptByosSettingsVault(settings: UserByosStorageSettingsV1): Promise<Result<EncryptedByosVaultV1, AppError>> {
    if (!this.mockVaultKey32) return appErr('HOST_UNAVAILABLE', 'MockHostAdapter has no vault entropy configured');
    return encryptByosSettingsWithKey(settings, this.mockVaultKey32);
  }

  async decryptByosSettingsVault(vault: EncryptedByosVaultV1): Promise<Result<UserByosStorageSettingsV1, AppError>> {
    if (!this.mockVaultKey32) return appErr('HOST_UNAVAILABLE', 'MockHostAdapter has no vault entropy configured');
    return decryptByosSettingsWithKey(vault, this.mockVaultKey32);
  }

  async signMessage(message: string): Promise<Result<string, AppError>> {
    if (!this.currentAccount || !this.activeSignerAccount) {
      return appErr('HOST_UNAVAILABLE', 'Cannot sign without an active account');
    }
    try {
      const polkadotSigner = await this.activeSignerAccount.getSigner();
      const sigBytes = await polkadotSigner.signBytes(utf8ToBytes(message));
      return ok(`0x${bytesToHex(sigBytes)}`);
    } catch (cause) {
      return appErr('SIGNATURE_REJECTED', 'sr25519 signing failed', cause);
    }
  }

  private createLocalKv(): LocalKvStoreAdapter {
    return {
      get: async (key) => {
        const mem = this.kvMap.get(key);
        if (mem !== undefined) return ok(mem);
        const persisted = readPersistedKv(key);
        if (persisted !== null) this.kvMap.set(key, persisted);
        return ok(persisted);
      },
      set: async (key, value) => {
        this.kvMap.set(key, value);
        writePersistedKv(key, value);
        return ok(undefined);
      },
      remove: async (key) => {
        this.kvMap.delete(key);
        removePersistedKv(key);
        return ok(undefined);
      },
      getJSON: async <T>(key: string): Promise<Result<T | null, AppError>> => {
        const raw = this.kvMap.get(key) ?? readPersistedKv(key);
        if (raw === undefined || raw === null) return ok(null);
        try {
          return ok(JSON.parse(raw) as T);
        } catch (cause) {
          return appErr('INVALID_SCHEMA', `Corrupt JSON in key "${key}"`, cause);
        }
      },
      setJSON: async <T>(key: string, value: T): Promise<Result<void, AppError>> => {
        const str = JSON.stringify(value);
        this.kvMap.set(key, str);
        writePersistedKv(key, str);
        return ok(undefined);
      },
    };
  }

  private createStatementStore(): StatementStoreAdapter {
    return {
      publish: async <T>(topic2: string, payload: T) => {
        const guard = assertStatementSize(payload);
        if (!guard.ok) return guard;
        const signer = this.currentAccount?.address ?? DEFAULT_DEV_ADDRESS;
        this.topicSubscribers.get(topic2)?.forEach((h) => h(payload, signer));
        this.gossipBus.post({ kind: 'statement', topic2, payload, signer });
        return ok(guard.value);
      },
      subscribe: <T>(
        topic2: string,
        handler: (payload: T, signerAddress: string) => void
      ): StatementSubscription => {
        const subs = this.topicSubscribers.get(topic2) ?? new Set();
        this.topicSubscribers.set(topic2, subs);
        const wrapped = (p: unknown, s: string) => handler(p as T, s);
        subs.add(wrapped);
        return { unsubscribe: () => subs.delete(wrapped) };
      },
      writeChannel: async <T>(topic2: string, channelKey: string, payload: T) => {
        const guard = assertStatementSize(payload);
        if (!guard.ok) return guard;
        const signer = this.currentAccount?.address ?? DEFAULT_DEV_ADDRESS;
        this.channelValues.set(`${topic2}::${channelKey}`, payload);
        this.channelSubscribers.get(topic2)?.forEach((h) => h(channelKey, payload, signer));
        this.gossipBus.post({ kind: 'channel', topic2, channelKey, payload, signer });
        return ok(guard.value);
      },
      readChannel: <T>(topic2: string, channelKey: string) =>
        ok((this.channelValues.get(`${topic2}::${channelKey}`) as T | undefined) ?? null),
      onChannelChange: <T>(
        topic2: string,
        handler: (channelKey: string, value: T, signerAddress: string) => void
      ): StatementSubscription => {
        const subs = this.channelSubscribers.get(topic2) ?? new Set();
        this.channelSubscribers.set(topic2, subs);
        const wrapped = (k: string, v: unknown, s: string) => handler(k, v as T, s);
        subs.add(wrapped);
        return { unsubscribe: () => subs.delete(wrapped) };
      },
    };
  }
}
