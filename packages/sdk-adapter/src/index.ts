export type {
  AccountSession,
  AdapterMode,
  CreateCircleParams,
  DotnsChainAdapter,
  EncryptionKeyMaterial,
  LocalKvStoreAdapter,
  PolkadotProductAdapter,
  PsNodeControllerIdentity,
  PsNodeSignatureReceipt,
  RegisterSubnameParams,
  StandaloneDotSetupParams,
  StatementStoreAdapter,
  StatementSubscription,
  UpdateSpacePointerParams,
} from './types.js';

export {
  deriveAccountX25519Keypair,
  deriveRfc0024ProductAlias,
  isSameAccountAddress,
  resolveHostRingVrfAlias,
  resolvePeopleChainStanding,
} from './host-individuality.js';

export {
  CANONICAL_HUB_DOMAIN,
  DEVNET_TEST_ACCOUNTS,
  DOTNS_ADDRESSES,
  DOTNS_IPFS_CONTENTHASH_PREFIX,
  DOT_TLD,
  POP_STATUS,
  SHARED_PRODUCT_ICON_CID,
  SHARED_SPACE_VIEWER_DOMAIN,
  SHARED_SPACE_VIEWER_GATEWAY_URL,
  SHARED_TEMPLATE_CID,
  aesGcmDecrypt,
  aesGcmEncrypt,
  blake2b256,
  boxDecrypt,
  boxEncrypt,
  buildSpaceUrls,
  bytesToHex,
  computeInterestsBloom,
  computeNamehash,
  computeUriHashHex,
  concatBytes,
  decodeDotnsContenthash,
  deriveContextAliasDeterministically,
  deterministicHash256Hex,
  encodeDotnsContenthash,
  hexToBytes,
  keccak256,
  matchesInterestsBloom,
  nacl,
  randomBytes,
  sha256,
  utf8ToBytes,
  validateStandaloneDotLabel,
} from './dotns-utils.js';

export {
  DotnsBindingService,
  type BindSubnameSpaceInput,
  type PublishSpaceSnapshotInput,
  type UpgradeStandaloneDotInput,
} from './dotns-binding-service.js';

export { MockHostAdapter } from './mock-host-adapter.js';
export { detectHostProductDomain, toCanonicalProductId } from './host-kv-wrapper.js';
export {
  decodeV1CreateTransactionResponse,
  encodeV1CreateTransactionFrame,
} from './truapi-v1-compat.js';
export {
  HostSdkAdapter,
  createProductAdapter,
  type TrUApiBridge,
} from './host-sdk-adapter.js';
export {
  buildDotVersePocketCardFace,
  syncPocketKnowledgeCard,
  requestPocketKnowledgeCard,
  type PocketCardValidationReceipt,
} from './host-pocket-card.js';
export {
  computeManifestStateDigest,
  prepareManifestV2ForSr25519,
  signManifestV2Ed25519,
  verifyManifestV2,
  type ManifestVerificationReceipt,
} from './manifest-crypto.js';
export {
  decryptByosSettingsWithKey,
  deriveStrictHostByosVaultKey,
  encryptByosSettingsWithKey,
} from './byos-vault-crypto.js';
export {
  clearGrantedRemoteOriginsCache,
  ensureRemoteOriginPermission,
  isRemoteOriginSessionGranted,
  type RemoteOriginGrantReceipt,
  type RemoteOriginGrantStatus,
} from './host-remote-permission.js';
