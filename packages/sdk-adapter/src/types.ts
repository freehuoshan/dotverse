import type {
  AppError,
  CircleMemberKeyRecordV1,
  CircleRecordV1,
  EncryptedByosVaultV1,
  PersonhoodStandingTag,
  Result,
  SpaceManifestV1,
  SpaceRecordV1,
  UserByosStorageSettingsV1,
} from '@research/shared-types';

import type {
  PsNodeControllerIdentity,
  PsNodeSignatureReceipt,
} from './ps-node-signer.js';

export type { PsNodeControllerIdentity, PsNodeSignatureReceipt };

export type AdapterMode = 'host' | 'mock';

export interface EncryptionKeyMaterial {
  readonly publicKeyHex: string;
  readonly privateKeyHex: string;
  readonly source: 'host-entropy' | 'session-seed';
}

export interface AccountSession {
  readonly address: string;
  readonly displayName: string;
  readonly popVerified: boolean;
  readonly popStanding?: PersonhoodStandingTag;
  readonly primaryUsername?: string;
  readonly contextAlias: string;
  readonly x25519PublicKeyHex: string;
  readonly isDevFallback?: boolean;
}

export interface LocalKvStoreAdapter {
  get(key: string): Promise<Result<string | null, AppError>>;
  set(key: string, value: string): Promise<Result<void, AppError>>;
  remove(key: string): Promise<Result<void, AppError>>;
  getJSON<T>(key: string): Promise<Result<T | null, AppError>>;
  setJSON<T>(key: string, value: T): Promise<Result<void, AppError>>;
}

export interface StatementSubscription {
  unsubscribe(): void;
}

export interface StatementStoreAdapter {
  publish<T>(
    topic2: string,
    payload: T,
    ttlSeconds?: number
  ): Promise<Result<number, AppError>>;
  subscribe<T>(
    topic2: string,
    handler: (payload: T, signerAddress: string) => void
  ): StatementSubscription;
  writeChannel<T>(
    topic2: string,
    channelKey: string,
    payload: T
  ): Promise<Result<number, AppError>>;
  readChannel<T>(topic2: string, channelKey: string): Result<T | null, AppError>;
  onChannelChange<T>(
    topic2: string,
    handler: (channelKey: string, value: T, signerAddress: string) => void
  ): StatementSubscription;
}

export interface RegisterSubnameParams {
  readonly parentDomain: string;
  readonly label: string;
  readonly ownerAddress: string;
  readonly initialManifestUri: string;
  readonly interestsBloom: string;
}

export interface UpdateSpacePointerParams {
  readonly dotNode: string;
  readonly dotName: string;
  readonly manifestUri: string;
  readonly interestsBloom: string;
}

export interface StandaloneDotSetupParams {
  readonly dotName: string;
  readonly displayName: string;
  readonly description: string;
  readonly manifestUri: string;
  readonly interestsBloom: string;
  readonly contenthashHex: string;
  readonly onProgress?: (step: string) => void;
}

export interface CreateCircleParams {
  readonly name: string;
  readonly topicTag: string;
  readonly requirePoP: boolean;
  readonly maxMembers: number;
}

export interface DotnsChainAdapter {
  getContenthash(dotNode: string): Promise<Result<string | null, AppError>>;
  setContenthash(
    dotNode: string,
    contenthashHex: string
  ): Promise<Result<string, AppError>>;
  registerSubname(
    params: RegisterSubnameParams
  ): Promise<Result<SpaceRecordV1, AppError>>;
  updateSpacePointer(
    params: UpdateSpacePointerParams
  ): Promise<Result<SpaceRecordV1, AppError>>;
  registerAndConfigureStandaloneDot(
    params: StandaloneDotSetupParams
  ): Promise<Result<SpaceRecordV1, AppError>>;
  putContentBlob(uri: string, jsonPayload: string): Promise<Result<void, AppError>>;
  getContentBlob(uri: string): Promise<Result<string | null, AppError>>;
  getSpaceRecord(
    dotNode: string
  ): Promise<Result<SpaceRecordV1 | null, AppError>>;
  listSpaceRecords(): Promise<Result<readonly SpaceRecordV1[], AppError>>;
  createCircle(
    params: CreateCircleParams
  ): Promise<Result<CircleRecordV1, AppError>>;
  joinCircle(circleId: string): Promise<Result<CircleRecordV1, AppError>>;
  listCircles(): Promise<Result<readonly CircleRecordV1[], AppError>>;
  getCircleMembers(
    circleId: string
  ): Promise<Result<readonly CircleMemberKeyRecordV1[], AppError>>;
}

export interface PolkadotProductAdapter {
  readonly mode: AdapterMode;
  connectAccount(
    preferredAddress?: string
  ): Promise<Result<AccountSession, AppError>>;
  connectDevTestAccount?(
    preferredAddress?: string
  ): Promise<Result<AccountSession, AppError>>;
  getCurrentAccount(): AccountSession | null;
  setPersonhoodVerified(
    verified: boolean
  ): Promise<Result<AccountSession, AppError>>;
  refreshPersonhoodState?(): Promise<Result<AccountSession, AppError>>;
  getEncryptionKeyMaterial(): Promise<Result<EncryptionKeyMaterial, AppError>>;
  deriveContextAlias(address: string, context: string): string;
  signMessage(message: string): Promise<Result<string, AppError>>;
  getPsNodeControllerIdentity?(): Result<PsNodeControllerIdentity, AppError>;
  signPsNodeMessage?(message: string): Promise<Result<PsNodeSignatureReceipt, AppError>>;
  signManifestV2?(
    unsigned: Omit<SpaceManifestV1, 'signature'>
  ): Promise<Result<SpaceManifestV1, AppError>>;
  encryptByosSettingsVault?(
    settings: UserByosStorageSettingsV1
  ): Promise<Result<EncryptedByosVaultV1, AppError>>;
  decryptByosSettingsVault?(
    vault: EncryptedByosVaultV1
  ): Promise<Result<UserByosStorageSettingsV1, AppError>>;
  navigateTo(url: string): Promise<Result<void, AppError>>;
  ensureRemoteOrigin?(url: string): Promise<Result<void, AppError>>;
  readonly localKv: LocalKvStoreAdapter;
  readonly statementStore: StatementStoreAdapter;
  readonly chain: DotnsChainAdapter;
}
