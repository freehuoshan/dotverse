# 核心数据结构与协议契约（DATA_SCHEMAS）

> **单一真实来源（Single Source of Truth）：** 本文档锁定所有跨模块共享的 TypeScript 数据结构、Statement Store 512 字节负载约束以及 Asset Hub 智能合约接口。所有结构在 `packages/shared-types` 中落地，任何字段修改必须同步更新本文档版本号与 Schema 校验器。

---

## 1. 通用基础类型与错误处理（Common Primitives）

```typescript
/** 统一结果返回类型（对齐 @parity/product-sdk 风格，禁止公共 API 抛出未捕获异常） */
export type Result<T, E = AppError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type ErrorCode =
  | 'INVALID_SCHEMA'
  | 'PAYLOAD_TOO_LARGE'
  | 'HOST_UNAVAILABLE'
  | 'UNAUTHORIZED_GATEWAY'
  | 'PERMISSION_DENIED_BY_USER'
  | 'STORAGE_UPLOAD_FAILED'
  | 'STORAGE_FETCH_FAILED'
  | 'CONTRACT_CALL_FAILED'
  | 'SIGNATURE_REJECTED'
  | 'POP_REQUIRED'
  | 'DECRYPTION_FAILED'
  | 'VERSION_CONFLICT'
  | 'MIGRATION_BLOCKED';

export interface AppError {
  readonly code: ErrorCode;
  readonly message: string;
  readonly i18nKey?: string;
  readonly i18nParams?: Readonly<Record<string, string | number>>;
  readonly cause?: unknown;
}

/** 支持 14 条静态快车道网关前缀、符合 ADR-006 安全护栏的自定义 HTTPS 域名及可选自托管 ps-node 节点 (ADR-010) */
export type StorageDriverType = 'arweave' | 'ipfs' | 'r2' | 'gdrive' | 'ps-node';

export type SpaceTheme = 'serif-light' | 'minimal-dark' | 'forest';

export type ContentType = 'post' | 'article' | 'video' | 'book_note' | 'book_list' | 'media_post';

export type ContentVisibility = 'public' | 'circle' | 'private';
```

---

## 2. 个人空间主索引清单：`SpaceManifestV1`（`space-manifest.json`）

本机待同步状态 `PendingChainSyncStateV1` 可选保存 `resolvedRemoteManifest`，记录用户已明确处理的远端清单 URI 与完整快照的 SHA-256 指纹。旧记录缺少该字段时照常读取。该记录仅用于账户隔离的待同步流程，同步成功后清除，不写入公开清单或链上。

每个用户的 `.dot` 空间在链外永久存储中维护一份轻量级索引清单（通常 2 KB ~ 100 KB），供发现页、独立空间渲染器与个人 AI 代理直接读取。

```typescript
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
  /** 必须通过 validateStorageUrlOrCanonicalUri：14 条静态快车道白名单、canonical URI，或符合 ADR-006 护栏的公开 HTTPS 自定义域 */
  readonly publicGatewayPrefix: string;
}

export interface ContentIndexEntryV1 {
  readonly id: string;
  readonly type: ContentType;
  readonly title: string;
  /** 120~240 字以内的结构化摘要，供发现界面与 AI 代理检索 */
  readonly summary: string;
  readonly tags: readonly string[];
  /** 原文/媒体包内容的 SHA-256 或 CID 指纹，用于防篡改校验 */
  readonly contentHash: string;
  /** 内容实际存放坐标（须通过 validateStorageUrlOrCanonicalUri，如 ar://...、https://<bucket>.r2.dev/... 或合规 HTTPS 自定义域） */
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
  /** 如 "alice.dotversehub30.dot" 或升级后的 "alice.dot" */
  readonly dotName: string;
  /** SS58 格式账户地址 */
  readonly ownerAddress: string;
  /** People Chain 人格证明状态 */
  readonly personhoodVerified: boolean;
  /** 由 People Chain Ring-VRF / productContext 生成的防跨应用关联别名 */
  readonly personhoodContextAlias?: string;
  /** 由 Host deriveEntropy 派生的 X25519 公钥（64位 hex），供圈内端到端加密协商 */
  readonly encryptionPublicKey?: string;
  readonly profile: SpaceProfileV1;
  readonly storageConfig: SpaceStorageConfigV1;
  readonly items: readonly ContentIndexEntryV1[];
  readonly circles: readonly CircleMembershipEntryV1[];
  /** 若该子域名已迁移至独立顶级域名，可选声明重定向目标 */
  readonly redirectTo?: string;
  readonly updatedAt: number;
  /** ownerAddress 对除 signature 外规范化 JSON 的签名 */
  readonly signature: string;
  /** V2.0 单调递增清单版本号（ADR-008 / ADR-009 跨设备冲突与防回滚） */
  readonly manifestSeq?: number;
  /** V2.0 全量条目顺序无关 SHA-256 摘要（VF-21 防存储商静默删改） */
  readonly stateDigest?: string;
  /** V2.0 签名算法规范；v1.8.0 存量清单可省略 */
  readonly signatureSpec?: 'dotverse-jcs-ed25519-v2' | 'dotverse-jcs-sr25519-v2' | 'legacy-v1';
  /** V2.0 离线验签公钥（`ed25519:<64hex>` 或 `sr25519:<64hex>`） */
  readonly signerPublicKey?: string;
  /** 可选离线第二恢复公钥（`ed25519:<64hex>`） */
  readonly recoveryPublicKey?: string;
  /** 可选跨设备端到端加密 BYOS 配置保险箱（严格由 Host RFC-0007 deriveEntropy + AES-256-GCM 加密，绝不降级到公开地址派生，绝不含 ps-node Bearer） */
  readonly encryptedByosVault?: EncryptedByosVaultV1;
}
```

