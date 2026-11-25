# 项目进展与交接日志（PROGRESS）

> **交接提示：** 任何 Agent 在开始编码或结束任务时，必须同步核对并更新本文件与 **[docs/FEATURE_TRACKER.md](./FEATURE_TRACKER.md)**（全量功能实现/测试/验收矩阵）。

---

## 1. 当前状态概览（Current Status）

* **当前所处阶段：** 已完成 **Milestone 1（`v0.7.0`）+ Milestone 2（`v0.8.0`）+ Milestone 3（`v0.9.0`）三阶段全量收官（25/25 项功能 100% 完成验收）**：
  * **M1（`v0.7.0`）：** 单域名收敛（`dotversehub30.dot`）、真实 Cloudflare R2 / Pinata IPFS / Arweave BYOS 直传与一键存储搬家、8KB 体验上限与媒体上链硬禁、`acct:<ss58>:*` 多账户隔离与链上自动恢复；
  * **M2（`v0.8.0`）：** `@parity/product-sdk-individuality` People Chain PoP 状态读取、Ring-VRF 上下文别名、Host `deriveEntropy` 真 X25519 私钥与链上社群成员公钥目录动态端到端加密、`StatementStoreAllowance` 跨节点 P2P；
  * **M3（`v0.9.0`）：** 创作者一键批量导入本地 Markdown / Obsidian 笔记包（YAML Frontmatter 解析 + 仅 1 笔链上目录轻指针更新）、结构化书单（`book_list`）、图文媒体动态（`media_post`）、仅作者私钥可解的 `private` 自加密模式、`SpaceManifestV1.signature` 密码学验签与 `manifest.circles` 自动同步、`redirectTo` 旧域重定向横幅与跳转、发现广场关注订阅（`acct:<ss58>:following-dots`）与分页、`AgentDiscoveryFeedV1` AI Agent 发现索引导出，以及 `@parity/product-sdk-renderer` `androidLimits` 零错误校验的 Polkadot App Pocket 个人 `.dot` 知识名片卡！
* **Products Devnet 线上唯一规范基础设施凭证（单域名架构，严禁新建编号域名）：**
  * **唯一规范域名：** `dotversehub30.dot`（同时承载主应用、子域名只读空间 `?space=` / `#<name>.dot`，以及作为独立 `.dot` 域名的共享零续费内容哈希源）
    * **Bulletin Chain 最新线上根 CID (`v1.9.1`, `appVersion: [1, 9, 1]`):** `bafybeidpquplofhgxtxzytx7dyrwb6hpizxrb3ve2sqgwtv227f6jxo5a4`（Bulletin Block `1801154`，tx `0x23e0ca580731986c586f5ef2372b1639c8be77543bb09ca90ef67e4e357390bb`；DotNS `contenthash` tx `0x6277e1b6cd9a1ea264b78fb7e4da7f2980f8d19d0ba632b2fb52cf0d1f2ba35b` @ Asset Hub Block `16208382`；`app.dotversehub30.dot` 原子更新 tx `0x222b41a319a424c17112c962c0d7c7d7806f2f92eb67e0923d3bf223014dd8d0`；P2P retrieval `380ms`；Web 网关 `HTTP/2 200`；Git 仓库已打 `v1.9.1` 正式 Tag；完成真机 Polkadot Desktop + 真实 Cloudflare R2 闭环验证：`V-01` 自定义外域实测、`V-03` 52 MiB 真视频暂停跳过第 1 片续传合并、`V-04` 取消分片 `DELETE ?uploadId=` 返回真实 R2 `HTTP 204`、`V-05` 真机 Host `deriveEntropy` 签出 Ed25519 V2 备份并通过 `scripts/verify-backup.mjs` 独立验签与 1 字节篡改拦截、`MigrationPreflightModal` 5×5 预检弹窗真机实开 + `npm run qa:patrol` 实测 `/assets/index-Bf-N0LPr.js` 零异常、零报错、零网络错误、`FlightRecorder` 已挂载；详见 `docs/v2-design/IMPLEMENTATION_LOG.md`）
    * **Cloudflare R2 一键配置无状态 Worker（`v1.7.2` 已线上生效）：** `https://dotverse-r2-provisioner.free-huoshan.workers.dev/provision-r2`（`Version ID: 8ee696ac-1899-48ce-bb1c-a233b05586c8`，支持 3 步并行幂等调用、`cfut_`/`cfat_` 双令牌、camelCase R2 CORS 与 CORS-safe 异常处理；配套客户端零预检分步重试与新建桶 S3 探针重试已随 `v1.7.2` 发布至 `dotversehub30.dot`）
    * **Devnet Web 网关地址：** `https://dotversehub30.dev-dot.li`（子域名只读空间：`https://dotversehub30.dev-dot.li/#<subname>.dotversehub30.dot`；Host 内：`https://dotversehub30.dot/?space=<subname>.dotversehub30.dot`）
    * **域名链上所有者（用户手机钱包）：** `5FvErN9YQVAnetebpku8fce1FFMrLBc6r3qiuqpwrtuXF4Qc` (`0x58ac3103dcc9fa426fe4b04b06980c9038ec67cf`)
  * **Asset Hub `SpaceRegistry` 智能合约（`pallet-revive` 真实链上部署）：**
    * **合约 H160 地址：** `0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35`（Block `15894067`）
  * **共享 Product Icon CID：** `bafk2bzaceaocc46iy4i4xldossa4llzw64r2xofuw4xy5da7o5qxyij2bhc5e`
  * **旧包与旧域名清理：** `apps/space-template` 与 `dotversespace30.dot` 已彻底移除/退役。
