import {
  appErr, ok, type AppError, type EncryptedByosVaultV1,
  type Result, type SpaceManifestV1, type UserByosStorageSettingsV1,
} from '@research/shared-types';
import { getAccountsProvider, isInsideContainerSync } from '@parity/product-sdk-host';
import { DevProvider, SignerManager, type SignerAccount } from '@parity/product-sdk-signer';
import type { PolkadotClient } from 'polkadot-api';
import { CANONICAL_HUB_DOMAIN, DEVNET_TEST_ACCOUNTS } from './dotns-utils.js';
import { HostChainAdapter } from './host-chain-adapter.js';
import {
  deriveAccountX25519Keypair,
  deriveRfc0024ProductAlias,
  resolveHostRingVrfAlias,
  resolvePeopleChainStanding,
  signMessageViaHostEntropyOrSigner,
} from './host-individuality.js';
import { buildHostKvWrapper, detectHostProductDomain, navigateViaHost, toCanonicalProductId } from './host-kv-wrapper.js';
import { ensureRemoteOriginPermission } from './host-remote-permission.js';
import { signManifestV2WithHostOrSeed } from './manifest-crypto.js';
import { decryptByosSettingsWithKey, deriveStrictHostByosVaultKey, encryptByosSettingsWithKey } from './byos-vault-crypto.js';
import { resolvePsNodeControllerIdentity, signPsNodeProtocolMessage } from './ps-node-signer.js';
import { HostReviveClient } from './host-revive-client.js';
import { HostStatementAdapter } from './host-statement-adapter.js';
import { MockHostAdapter } from './mock-host-adapter.js';
import { createDualVersionHostSigner } from './truapi-v1-compat.js';
import type {
  AccountSession,
  DotnsChainAdapter,
  EncryptionKeyMaterial,
  LocalKvStoreAdapter,
  PolkadotProductAdapter,
  StatementStoreAdapter,
} from './types.js';

export interface TrUApiBridge {
  readonly isAvailable: boolean;
  request<T>(method: string, params?: unknown): Promise<T>;
}

export class HostSdkAdapter implements PolkadotProductAdapter {
  readonly mode = 'host' as const;
  private readonly customBridge: TrUApiBridge | null | undefined;
  private readonly fallbackKvDelegate: MockHostAdapter;
  private readonly reviveClient: HostReviveClient;
  private signerManager: SignerManager | null = null;
  private hostSignerAccount: SignerAccount | null = null;
  private activeSession: AccountSession | null = null;
  private activeKeyMaterial: EncryptionKeyMaterial | null = null;
  private resolvedDappName: string = CANONICAL_HUB_DOMAIN;

  readonly localKv: LocalKvStoreAdapter;
  readonly statementStore: StatementStoreAdapter;
  readonly chain: DotnsChainAdapter;

  constructor(customBridge?: TrUApiBridge | null, injectedChainClient?: PolkadotClient) {
    this.customBridge = customBridge;
    this.fallbackKvDelegate = new MockHostAdapter(false);
    this.localKv = buildHostKvWrapper(
      () => this.isInsideHostContainer(),
      this.fallbackKvDelegate.localKv
    );
    this.statementStore = new HostStatementAdapter(
      () => this.activeSession?.address ?? 'anonymous'
    );
    this.reviveClient = new HostReviveClient(injectedChainClient);
    this.chain = new HostChainAdapter(this.reviveClient, {
      getSession: () => this.activeSession,
      getTxSigner: async () => {
        if (this.activeSession?.isDevFallback && this.hostSignerAccount) {
          return this.hostSignerAccount.getSigner();
        }
        if (this.hostSignerAccount?.publicKey && this.isInsideHostContainer()) {
          const base = this.signerManager?.getSigner() ?? this.hostSignerAccount.getSigner();
          return createDualVersionHostSigner(
            this.hostSignerAccount.publicKey,
            this.resolvedDappName,
            (data) => base.signBytes(data)
          );
        }
        return this.signerManager?.getSigner() ?? this.hostSignerAccount?.getSigner() ?? null;
      },
    });
  }

  isInsideHostContainer(): boolean {
    if (this.customBridge !== undefined) {
      return this.customBridge !== null && this.customBridge.isAvailable;
    }
    return isInsideContainerSync();
  }

  private ensureSignerManager(dappName: string): SignerManager {
    if (!this.signerManager) {
      this.signerManager = new SignerManager({ dappName });
    }
    return this.signerManager;
  }