---

## 3. 内容实体与加密信封（Content Payloads & E2EE Envelope）

### 3.1 长文文档：`ArticleDocumentV1`

```typescript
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
  /** 标准 Markdown 正文 */
  readonly markdownBody: string;
  readonly references?: readonly string[];
  readonly attachments?: readonly AttachmentRefV1[];
  readonly createdAt: number;
  readonly updatedAt: number;
}
```

### 3.2 读书笔记文档：`BookNoteDocumentV1`

```typescript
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
  /** 书籍唯一标识（ISBN-13 或内容哈希） */
  readonly bookIdentifier: string;
  readonly bookTitle: string;
  readonly bookAuthor: string;
  /** 评分 1~5 */
  readonly rating?: 1 | 2 | 3 | 4 | 5;
  readonly highlights: readonly BookHighlightV1[];
  readonly markdownReview: string;
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}
```

### 3.2.1 短帖与视频文档（`v1.3.0` 统一三形态：`ShortPostDocumentV1` & `VideoPostDocumentV1`）

```typescript
export type VideoOrientation = 'landscape' | 'portrait';

/** 短帖 / 动态（推特 X / 小红书形态，无需标题，支持多图与短视频） */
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

/** 视频内容（支持 YouTube 16:9 横屏与抖音/Shorts 9:16 竖屏，直传 BYOS 或外链嵌入） */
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
```

### 3.3 圈内端到端加密信封：`EncryptedPayloadEnvelopeV1`

用于 `visibility === 'circle'` 或 `'private'` 的内容上传。文件在离开用户设备前加密，上传至白名单存储桶。

```typescript
export interface RecipientKeyBoxV1 {
  readonly recipientAddress: string;
  readonly recipientX25519PubKey: string;
  /** 用 ECDH(ephemeralPriv, recipientPub) 派生的密钥包裹内容对称密钥 DEK */
  readonly wrappedDekHex: string;
  readonly wrapNonceHex: string;
}

export interface EncryptedPayloadEnvelopeV1 {
  readonly schemaVersion: 1;
  readonly algorithm: 'X25519-AES-256-GCM';
  readonly circleId: string;
  /** 发送方本次生成的临时 X25519 公钥（Hex） */
  readonly ephemeralPubKey: string;
  /** AES-256-GCM 12 字节随机 Nonce（Hex） */
  readonly nonce: string;
  /** Base64 编码的加密密文（包含 authTag） */
  readonly ciphertext: string;
  readonly recipientKeyBoxes: readonly RecipientKeyBoxV1[];
}
```

---

## 4. Statement Store 负载契约（严格 `<= 512 bytes` 预算）

> **硬性规则：** 所有通过 `StatementStoreClient.publish()` 或 `ChannelStore.write()` 发送的数据，必须在发送前通过以下字节守卫函数校验。

### 4.1 字节守卫规则（512-Byte Payload Guard）