* **本地守护进程状态：**
  * `apps/social-hub` 在 `http://127.0.0.1:5173/` 持续运行

---

## 2. 核心架构决策记录（Architecture Decision Records）

### ADR-001：严禁将大文件、图片、视频或长内容持久化在链上 / Bulletin Chain
* **决策：**
  * **Bulletin Chain** 仅托管单域名平台应用前端包（`dotversehub30.dot`），零用户个人数据写入。
  * **Asset Hub `SpaceRegistry`** 严格定位为**轻索引目录**（仅存 `<200B` 的 `manifestUri` 指针、兴趣 Bloom 指纹与社群元数据）。
  * **硬红线护栏（v0.7.0 落地）：** 二进制媒体/图片/视频（`putBlob`）**硬禁止**写入区块链；无 BYOS 时的体验镜像（`putContentBlob`）硬封顶 `ONCHAIN_TRIAL_BLOB_MAX_BYTES = 8192`（8KB）；开启 BYOS 时**零链上内容 Blob 写入**。

### ADR-002：单域名统一承载主站与全网共享只读空间（`dotversehub30.dot`）
* **决策：**
  * 全网唯一规范主站为 `dotversehub30.dot`；子域名空间通过 `https://dotversehub30.dot/?space=<subname>.dotversehub30.dot` 或 `https://dotversehub30.dev-dot.li/#<subname>.dotversehub30.dot` 零弹窗进入 `StandaloneSpaceView` 只读空间。
  * 独立顶级 `.dot` 域名在绑定时自动从链上 `app.dotversehub30.dot` 同步最新的 `contenthash` 与 `executable.appVersion`，用户侧 **0 Bulletin 续费负担**。

### ADR-003：真实用户自有外部存储（BYOS）+ 一键无锁搬家迁移
* **决策：**
  * 白名单 `ExternalRequest`（11 条域名模式，已与 `apps/social-hub/product.manifest.json` 严格对齐）覆盖 **Cloudflare R2**（`*.r2.dev` / `*.r2.cloudflarestorage.com` / `*.workers.dev`）、**Pinata IPFS**（`api.pinata.cloud` / `uploads.pinata.cloud` / `gateway.pinata.cloud` / `*.mypinata.cloud` / `*.ipfs.w3s.link`）与 **Arweave / Irys**（`arweave.net` / `*.arweave.net` / `uploader.irys.xyz`）。
  * 用户可随时在「我的空间 → 我的数据与存储主权」配置凭据（仅存本机 `acct:<ss58>:byos-settings`，绝不上链），并随时点击「一键将全部内容迁移到新存储」（`migrateSpaceStorage`）将全部文章重新上传至新服务商（附 SHA-256 校验）且仅更新 1 条链上轻索引指针。
  * 外部网关读取统一增加 `4.5s AbortSignal.timeout`，防止个别失效第三方网关拖慢发现广场。

