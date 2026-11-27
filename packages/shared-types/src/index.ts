export {
  appErr,
  err,
  mapResult,
  ok,
  unwrapOr,
  type AppError,
  type ErrorCode,
  type Result,
} from './result.js';

export type {
  AgentDiscoveryFeedV1,
  AgentSpaceSemanticEntryV1,
  ArticleDocumentV1,
  AttachmentRefV1,
  BookHighlightV1,
  BookListDocumentV1,
  BookListItemV1,
  BookNoteDocumentV1,
  CircleChatStatementV1,
  CircleMemberKeyRecordV1,
  CircleMembershipEntryV1,
  CircleRecordV1,
  ContentFeedCategory,
  ContentIndexEntryV1,
  ContentType,
  ContentVisibility,
  EncryptedPayloadEnvelopeV1,
  MediaPostDocumentV1,
  PersonhoodStandingTag,
  PresenceStateV1,
  R2AuthMode,
  RecipientKeyBoxV1,
  ShortPostDocumentV1,
  SpaceManifestV1,
  SpaceProfileV1,
  SpaceRecordV1,
  SpaceStorageConfigV1,
  SpaceTheme,
  SpaceUpdateSignalV1,
  StorageDriverType,
  UserByosStorageSettingsV1,
  VideoOrientation,
  VideoPostDocumentV1,
} from './schemas.js';

export {
  validateEncryptedByosVaultV1,
  type EncryptedByosVaultV1,
} from './byos-vault.js';

export {
  ALLOWED_EXTERNAL_GATEWAY_PATTERNS,
  ONCHAIN_TRIAL_BLOB_MAX_BYTES,
  STATEMENT_MAX_BYTES,
  assertStatementSize,
  getUtf8ByteLength,
  validateArticleDocumentV1,
  validateBookNoteDocumentV1,
  validateExternalGatewayUrl,
  validateSpaceManifestV1,
} from './guards.js';

export {
  getStorageDriverCapabilities,
  isPrivateOrUnsafeHostname,
  validateDynamicExternalUrl,
  validateStorageUrlOrCanonicalUri,
  type DynamicUrlGuardOptions,
  type StorageDriverCapabilities,
  type ValidatedDynamicOrigin,
} from './dynamic-url-guard.js';

export {
  FlightRecorder,
  redactSensitiveValue,
  type FlightEventLevel,
  type FlightEventV1,
  type FlightSnapshotV1,
} from './flight-recorder.js';

export {
  buildDomainSigningInput,
  buildManifestStateDigestInput,
  canonicalizeJson,
  type ManifestSignatureSpec,
  type SigningObjectDomain,
} from './canonical-json.js';

export {
  canonicalizeManifestForSigning,
  classifyContentCategory,
  validateBookListDocumentV1,
  validateMediaPostDocumentV1,
  validateShortPostDocumentV1,
  validateVideoPostDocumentV1,
  verifySpaceManifestSignature,
} from './m3-validators.js';