  private async buildSession(
    account: SignerAccount,
    isDevFallback = false
  ): Promise<AccountSession> {
    this.hostSignerAccount = account;
    const [alias, popInfo, keyMat] = await Promise.all([
      resolveHostRingVrfAlias(account.address, this.resolvedDappName),
      resolvePeopleChainStanding(account.address),
      deriveAccountX25519Keypair(account.address, !isDevFallback),
    ]);
    this.activeKeyMaterial = keyMat;
    const preset = DEVNET_TEST_ACCOUNTS.find((a) => a.address === account.address);
    const session: AccountSession = {
      address: account.address,
      displayName: isDevFallback
        ? preset?.label ?? `${account.name ?? 'Curator'} (Devnet 链上测试账户)`
        : popInfo.primaryUsername ?? account.name ?? 'Polkadot Host Account',
      popVerified: popInfo.popVerified,
      popStanding: popInfo.popStanding,
      ...(popInfo.primaryUsername ? { primaryUsername: popInfo.primaryUsername } : {}),
      contextAlias: popInfo.chainAlias ?? alias,
      x25519PublicKeyHex: keyMat.publicKeyHex,
      isDevFallback,
    };
    this.activeSession = session;
    return session;
  }

  async connectAccount(preferredAddress?: string): Promise<Result<AccountSession, AppError>> {
    if (!this.isInsideHostContainer()) {
      return appErr('HOST_UNAVAILABLE', 'Polkadot Host container (TrUAPI) is not detected in this runtime environment');
    }
    if (this.customBridge) {
      try {
        const session = await this.customBridge.request<AccountSession>('host_connectAccount', { preferredAddress });
        this.activeSession = session;
        return ok(session);
      } catch (cause) {
        return appErr('HOST_UNAVAILABLE', 'Host bridge connect failed', cause);
      }
    }
    try {
      const liveDomain = (await detectHostProductDomain()) ?? CANONICAL_HUB_DOMAIN;
      const canonicalDomain = toCanonicalProductId(liveDomain);
      this.resolvedDappName = canonicalDomain;
      const manager = this.ensureSignerManager(canonicalDomain);
      let connRes = await manager.connect('host');
      if (!connRes.ok || connRes.value.length === 0) {
        const accProv = await getAccountsProvider().catch(() => null);
        if (accProv) {
          await accProv.requestLogin('Connect to DotVerse personal .dot space').match(() => null, () => null);
          connRes = await manager.connect('host');
        }
      }
      if (!connRes.ok || connRes.value.length === 0) {
        return appErr('HOST_UNAVAILABLE', '请在右上角点击 Sign in 登录波卡钱包，或点击「使用内置 Devnet 链上测试账户」直接发起真实链上交易');
      }
      const chosen = (preferredAddress ? connRes.value.find((a) => a.address === preferredAddress) : undefined) ?? connRes.value[0];
      if (!chosen) return appErr('HOST_UNAVAILABLE', 'Selected Host account not found');
      manager.selectAccount(chosen.address);
      return ok(await this.buildSession(chosen, false));
    } catch (cause) {
      return appErr('HOST_UNAVAILABLE', 'Failed to connect wallet via Polkadot Host SignerManager', cause);
    }
  }

  async connectDevTestAccount(preferredAddress?: string): Promise<Result<AccountSession, AppError>> {
    try {
      const devProv = new DevProvider({ names: DEVNET_TEST_ACCOUNTS.map((a) => a.key) });
      const devRes = await devProv.connect();
      if (!devRes.ok || devRes.value.length === 0) {
        return appErr('HOST_UNAVAILABLE', 'Failed to initialize Devnet sr25519 accounts');
      }
      const chosen = (preferredAddress ? devRes.value.find((a) => a.address === preferredAddress) : undefined) ?? devRes.value[0];
      if (!chosen) return appErr('HOST_UNAVAILABLE', 'Requested Devnet test account not found');
      return ok(await this.buildSession(chosen, true));
    } catch (cause) {
      return appErr('HOST_UNAVAILABLE', 'Devnet test account connection failed', cause);
    }
  }

  getCurrentAccount(): AccountSession | null {
    return this.activeSession;
  }

  async setPersonhoodVerified(verified: boolean): Promise<Result<AccountSession, AppError>> {
    if (!this.activeSession) return appErr('HOST_UNAVAILABLE', 'No active session');
    this.activeSession = { ...this.activeSession, popVerified: verified, popStanding: verified ? 'Member' : 'NotEnrolled' };
    return ok(this.activeSession);
  }

  async refreshPersonhoodState(): Promise<Result<AccountSession, AppError>> {
    if (!this.activeSession) return appErr('HOST_UNAVAILABLE', 'No active session');
    const popInfo = await resolvePeopleChainStanding(this.activeSession.address, this.reviveClient);
    this.activeSession = {
      ...this.activeSession, popVerified: popInfo.popVerified, popStanding: popInfo.popStanding,
      ...(popInfo.primaryUsername ? { primaryUsername: popInfo.primaryUsername } : {}),
    };
    return ok(this.activeSession);
  }

  async getEncryptionKeyMaterial(): Promise<Result<EncryptionKeyMaterial, AppError>> {
    if (!this.activeSession) return appErr('HOST_UNAVAILABLE', 'Connect account before deriving encryption keys');
    if (!this.activeKeyMaterial) {
      this.activeKeyMaterial = await deriveAccountX25519Keypair(this.activeSession.address, !this.activeSession.isDevFallback);
    }
    return ok(this.activeKeyMaterial);
  }