### ADR-004：高频社交与在线状态走 Statement Store（严格 <= 512B）
* **决策：** 实时在线/在读状态使用 `ChannelStore<PresenceStateV1>`，空间更新广播与圈内聊天使用 `@parity/product-sdk-host` `getStatementStore()`，发送前强制通过 `assertStatementSize()` 的 512 字节硬校验。

### ADR-005：TrUAPI 交易签名三代协议自动协商与锁存（`truapi-v1-compat.ts`）
* **决策：** `createDualVersionHostSigner` 在首次签名时按 `V2 (0x01 + contacts)` → `V1+contacts (0x00 + contacts)` → `V1-legacy (0x00)` 顺序自动协商并锁存协议模式，兼容 `Polkadot Desktop Dev 0.1.4-rc.3` (`0.29.0`)、早期 `0.21.0` Host 与新版 `dev-dot.li` (`0.31.0`)。

---

## 3. 已运行验证矩阵（本地单测 34/34 + 单一基准 `0.29.0` Desktop Host 全交互 E2E 全绿）

1. **本地门禁（`npm run build && npm run typecheck && npm run test`，全部源码单文件 `<= 299` 行，零红线违规）：**
   * `@research/shared-types`: 9/9 通过
   * `@research/sdk-adapter`: 10/10 通过
   * `@research/storage-drivers`: 5/5 通过
   * `@research/social-hub`: 7/7 通过（含 M3 新增 `F-06`/`F-12`/`F-15`/`F-18`/`F-21`/`F-25` 批量 Obsidian 笔记导入、`book_list`、`private` 自加密 `media_post`、清单签名校验、`redirectTo`、关注订阅、AI Agent 发现索引导出与 Polkadot Pocket 名片卡 `androidLimits` 零错误校验单测）
   * `@research/space-registry`: 3/3 通过
2. **自主真实 Rust-WASM Host 全交互点击 Playwright E2E（`scratch/host-e2e`，单一主力 `Polkadot Desktop Dev 0.29.0` 内核全绿）：**
   * **`m3-obsidian-pocket-agent-host.spec.mjs`（`TrUAPI 0.29.0` Desktop Host，`1.6m` 1/1 全绿）：** 激活空间并配置 Cloudflare R2 BYOS → 创作台一键选择 2 篇本地 `.md` / Obsidian 笔记批量导入至 R2 并同步 `.dot` 目录轻指针 → 切换「📚 发布书单」发布结构化书单（`BookListDocumentV1`）→ 选择「🗝️ 仅自己私密加密」并切换「🖼️ 图文动态」发布自加密图文（`MediaPostDocumentV1`）→ 返回「我的空间」验证 `✓ 清单签名已验证`、`📚 书单`、`🖼️ 图文`、`🗝️ 私密` 标签 → 点击「配置域名重定向」写入 `alicem3top90.dot` 并验证 `.redirect-banner` 视口可见 → 点击「生成 Pocket 知识名片卡」并验证 `.pocket-card-preview`（`✓ androidLimits 校验通过`）视口可见 → 前往「发现」广场点击 `+ 关注` 验证 `✓ 已关注` 与 `仅看已关注 (1)` → 点击「🤖 导出 AI Agent 发现索引」验证 `.agent-feed-preview` 视口可见。
   * **`m2-pop-e2ee-p2p-host.spec.mjs`（`TrUAPI 0.29.0` Desktop Host，`22.2s` 1/1 全绿）：** People Chain PoP 认证刷新、Ring-VRF 别名、Host `deriveEntropy` 真 X25519 私钥与动态圈子成员公钥端到端加密、`StatementStoreAllowance` 跨节点 P2P。
   * **`m1-byos-sovereignty-host.spec.mjs`（`TrUAPI 0.29.0` Desktop Host）：** 真实 R2 HTTP PUT + PNG 图片上传预览 + 零链上大文件发布 + 编辑 + 一键 R2 → Pinata IPFS 搬家 + 备份导出/删除/导入恢复全绿。

---

## 4. 变更文件清单（v0.9.0 — M3）

