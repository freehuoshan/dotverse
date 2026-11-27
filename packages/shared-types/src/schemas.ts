/** Canonical versioned data schemas (Single Source of Truth aligned with docs/DATA_SCHEMAS.md). */
import type { EncryptedByosVaultV1 } from './byos-vault.js';
export type { EncryptedByosVaultV1 };
export type StorageDriverType = 'arweave' | 'ipfs' | 'r2' | 'gdrive' | 'ps-node';
export type SpaceTheme = 'serif-light' | 'minimal-dark' | 'forest';
export type ContentType = 'post' | 'article' | 'video' | 'book_note' | 'book_list' | 'media_post';
export type ContentFeedCategory = 'post' | 'article' | 'video';
export type VideoOrientation = 'landscape' | 'portrait';
export type ContentVisibility = 'public' | 'circle' | 'private';
export type R2AuthMode = 's3' | 'worker';
/** People Chain (@parity/product-sdk-individuality) 7-state union tag + Asset Hub DotNS PoP attestation */
export type PersonhoodStandingTag =
  | 'NotEnrolled' | 'Lite' | 'Candidate' | 'MembershipReady'
  | 'Member' | 'Caution' | 'Suspended' | 'DotnsAttested';

export interface CircleMemberKeyRecordV1 {
  readonly address: string;
  readonly x25519PublicKeyHex: string;
  readonly displayName?: string;
  readonly joinedAt: number;
}

export interface SpaceProfileV1 {
  readonly displayName: string;
  readonly bio: string;
  readonly avatarUri?: string;
  readonly theme: SpaceTheme;
  readonly interests: readonly string[];
  readonly readingNow?: readonly string[];
}

export interface SpaceStorageConfigV1 {
  readonly primaryDriver: StorageDriverType;
  readonly publicGatewayPrefix: string;
}
export interface UserByosStorageSettingsV1 {
  readonly driverType: StorageDriverType;
  readonly mode: 'byos' | 'trial-mirror';
  readonly publicGatewayPrefix: string;
  readonly uploadEndpoint?: string;
  readonly authorizationToken?: string;
  readonly r2AuthMode?: R2AuthMode;
  readonly r2AccessKeyId?: string;
  readonly r2SecretAccessKey?: string;
  readonly psNodeSpaceId?: string;
  readonly syncVaultAcrossDevices?: boolean;
  readonly updatedAt: number;
}