  deriveContextAlias(address: string, context: string): string { return deriveRfc0024ProductAlias(address, context); }
  async navigateTo(url: string): Promise<Result<void, AppError>> { return navigateViaHost(url, this.isInsideHostContainer()); }
  async ensureRemoteOrigin(url: string): Promise<Result<void, AppError>> {
    const res = await ensureRemoteOriginPermission(url, { isInsideHost: this.isInsideHostContainer() });
    return res.ok ? ok(undefined) : res;
  }

  async signManifestV2(unsigned: Omit<SpaceManifestV1, 'signature'>): Promise<Result<SpaceManifestV1, AppError>> {
    if (!this.activeSession) return appErr('HOST_UNAVAILABLE', 'Connect account before signing');
    return signManifestV2WithHostOrSeed(unsigned, {
      address: this.activeSession.address, isInsideHost: this.isInsideHostContainer(),
      ...(this.activeSession.isDevFallback !== undefined ? { isDevFallback: this.activeSession.isDevFallback } : {}),
    });
  }

  getPsNodeControllerIdentity() {
    if (!this.activeSession) return appErr('HOST_UNAVAILABLE', 'Connect account first');
    return ok(resolvePsNodeControllerIdentity({
      address: this.activeSession.address, isInsideHost: this.isInsideHostContainer(),
      ...(this.activeSession.isDevFallback !== undefined ? { isDevFallback: this.activeSession.isDevFallback } : {}),
      hostSignerAccount: this.hostSignerAccount,
    }));
  }

  signPsNodeMessage(message: string) {
    if (!this.activeSession) return Promise.resolve(appErr('HOST_UNAVAILABLE', 'Connect account before signing'));
    return signPsNodeProtocolMessage({
      address: this.activeSession.address, message, isInsideHost: this.isInsideHostContainer(),
      ...(this.activeSession.isDevFallback !== undefined ? { isDevFallback: this.activeSession.isDevFallback } : {}),
      signerManager: this.signerManager, hostSignerAccount: this.hostSignerAccount,
    });
  }

  async encryptByosSettingsVault(settings: UserByosStorageSettingsV1): Promise<Result<EncryptedByosVaultV1, AppError>> {
    if (!this.activeSession) return appErr('HOST_UNAVAILABLE', 'Connect account before encrypting vault');
    const key = await deriveStrictHostByosVaultKey({
      address: this.activeSession.address, isInsideHost: this.isInsideHostContainer(),
      ...(this.activeSession.isDevFallback !== undefined ? { isDevFallback: this.activeSession.isDevFallback } : {}),
    });
    return key.ok ? encryptByosSettingsWithKey(settings, key.value) : key;
  }

  async decryptByosSettingsVault(vault: EncryptedByosVaultV1): Promise<Result<UserByosStorageSettingsV1, AppError>> {
    if (!this.activeSession) return appErr('HOST_UNAVAILABLE', 'Connect account before decrypting vault');
    const key = await deriveStrictHostByosVaultKey({
      address: this.activeSession.address, isInsideHost: this.isInsideHostContainer(),
      ...(this.activeSession.isDevFallback !== undefined ? { isDevFallback: this.activeSession.isDevFallback } : {}),
    });
    return key.ok ? decryptByosSettingsWithKey(vault, key.value) : key;
  }

  async signMessage(message: string): Promise<Result<string, AppError>> {
    if (!this.activeSession) {
      return appErr('HOST_UNAVAILABLE', 'Connect account before signing');
    }
    if (this.customBridge) {
      try {
        const sig = await this.customBridge.request<string>('host_signMessage', {
          address: this.activeSession.address,
          message,
        });
        return ok(sig);
      } catch (cause) {
        return appErr('SIGNATURE_REJECTED', 'Host bridge signature rejected', cause);
      }
    }
    return signMessageViaHostEntropyOrSigner({
      address: this.activeSession.address,
      ...(this.activeSession.isDevFallback !== undefined
        ? { isDevFallback: this.activeSession.isDevFallback }
        : {}),
      isInsideHost: this.isInsideHostContainer(),
      message,
      signerManager: this.signerManager,
      hostSignerAccount: this.hostSignerAccount,
    });
  }
}

export function createProductAdapter(options?: {
  readonly mode?: 'auto' | 'host' | 'mock';
  readonly seedPeers?: boolean;
}): PolkadotProductAdapter {
  const mode = options?.mode ?? 'auto';
  if (mode === 'mock') {
    return new MockHostAdapter(options?.seedPeers ?? true);
  }
  if (mode === 'host' || isInsideContainerSync()) {
    return new HostSdkAdapter();
  }
  return new MockHostAdapter(options?.seedPeers ?? true);
}