```typescript
export const STATEMENT_MAX_BYTES = 512;

export function getUtf8ByteLength(payload: unknown): number {
  return new TextEncoder().encode(JSON.stringify(payload)).byteLength;
}

export function assertStatementSize(payload: unknown): Result<number, AppError> {
  const bytes = getUtf8ByteLength(payload);
  if (bytes > STATEMENT_MAX_BYTES) {
    return {
      ok: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: `Statement payload exceeds 512 bytes: got ${bytes} bytes`,
      },
    };
  }
  return { ok: true, value: bytes };
}
```

### 4.2 在线与在读状态：`PresenceStateV1`（用于 `ChannelStore<PresenceStateV1>`）

* **Channel Key 规范：** `presence/<ss58Address>`
* **Secondary Topic (`topic2`)：** `'global-presence'` 或 `'circle:<circleId>'`

```typescript
export interface PresenceStateV1 {
  readonly v: 1;
  /** 状态：online | reading | away */
  readonly s: 'online' | 'reading' | 'away';
  /** 当前正在阅读的书籍或文章短标题（可选，<= 48 字符） */
  readonly r?: string;
  /** Unix 毫秒时间戳 */
  readonly ts: number;
}
```

### 4.3 空间更新广播：`SpaceUpdateSignalV1`

* **Secondary Topic (`topic2`)：** `'discovery-feed'`
* 字段名采用紧凑短键，确保单条稳定控制在 ~180–320 字节以内：

```typescript
export interface SpaceUpdateSignalV1 {
  readonly v: 1;
  /** 用户 .dot 门牌号 */
  readonly dot: string;
  /** 最新 space-manifest.json 的存储标识（CID 或 ar://<txId>） */
  readonly cid: string;
  /** 精简标签（建议 <= 5 个短标签，总长度严格受 512B 校验保护） */
  readonly tags: readonly string[];
  readonly ts: number;
}
```

### 4.4 圈内实时消息：`CircleChatStatementV1`

* **Secondary Topic (`topic2`)：** `'circle:<circleId>'`
* 正文过长时由发送前守卫截断或拒绝，并提示用户改用长文发布流程：

```typescript
export interface CircleChatStatementV1 {
  readonly v: 1;
  /** 客户端生成的短消息 ID（如 12 位 nanoid） */
  readonly id: string;
  /** 短文本消息内容 */
  readonly text: string;
  readonly replyTo?: string;
  readonly ts: number;
}
```

---

## 5. Asset Hub 智能合约接口：`ISpaceRegistry`（`pallet-revive` / Solidity）

`SpaceRegistry` 部署于 Polkadot Hub（Asset Hub），通过 `cdm.json` 生成强类型客户端供 `packages/sdk-adapter` 调用。

```solidity
// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface ISpaceRegistry {
    struct SpaceRecord {
        address owner;
        bytes32 dotNode;
        string dotName;
        string manifestUri;
        bytes32 interestsBloom;
        bool popVerified;
        uint64 updatedAt;
    }

    struct CircleRecord {
        bytes32 circleId;
        address creator;
        string name;
        string topicTag;
        bool requirePoP;
        uint32 maxMembers;
        uint32 memberCount;
        uint64 createdAt;
    }

    event SubnameRegistered(bytes32 indexed parentNode, bytes32 indexed subNode, string label, address indexed owner);
    event SpacePointerUpdated(bytes32 indexed dotNode, string manifestUri, bytes32 interestsBloom, uint64 updatedAt);
    event CircleCreated(bytes32 indexed circleId, address indexed creator, string name, bool requirePoP);
    event CircleJoined(bytes32 indexed circleId, address indexed member);

    /// @notice 为新用户注册应用子域名并初始化所有权记录（需搭配 DotNS 子域名委派）
    function registerSubname(
        bytes32 parentNode,
        string calldata label,
        address owner,
        string calldata initialManifestUri,
        bytes32 interestsBloom
    ) external returns (bytes32 subNode);

    /// @notice 更新 .dot 或子域名对应的最新 Manifest 永久指针与兴趣布隆指纹
    function updateSpacePointer(
        bytes32 dotNode,
        string calldata manifestUri,
        bytes32 interestsBloom
    ) external;

    /// @notice 查询指定 .dot 节点的永久空间指针与元数据
    function getSpaceRecord(bytes32 dotNode) external view returns (SpaceRecord memory);

    /// @notice 更新带完整 .dot 名称的空间指针（支持独立顶级域名注册/迁移）
    function updateSpaceWithName(
        bytes32 dotNode,
        string calldata dotName,
        string calldata manifestUri,
        bytes32 interestsBloom
    ) external;

    /// @notice 分页列举已注册的个人空间记录（供发现广场跨设备检索）
    function listSpaces(uint256 offset, uint256 limit) external view returns (SpaceRecord[] memory);

    /// @notice 创建高信任社群（可开启 People Chain 真人证明准入门槛）
    function createCircle(
        string calldata name,
        string calldata topicTag,
        bool requirePoP,
        uint32 maxMembers
    ) external returns (bytes32 circleId);

    /// @notice 加入指定社群（若 requirePoP 为 true，合约或授权验证器需校验 PoP 凭证）
    function joinCircle(bytes32 circleId) external;

    /// @notice 分页列举已创建的高信任社群
    function listCircles(uint256 offset, uint256 limit) external view returns (CircleRecord[] memory);

    /// @notice 仅作体验模式（无自有 BYOS 时）<= 8KB（ONCHAIN_TRIAL_BLOB_MAX_BYTES）轻量纯文本 JSON 回退；严禁写入图片/视频/二进制附件
    function putContentBlob(bytes32 uriHash, string calldata jsonPayload) external;

    /// @notice 读取 Asset Hub 上的轻量体验 JSON 快照镜像
    function getContentBlob(bytes32 uriHash) external view returns (string memory);
}
```