* [`docs/DATA_SCHEMAS.md`](file:///Users/jon/gitResp/research/docs/DATA_SCHEMAS.md)、[`packages/shared-types/src/schemas.ts`](file:///Users/jon/gitResp/research/packages/shared-types/src/schemas.ts)、[`packages/shared-types/src/m3-validators.ts`](file:///Users/jon/gitResp/research/packages/shared-types/src/m3-validators.ts)、[`packages/shared-types/src/index.ts`](file:///Users/jon/gitResp/research/packages/shared-types/src/index.ts)：新增 `BookListItemV1`、`BookListDocumentV1`、`MediaPostDocumentV1`、`AgentSpaceSemanticEntryV1`、`AgentDiscoveryFeedV1`、`validateBookListDocumentV1`、`validateMediaPostDocumentV1`、`verifySpaceManifestSignature`
* [`packages/sdk-adapter/src/host-pocket-card.ts`](file:///Users/jon/gitResp/research/packages/sdk-adapter/src/host-pocket-card.ts)、[`packages/sdk-adapter/src/index.ts`](file:///Users/jon/gitResp/research/packages/sdk-adapter/src/index.ts)：接入 `@parity/product-sdk-renderer`（`validateFace` + `androidLimits`）与 `@parity/product-sdk-host`（`getPocketManager`）生成 Polkadot App Pocket 个人 `.dot` 知识名片卡
* [`packages/storage-drivers/src/m3-content-ops.ts`](file:///Users/jon/gitResp/research/packages/storage-drivers/src/m3-content-ops.ts)、[`packages/storage-drivers/src/local-first-engine.ts`](file:///Users/jon/gitResp/research/packages/storage-drivers/src/local-first-engine.ts)、[`packages/storage-drivers/src/index.ts`](file:///Users/jon/gitResp/research/packages/storage-drivers/src/index.ts)：实现 Obsidian/Markdown 笔记批量解析导入（`parseMarkdownNoteWithFrontmatter`、`batchImportMarkdownNotesToSpace`）、`publishBookListToSpace`、`publishMediaPostToSpace`、`private` 自加密模式、`syncCircleMembershipToManifest` 与 `stampRedirectTargetOnManifest`
* [`apps/social-hub/src/services/m3-space-ops.ts`](file:///Users/jon/gitResp/research/apps/social-hub/src/services/m3-space-ops.ts)、[`discovery-matcher.ts`](file:///Users/jon/gitResp/research/apps/social-hub/src/services/discovery-matcher.ts)、[`content-reader.ts`](file:///Users/jon/gitResp/research/apps/social-hub/src/services/content-reader.ts)、[`hub-controller.ts`](file:///Users/jon/gitResp/research/apps/social-hub/src/services/hub-controller.ts)、[`BatchMarkdownImporter.tsx`](file:///Users/jon/gitResp/research/apps/social-hub/src/components/BatchMarkdownImporter.tsx)、[`StudioEditorPanel.tsx`](file:///Users/jon/gitResp/research/apps/social-hub/src/components/StudioEditorPanel.tsx)、[`MySpaceHeroCard.tsx`](file:///Users/jon/gitResp/research/apps/social-hub/src/components/MySpaceHeroCard.tsx)、[`PublishedItemsCard.tsx`](file:///Users/jon/gitResp/research/apps/social-hub/src/components/PublishedItemsCard.tsx)、[`DiscoveryPlazaPanel.tsx`](file:///Users/jon/gitResp/research/apps/social-hub/src/components/DiscoveryPlazaPanel.tsx)、[`SpacePreviewModal.tsx`](file:///Users/jon/gitResp/research/apps/social-hub/src/components/SpacePreviewModal.tsx)、[`StandaloneSpaceView.tsx`](file:///Users/jon/gitResp/research/apps/social-hub/src/components/StandaloneSpaceView.tsx)：完整落地 M3 全部前端交互与查看器渲染

---

## 5. 里程碑收官状态（All Milestones Complete）

* 三阶段重对齐路线（M1 `v0.7.0` → M2 `v0.8.0` → M3 `v0.9.0`）及 `docs/FEATURE_TRACKER.md` 全部 **25/25 项功能** 已 100% 完成开发、单测、真实 `0.29.0` Desktop Host E2E 验证并原地部署至 `dotversehub30.dot`。