export interface ContentIndexEntryV1 {
  readonly id: string;
  readonly type: ContentType;
  readonly title: string;
  readonly summary: string;
  readonly tags: readonly string[];
  readonly contentHash: string;
  readonly contentUri: string;
  readonly mediaPreviewUri?: string;
  readonly videoOrientation?: VideoOrientation;
  readonly visibility: ContentVisibility;
  readonly circleId?: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface CircleMembershipEntryV1 {
  readonly circleId: string;
  readonly name: string;
  readonly role: 'owner' | 'moderator' | 'member';
  readonly joinedAt: number;
}

export interface SpaceManifestV1 {
  readonly schemaVersion: 1;
  readonly dotName: string;
  readonly ownerAddress: string;
  readonly personhoodVerified: boolean;
  readonly personhoodContextAlias?: string;
  readonly encryptionPublicKey?: string;
  readonly profile: SpaceProfileV1;
  readonly storageConfig: SpaceStorageConfigV1;
  readonly items: readonly ContentIndexEntryV1[];
  readonly circles: readonly CircleMembershipEntryV1[];
  readonly redirectTo?: string;
  readonly updatedAt: number;
  readonly signature: string;
  /** V2.0 monotonic sequence for rollback & multi-device conflict detection (ADR-008/009). */
  readonly manifestSeq?: number;
  /** V2.0 order-independent SHA-256 digest of all manifest items (VF-21). */
  readonly stateDigest?: string;
  /** V2.0 signature algorithm spec; omitted on v1.8.0 legacy manifests. */
  readonly signatureSpec?: 'dotverse-jcs-ed25519-v2' | 'dotverse-jcs-sr25519-v2' | 'legacy-v1';
  /** V2.0 public key (`ed25519:<64hex>` or `sr25519:<64hex>`) for offline verification. */
  readonly signerPublicKey?: string;
  /** Optional offline second recovery public key (`ed25519:<64hex>`). */
  readonly recoveryPublicKey?: string;
  /** Optional E2EE cross-device BYOS config vault encrypted strictly via Host RFC-0007 deriveEntropy. */
  readonly encryptedByosVault?: EncryptedByosVaultV1;
}

export interface AttachmentRefV1 {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly contentHash: string;
  readonly uri: string;
}

export interface ArticleDocumentV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly authorDotName: string;
  readonly authorAddress: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly tags: readonly string[];
  readonly markdownBody: string;
  readonly references?: readonly string[];
  readonly attachments?: readonly AttachmentRefV1[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface BookHighlightV1 {
  readonly quote: string;
  readonly location?: string;
  readonly comment?: string;
}

export interface BookNoteDocumentV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly authorDotName: string;
  readonly authorAddress: string;
  readonly bookIdentifier: string;
  readonly bookTitle: string;
  readonly bookAuthor: string;
  readonly rating?: 1 | 2 | 3 | 4 | 5;
  readonly highlights: readonly BookHighlightV1[];
  readonly markdownReview: string;
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface RecipientKeyBoxV1 {
  readonly recipientAddress: string;
  readonly recipientX25519PubKey: string;
  readonly wrappedDekHex: string;
  readonly wrapNonceHex: string;
}

export interface EncryptedPayloadEnvelopeV1 {
  readonly schemaVersion: 1;
  readonly algorithm: 'X25519-AES-256-GCM';
  readonly circleId: string;
  readonly ephemeralPubKey: string;
  readonly nonce: string;
  readonly ciphertext: string;
  readonly recipientKeyBoxes: readonly RecipientKeyBoxV1[];
}

/** Statement Store Payloads (strictly <= 512 bytes when JSON-serialized) */
export interface PresenceStateV1 {
  readonly v: 1;
  readonly s: 'online' | 'reading' | 'away';
  readonly r?: string;
  readonly ts: number;
}

export interface SpaceUpdateSignalV1 {
  readonly v: 1;
  readonly dot: string;
  readonly cid: string;
  readonly tags: readonly string[];
  readonly ts: number;
}

export interface CircleChatStatementV1 {
  readonly v: 1;
  readonly id: string;
  readonly text: string;
  readonly replyTo?: string;
  readonly ts: number;
}

/** Asset Hub ISpaceRegistry on-chain record representations */
export interface SpaceRecordV1 {
  readonly owner: string;
  readonly dotNode: string;
  readonly dotName: string;
  readonly manifestUri: string;
  readonly interestsBloom: string;
  readonly popVerified: boolean;
  readonly updatedAt: number;
}

export interface CircleRecordV1 {
  readonly circleId: string;
  readonly creator: string;
  readonly name: string;
  readonly topicTag: string;
  readonly requirePoP: boolean;
  readonly maxMembers: number;
  readonly memberCount: number;
  readonly createdAt: number;
}

/** F-12: Structured Book List Document (book_list) */
export interface BookListItemV1 {
  readonly title: string;
  readonly author: string;
  readonly status: 'reading' | 'completed' | 'wishlist';
  readonly comment?: string;
}

export interface BookListDocumentV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly authorDotName: string;
  readonly authorAddress: string;
  readonly title: string;
  readonly description: string;
  readonly books: readonly BookListItemV1[];
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** F-12: Media Post Document (media_post — legacy compatible, grouped under 'post') */
export interface MediaPostDocumentV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly authorDotName: string;
  readonly authorAddress: string;
  readonly title: string;
  readonly captionMarkdown: string;
  readonly mediaItems: readonly AttachmentRefV1[];
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** v1.3: Short Post / Microblog Document (post — X/Twitter & Xiaohongshu style, no title required) */
export interface ShortPostDocumentV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly authorDotName: string;
  readonly authorAddress: string;
  readonly bodyMarkdown: string;
  readonly mediaItems: readonly AttachmentRefV1[];
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** v1.3: Video Post Document (video — YouTube 16:9 landscape & Douyin/TikTok 9:16 portrait) */
export interface VideoPostDocumentV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly authorDotName: string;
  readonly authorAddress: string;
  readonly title: string;
  readonly descriptionMarkdown: string;
  readonly videoUri: string;
  readonly videoMimeType?: string;
  readonly posterUri?: string;
  readonly orientation: VideoOrientation;
  readonly durationSeconds?: number;
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** F-21: Standardized AI Agent Discovery Feed */
export interface AgentSpaceSemanticEntryV1 {
  readonly dotName: string;
  readonly ownerAddress: string;
  readonly displayName: string;
  readonly bio: string;
  readonly popVerified: boolean;
  readonly manifestUri: string;
  readonly manifestSignatureValid: boolean;
  readonly primaryDriver: StorageDriverType;
  readonly interests: readonly string[];
  readonly readingNow: readonly string[];
  readonly itemCount: number;
  readonly similarityScore: number;
}

export interface AgentDiscoveryFeedV1 {
  readonly schemaVersion: 1;
  readonly generatedAt: number;
  readonly hubDomain: string;
  readonly queryTags: readonly string[];
  readonly totalVerifiedSpaces: number;
  readonly spaces: readonly AgentSpaceSemanticEntryV1[];
}