---

## 6. Pocket 知识卡本机数据

用户主动请求添加 `dotverse-space-card` 时，应用只将已通过 `androidLimits` 的 Pocket 卡面写入宿主本机 `dotverse:pocket:space-card:v1`。卡面含空间名、公开简介字段与公开条目计数，不含正文、私有/圈内条目、凭据或完整清单。Worker 读取并验证后绘制；数据不可用时显示默认卡面。DotNS `worker` 资源只发布静态预览与程序；添加须由用户在宿主确认。

## 7. 用户自有外部存储配置：`UserByosStorageSettingsV1`（本机账户隔离，绝不上链）

```typescript
/** 链上体验镜像单对象硬上限（8 KB）；图片/视频/大文件硬禁止写入区块链 */
export const ONCHAIN_TRIAL_BLOB_MAX_BYTES = 8192;

export type R2AuthMode = 's3' | 'worker';

export interface UserByosStorageSettingsV1 {
  readonly driverType: StorageDriverType;
  readonly mode: 'byos' | 'trial-mirror';
  /** 白名单公开读取网关前缀（如 https://<bucket>.r2.dev/ 或 https://gateway.pinata.cloud/ipfs/） */
  readonly publicGatewayPrefix: string;
  /** 白名单上传端点（如 R2 S3 Bucket URL https://<accountId>.r2.cloudflarestorage.com/<bucket>、R2 Worker URL、或 Pinata API） */
  readonly uploadEndpoint?: string;
  /** Bearer Token / Pinata JWT，仅保存于 acct:<ss58>:byos-settings 本机 LocalKvStore，绝不上链 */
  readonly authorizationToken?: string;
  /** Cloudflare R2 鉴权模式：'s3'（免 Worker 浏览器 AWS SigV4 直传）或 'worker'（兼容旧版 Worker 代理） */
  readonly r2AuthMode?: R2AuthMode;
  /** Cloudflare R2 S3 Access Key ID（仅存本机 LocalKvStore，绝不上链） */
  readonly r2AccessKeyId?: string;
  /** Cloudflare R2 S3 Secret Access Key（仅存本机 LocalKvStore，绝不上链） */
  readonly r2SecretAccessKey?: string;
  readonly updatedAt: number;
}

/** People Chain (@parity/product-sdk-individuality) 7 态人格证明状态 + Asset Hub DotNS PoP 认证态 */
export type PersonhoodStandingTag =
  | 'NotEnrolled'
  | 'Lite'
  | 'Candidate'
  | 'MembershipReady'
  | 'Member'
  | 'Caution'
  | 'Suspended'
  | 'DotnsAttested';

/** 社群成员链上/清单公钥目录项（供动态圈内 X25519-AES-256-GCM 端到端加密使用） */
export interface CircleMemberKeyRecordV1 {
  readonly address: string;
  readonly x25519PublicKeyHex: string;
  readonly displayName?: string;
  readonly joinedAt: number;
}

/** F-12: 结构化书单文档 BookListDocumentV1 */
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

/** F-12: 图文媒体动态文档 MediaPostDocumentV1 */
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

/** F-21: 个人 AI Agent 标准化发现索引导出结构 AgentDiscoveryFeedV1 */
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
```
