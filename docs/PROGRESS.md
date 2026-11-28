# 项目进展与交接日志（PROGRESS）

> **交接提示：** 任何 Agent 在开始编码或结束任务时，必须同步核对并更新本文件与 **[docs/FEATURE_TRACKER.md](./FEATURE_TRACKER.md)**（全量功能实现/测试/验收矩阵）。

---

## 1. 当前状态概览（Current Status）

* **当前所处阶段：** **`v2.1.4` 已原地发布至线上 `dotversehub30.dot` 并通过 macOS + Linux + Android 三端实机跨设备 R2 加密保险箱联调**（修复已有本地缓存设备刷新时不比对链上新 `manifestUri` 导致未自动拉取他端加密保险箱、以及冲突 `Merge` 未先解密远端保险箱导致被 `pub-demo.r2.dev` 覆写抹除的缺陷）。M1–M3 的 25/25 项核心功能是历史验收基线：
  * **M1（`v0.7.0`）：** 单域名收敛（`dotversehub30.dot`）、真实 Cloudflare R2 / Pinata IPFS / Arweave BYOS 直传与一键存储搬家、8KB 体验上限与媒体上链硬禁、`acct:<ss58>:*` 多账户隔离与链上自动恢复；
  * **M2（`v0.8.0`）：** `@parity/product-sdk-individuality` People Chain PoP 状态读取、Ring-VRF 上下文别名、Host `deriveEntropy` 真 X25519 私钥与链上社群成员公钥目录动态端到端加密、`StatementStoreAllowance` 跨节点 P2P；
  * **M3（`v0.9.0`）：** 创作者一键批量导入本地 Markdown / Obsidian 笔记包（YAML Frontmatter 解析 + 仅 1 笔链上目录轻指针更新）、结构化书单（`book_list`）、图文媒体动态（`media_post`）、仅作者私钥可解的 `private` 自加密模式、`SpaceManifestV1.signature` 密码学验签与 `manifest.circles` 自动同步、`redirectTo` 旧域重定向横幅与跳转、发现广场关注订阅（`acct:<ss58>:following-dots`）与分页、`AgentDiscoveryFeedV1` AI Agent 发现索引导出，以及 `@parity/product-sdk-renderer` `androidLimits` 零错误校验的 Polkadot App Pocket 个人 `.dot` 知识名片卡！
* **Products Devnet 线上唯一规范基础设施凭证（单域名架构，严禁新建编号域名）：**
  * **唯一规范域名：** `dotversehub30.dot`（同时承载主应用、子域名只读空间 `?space=` / `#<name>.dot`，以及作为独立 `.dot` 域名的共享零续费内容哈希源）
    * **Bulletin Chain 最新线上根 CID (`v2.1.4`, `appVersion: [2, 1, 4]`):** `bafybeif6aitbkzfuwishlg5ejmitvngmzvbpnnzzek5abjeashfzl64f4u`（Bulletin Block `1838549`，P2P `185ms`；主域 DotNS @ Asset Hub Block `16322565`；主域与应用子域独立回读一致，`executable.appVersion=[2,1,4]`；macOS 与 Linux Desktop `0.1.5` 双端实机自动拉取 `/assets/index-CPTBtY50.js` 并实测跨设备自动解密恢复真实 R2 S3 配置，`qa:patrol` 0 异常/0 控制台错误全绿；详见下文第 20 节发布回执）。
    * **Cloudflare R2 一键配置无状态 Worker（`v1.7.2` 已线上生效）：** `https://dotverse-r2-provisioner.free-huoshan.workers.dev/provision-r2`（`Version ID: 8ee696ac-1899-48ce-bb1c-a233b05586c8`，支持 3 步并行幂等调用、`cfut_`/`cfat_` 双令牌、camelCase R2 CORS 与 CORS-safe 异常处理；配套客户端零预检分步重试与新建桶 S3 探针重试已随 `v1.7.2` 发布至 `dotversehub30.dot`）
    * **Devnet Web 网关地址：** `https://dotversehub30.dev-dot.li`（子域名只读空间：`https://dotversehub30.dev-dot.li/#<subname>.dotversehub30.dot`；Host 内：`https://dotversehub30.dot/?space=<subname>.dotversehub30.dot`）
    * **域名链上所有者（用户手机钱包）：** `5FvErN9YQVAnetebpku8fce1FFMrLBc6r3qiuqpwrtuXF4Qc` (`0x58ac3103dcc9fa426fe4b04b06980c9038ec67cf`)
  * **Asset Hub `SpaceRegistry` 智能合约（`pallet-revive` 真实链上部署）：**
    * **合约 H160 地址：** `0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35`（Block `15894067`）
  * **共享 Product Icon CID：** `bafk2bzaceaocc46iy4i4xldossa4llzw64r2xofuw4xy5da7o5qxyij2bhc5e`
  * **旧包与旧域名清理：** `apps/space-template` 与 `dotversespace30.dot` 已彻底移除/退役。
* **本地守护进程状态：**
  * 本次进度复核未检测到 `http://127.0.0.1:5173/` 服务或 Desktop 的 `9222` 调试端点。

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

## 3. M3 历史验证矩阵（`v0.9.0`）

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

## 6. 2026-11-26 续作计划与验证基线

1. **先收尾 Phase 2B（`T-06` / `F-14`、`F-15`）。** `3aa246f` 已接入 `ManifestConflictModal`、`PendingSyncBar` 和 `syncPendingManifestToChain`，并添加 `apps/social-hub/test/v2-conflict-modal.test.tsx`。在该提交上执行 `npm run verify:local`，构建、类型检查和 **79/79** 本地测试通过。当前同步入口使用本机的 `lastSyncedManifestUri` 做探测。优先用两份独立本地会话复现设备 B 已把链上指针改到新 URI 的场景，验证设备 A 同步时读到最新版并阻断覆盖；同时覆盖远端再次更新、取消保留待同步状态、合并保留两端内容和强制覆盖后的签名与版本号。
2. **恢复 Desktop Host 验收和单域名发布。** 当前检出缺少 `scratch/host-e2e`，先恢复或重建固定 `@parity/truapi-host@0.29.0` 的 Playwright 测试环境，点击合并、强制覆盖和取消，断言弹窗与结果在视口内，验证最终链上指针。使用 `apps/social-hub/polkadot-app-deploy.config.ts` 的单包发布配置。验收后建议将此修复单独发布为 `v1.9.2`，回读 `contenthash`、`appVersion`、网关 HTTP 200 和 Desktop 加载的 JS 哈希，登记 CID 与区块回执。
3. **并行补齐 Phase 2A 真机证据（`T-01`、`T-03` / `F-16`、`F-17`、`F-18`）。** `V-02` 在 Android 真机验证域名授权的同意、拒绝与持久性。`V-06` 用独立 R2 测试桶及其 HTTPS 自定义域验证 S3 上传、公开读取、CORS 对 `ETag` 的暴露和探针清理。`V-07` 补测 Desktop 点击自定义域发现卡后仅触发一次授权的路径。逐项记录设备、域名和运行结果。
4. **按需启动 Phase 2D（`V-08` → `T-09` → `T-10` / `F-16`、`F-17`，目标 `v2.0.0`）。** 先明确 `AGENTS.md` 静态白名单红线与 ADR-006 动态 Host 授权的适用范围。当前 manifest 和守卫实际列出 14 条静态模式，`AGENTS.md` 写的是 11 条。以符合项目红线的真实 HTTPS `ps-node` 完成认领、挑战登录、上传、发布与公开验签。联调通过后，先更新 `DATA_SCHEMAS.md` 与共享类型，再复用现有节点协议接入存储驱动；会话令牌仅存内存，用能力字段驱动 UI 和 `ps-node ↔ R2` 迁移预检。完成高级入口、离线与委托过期行为，跑通 `VAT-15`～`VAT-18` 后原地发布。

## 7. 2026-11-26 续作结果

- **Phase 2B `T-06`（`F-14`、`F-15`）**。`pending-chain-sync.ts` 的 `readWorkspaceRemoteConflict` 按当前空间的 namehash 读取 `SpaceRegistry` 最新指针，绕过清单缓存；指针换址且两端版本号相同也会提示冲突。用户处理过的远端快照以 URI 与指纹记录在 `PendingChainSyncStateV1`，远端再次更新会重新提示。`conflict-ops.ts` 在同一串行操作内读取本机清单、保存冲突处理结果和登记待同步状态。`App.tsx`、`ManifestConflictModal.tsx` 及中英错误词典已同步。
- **本地构建与自动化**。`npm run verify:local` 构建、类型检查和 79/79 测试通过。`npm ci --prefix scratch/host-e2e --offline` 成功，`npm test --prefix scratch/host-e2e` 在系统 Chromium 上运行固定 `@parity/truapi-host@0.29.0`，4/4 通过。覆盖取消后保留待同步、合并、强制覆盖、导航日志和发现页授权允许／拒绝。测试用真实 Rust-WASM 协议运行时，链状态与外域 JSON 由夹具控制。`v2-conflict-modal.test.tsx` 另覆盖冲突期间远端再更新和同步后的指针回读。
- **真实宿主与线上回读**。Desktop Dev `0.1.4-rc.3` 线上四页签与五项交互通过，0 异常、0 控制台错误、0 网络错误，JS `index-Bf-N0LPr.js`。主域和应用子域的 DotNS `contenthash` 均回读到 `v1.9.1` 的 CID，公开网关 HTTP 200。Android Dev build 66 四页签与五项交互通过，加载 `index-BwhGwOiM.js`，刷新忽略缓存后仍相同，巡检记录 2 个控制台错误、19 个网络错误。两个真机的外域权限探针均返回 `granted`，会话内重复调用仍返回 `granted`。Android 真机拒绝和重启后的持久性仍无证据，拒绝由 0.29.0 自动化覆盖。
- **当前阻塞及接续**。发布前继续完成新构建在真实 Devnet 的双会话链上冲突验收，并查明 Android 构建差异和 RPC／网关错误。`V-06` 仍需绑定自定义域的 R2 测试桶，且清单 Schema 仍按静态白名单拒绝自定义网关前缀和正文 URI。Phase 2D 已核对上游 `personal-space@c6b38e3` 的 OpenAPI 3.1；`cargo test --locked -p ps-node` 在 macOS 编译至 Linux 专用 `ioctl_ficlone` 失败。先确定静态白名单与动态 Host 授权的边界并取得合规的 Linux HTTPS 测试节点，再做 `V-08` → `T-09` → `T-10`。线上仍为 `v1.9.1`。

## 8. 2026-11-26 进度复核

- **代码和线上版本：** 本地、GitHub `main` 均为 `c1679dd`，较 `v1.9.1`（`440bbdf`）多出 `3aa246f` 和 `c1679dd` 两个提交。最新 tag 仍是 `v1.9.1`，发布配置的 `appVersion` 也是 `[1, 9, 1]`。全新 Chromium 会话从公开网关（HTTP 200）加载了 DotVerse 首页；应用 iframe 的 CID 与 `v1.9.1` 回执相同，`index-Bf-N0LPr.js` 返回 HTTP 200。
- **干净检出无法复跑门禁：** Node `25.4.0` / npm `11.7.0` 下，根目录 `npm ci` 尝试从公开 npm 下载 `@research/sdk-adapter@0.1.0`，返回 404。`contracts/space-registry/package.json` 仍要求 `0.1.0`，本地 workspace 已是 `0.2.0`，根锁文件也保留旧记录。仅在临时 worktree 对齐合约包后，重建锁文件又因公开 npm 没有满足 `@parity/product-sdk-renderer@^0.3.2` 的版本而失败。`npm run verify:local` 在 `tsc` 处中止；`npm ci --prefix scratch/host-e2e` 成功，但 `npm test --prefix scratch/host-e2e` 缺根目录 Vite，未进入用例。上次 79/79 与 4/4 仍是历史证据。`npm run qa:patrol` 本次无法连接 Desktop CDP；ADB 确认 Redmi K30 5G / Polkadot Dev build 66 已连接，未复测权限流程。
- **`T-06` / `VAT-08`：** 最新同步入口已有链上指针复读与冲突处理，仍需用新构建做真实 Devnet 双会话测试，核对合并／强制覆盖后的指针、两端内容和签名。当前检查在提交交易前执行，`SpaceRegistry` 的更新接口不比较预期旧指针，因此不能保证两笔几乎同时提交的交易不会互相覆盖。
- **接续顺序：** 先恢复根目录 `npm ci` 和可复现的锁文件，从干净检出重跑构建、类型检查、本地测试及 `0.29.0` Host 套件；再验收 `T-06` 双会话并发布、回读下一版（暂定 `v1.9.2`）。Phase 2A 并行补 `V-02` 真机拒绝和重启持久性、Android 构建差异及网络错误、`V-06` 自定义域真桶和 `V-07` 真实 Devnet 卡片点击。Phase 2D 仍需先过 `V-08`，`T-09` / `T-10` 未实现。

## 9. 2026-11-26 构建门禁恢复与发布预检

- **修复**：`contracts/space-registry/package.json` 使用 workspace SDK `0.2.0`，`packages/sdk-adapter/package.json` 锁定根锁文件已有且与 Host 使用同一代 TrUAPI 的 Renderer `0.12.0`；根 `package.json` 按 `shared-types → sdk-adapter → storage-drivers` 排列工作区，重新生成 `package-lock.json`，移除退役 `space-template` 的旧工作区记录。`VAT-11` 缺失正文用 404 夹具，消除外网超时波动。`scratch/host-e2e/disable-node-webstorage.cjs` 使 Node 24/25 都能运行 Host 测试命令。
- **门禁**：Node `24.11.1`／npm `11.6.2` 下根目录及 `scratch/host-e2e` 的 `npm ci`、`npm run verify:local`（构建、类型检查、79/79）及 `DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e`（`0.29.0` Rust-WASM、4/4）通过；Node `25.4.0` 的 Host 入口也验证 4/4。候选本地 JS 为 `index-BaRPgCZ8.js`。
- **真实 Devnet 只读预检**：通过 `wss://sys.turboflakes.io/asset-hub-paseo`，两个独立 PAPI 客户端各用本次构建的 `HostChainAdapter.getSpaceRecord` 回读同一现有空间，`manifestUri` 一致。DotNS 主域及 `app.` 子域均读到 `v1.9.1` 的 CID `bafybeidpquplofhgxtxzytx7dyrwb6hpizxrb3ve2sqgwtv227f6jxo5a4`，应用子域 `executable.appVersion` 回读为 `[1,9,1]`，公开入口 HTTP 200。
- **下一步：Phase 2B `T-06`（`F-14`、`F-15`）**。当前未连上 Desktop CDP (`9222`)，`pad whoami` 报本机已有会话不可读、需重新配对。恢复 Desktop Dev 调试连接与可签名会话后，在隔离测试空间自动运行 A 保留待同步 → B 更新链上指针 → A 检测冲突 → 分别验合并及强制覆盖的路径，记录交易与最终签名、指针。通过后再递增 `appVersion`，原地发布并回读。此次没有 Devnet 写入或发布。

## 10. 2026-11-26 双会话真链验收与发布授权复查

- **`T-06`（`F-14`、`F-15`）已通过真实 Devnet 写入验收。** `scratch/host-e2e/devnet-conflict.mts` 使用两个独立 Node 会话、不同本地 KV、真实 PAPI 连接和项目内置 Devnet 测试签名者，运行 `./node_modules/.bin/vite-node --script scratch/host-e2e/devnet-conflict.mts --write-devnet`。仅在 `qa-sync-mwx8vb8f.dotversehub30.dot` 测试空间写入短文本试用镜像。两轮均在 B 先上链后拦截 A 的同版本号覆盖并保留待同步状态；合并保留双方条目（`seq 3`），强制覆盖保留本机条目（`seq 5`）。B 独立回读两轮的真实指针及 `verified-v2` 签名；最终指针在已最终确认区块 `16240992` 回读一致。真链写入是 Node 集成验收；桌面同源 `0.29.0` 的 UI 点击由上一轮 Host E2E 覆盖。
- **发布授权仍未恢复。** 全局 `pad 0.13.1` 已读到新会话；仓库 `pad 0.24.0` 仍提示会话格式不兼容。DotNS 链上复核：新会话的根地址和产品地址对 `dotversehub30.dot`、`app.dotversehub30.dot` 的 `isAuthorised` 均为 `false`。主域所有者 H160 为 `0x58ac3103dcc9fa426fe4b04b06980c9038ec67cf`。下一步使用具备两条记录更新权限的发布会话，再递增 `appVersion`、原地发布 `v1.9.2` 并回读。此次未改线上应用记录。

## 11. 2026-11-26 `v1.9.2` 候选构建与发布尝试

- **签名已恢复。** 使用仓库 `pad 0.24.0` 重新配对，`npx --no-install pad whoami --env devnet` 返回 Product address `5FvErN9YQVAnetebpku8fce1FFMrLBc6r3qiuqpwrtuXF4Qc`，H160 与主域所有者一致。手机批准后 PAD 找到 Bulletin slot，但该 slot 在链上未查到可用授权；PAD 计划回退公共池，未跑到公共池上传验收。
- **候选门禁通过。** `apps/social-hub/polkadot-app-deploy.config.ts` 和 `hub-controller.ts` 的诊断版本已更新至 `1.9.2`。Node `24.11.1` 上 `npm run verify:local`（构建、类型检查、79/79 测试）与 `0.29.0` Rust-WASM Host E2E（4/4）通过，候选 JS 为 `index-AbCnItqY.js`。
- **发布阻塞已转为 RPC。** PAD `0.24.0` 的默认 `devnet` DotNS 合约与项目现行合约不同，预检误报域名 `available`，运行在注册或签名前被中止。`scripts/pad-devnet.environments.json` 固定项目现行 DotNS 合约；采用这些地址后，Node 24/25 的发布重试均在 Asset Hub `ReviveApi.address` 预检连续超时，未生成新 CID 或发布回执。网络跟踪显示 PAPI 的 `Metadata_metadata_at_version` 请求启动后未返回，原始短 `state_call` 则能查到正确 H160。全新 Chromium 仍从网关 HTTP 200 加载 `v1.9.1` 原 CID 与 `index-Bf-N0LPr.js`。
- **接续 `T-06` / `VAT-18`（`F-14`、`F-15`）：** 待 Asset Hub RPC 可稳定加载运行时元数据后，在根目录运行 `npx --no-install pad ./apps/social-hub/dist dotversehub30.dot --env devnet --environment-file scripts/pad-devnet.environments.json --no-transfer-to-signedin-user`。确认 PAD 预检识别为已持有的现有域名后继续，只做原地升级。发布后回读主域、应用子域 `contenthash`、`executable.appVersion` 和网关实际加载的 JS。

## 12. 2026-11-26 `v1.9.2` Devnet 原地发布完成

- **发布修复：** 使用临时本地 RPC 中继，将超时的 `Metadata_metadata_at_version` 查询按原区块哈希经同链 HTTPS JSON-RPC 读取；其它 RPC 和签名仍沿用 PAD 正常路径。用 `scripts/pad-devnet.environments.json` 固定现行合约，预检确认主域 `owned by you`；手机批准主域内容关联，应用子域沿用其既有签名者原子更新。
- **Bulletin：** 根 CID `bafybeiatg5qth3otk4qq54xpm6o6zvznqkc2q5wjygxqkiphpc5ys4g7ki`，区块 `1815044`，交易 `0x9aead8b0df297619267a374f79d275324e69a7fac66deb8ae7839fcf395c2a22`；最终性复核确认全部 12 个块，IPFS CAR HTTP 200（`3153094` 字节）。
- **DotNS：** 主域 `contenthash` 交易 `0x5593d75aca873029b444b253fc336d7a0ace8128dd73ae965cb6ee4d98ee4fe2`，Asset Hub Block `16249684`；应用子域原子更新 `contenthash` / `executable` 的最终确认交易 `0x571e848d9f7c8b5c6ba3e553d1fd5e8363ee65fa2919ab4f30c31d7e2463c97d`。通过 `dotns content view` 独立回读两个域名均为新 CID，`dotns text view app.dotversehub30.dot executable` 返回 `appVersion: [1,9,2]`。
- **线上与回归：** 全新 Chromium 从 `https://dotversehub30.dev-dot.li/` HTTP 200 进入应用，页面实际解析到新 CID，下载 `/assets/index-AbCnItqY.js`（HTTP 200）并渲染首页。发布候选 79/79 本地测试、4/4 `0.29.0` Host E2E，外加真实 Devnet 双会话混合与强制覆盖详见上文。独立 P2P 探针即时返回未就绪，已另行验证公开 CAR 与浏览器；未重跑桌面真机巡检。
- **后续：** `T-06` / `VAT-18` 发布及回读已闭环；接续 Phase 2A `T-01` / `T-03`（`F-16`、`F-17`、`F-18`）的 Android `V-02` 拒绝与重启持久性、`V-06` 自定义域桶以及 `V-07` 真链卡片点击。

## 13. 2026-11-26 `v1.9.2` 落盘、ADR-006 边界对齐与 Android 真机 `V-02` 全闭环

- **基线落盘：** 已将 `v1.9.2` 发布回执、锁文件修复及 Devnet `T-06` 验收脚本提交至 `main`（`025082a`）并打 `v1.9.2` tag。
- **静态白名单 vs ADR-006 动态外域边界对齐（消除 `V-06` / `V-07` / Phase 2D 共同代码阻塞）：**
  - `packages/shared-types/src/dynamic-url-guard.ts` + `guards.ts` + `index.ts`：统一导出 `validateStorageUrlOrCanonicalUri()`，使 `SpaceManifestV1` 的 `publicGatewayPrefix` 与 `items[].contentUri` 同时支持 14 条静态快车道、canonical URI 与合规公开 HTTPS 自定义域，继续硬阻断 `http://`、私网/回环 SSRF、非标准端口与含凭据 URL（`validateExternalGatewayUrl` 仍严格守卫 14 条静态白名单）。
  - `packages/storage-drivers/src/byos-media-migration.ts` / `byos-migration.ts` / `migration-planner.ts` / `r2-multipart-upload.ts`：支持从自定义 HTTPS 源域迁移自有媒体，同时保持 YouTube / Bilibili / 手动 Google Drive 外链原样保留。
  - `apps/social-hub/src/components/MarkdownRenderer.tsx`：改用 `isRemoteOriginSessionGranted()`，允许已获用户动态授权的自定义域图片/链接正常渲染，同时继续中和未授权钓鱼外域与 XSS（`EC-13` 通过）。
  - `AGENTS.md`（红线 3）与 `docs/DATA_SCHEMAS.md` 口径同步对齐。
- **两处真机安全/体验缺陷修复与 `favicon.ico` 清理：**
  - `packages/sdk-adapter/src/host-remote-permission.ts`：1) 修复 `host-unavailable` / 非宿主模式下点击自定义域发现卡未写入会话授权缓存导致无限锁定的问题；2) 修复 Android 真机实测中捕获的 **`HostTimeoutError` 绕过漏洞**（原生权限弹窗等待超 ~6s 时 `@parity/product-sdk-host` 返回 `HostTimeoutError`，此前误按 `host-unavailable` 放行至 `fetch()`；现严格返回 `PERMISSION_DENIED_BY_USER` + `err.remotePermTimeout`）。
  - `apps/social-hub/index.html`：新增 `<link rel="icon" href="data:," />` 消除移动端 `favicon.ico` 404 网络报错。
- **验证结果：**
  - **本地门禁：** `npm run verify:local`（构建、类型检查、**81/81** 测试）全绿；所有改动源码文件均 `<= 284` 行。
  - **Host E2E：** `DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e`（`@parity/truapi-host@0.29.0`）**4/4 通过（6.1s）**，且 `discover-origin-host.spec.mjs` 夹具已升级为完整自定义 HTTPS 域 `SpaceManifestV1`。
  - **Android 真机实测（`Redmi K30 5G` / Android 12 / Polkadot Dev `1.0.0 build 66`）：**
    1. 查明此前加载旧包 `/assets/index-BwhGwOiM.js` 与 CORS 报错的根因（旧 WebView 标签长期驻留包缓存）；冷重启后自动拉取最新 `v1.9.2`（`/assets/index-AbCnItqY.js`），`CDP_PORT=9223 node scripts/desktop-qa-patrol.mjs` 四页签 `0px` 溢出、5 项交互全过、`0` 异常、`0` 控制台错误、`0` CORS/RPC 错误、`FlightRecorder attached: true`（报告：`reports/desktop-qa-patrol-1795699459143.json`）。
    2. **`V-02` 全闭环通过：** 实测原生弹窗 `Don't allow` 立即返回 `PERMISSION_DENIED_BY_USER`（0 请求泄露）、同会话重试 `16ms` 记忆拒绝；`Allow always` 正常放行进入远端请求；`am force-stop` 整机冷重启后重新进入 `v1.9.2`，`Allow always`（`v02-allow2.example.org`，`63ms`、0 弹窗）与 `Don't allow`（`v02-deny2.example.org`，`22ms`、0 弹窗、0 泄露）均确认持久化。
  - **Desktop 说明：** 本机运行中的 `polkadot-desktop-0.1.4-x86_64.AppImage` 未携带 `--remote-debugging-port=9222`，本次未强杀用户桌面进程。
- **下一步：** 1) 若确认发布本次安全与 ADR-006 修复，原地发布为 `v1.9.3` 至 `dotversehub30.dot`；2) 按需补充绑定自定义域名的 R2 测试桶实测（`V-06` / `V-07`）及带 `--remote-debugging-port=9222` 启动 Desktop 的 `qa:patrol`；3) 按需启动 Phase 2D（`V-08` → `T-09` / `T-10`）。

## 14. 2026-11-26 `v1.9.3` 原地发布与 Desktop 真机双巡检闭环

- **发布前 Desktop 真机巡检（`v1.9.2`）：** 在用户以 `--remote-debugging-port=9222` 重启的 `Polkadot Desktop 0.1.4` 上实跑 `QA_TARGET=polkadot://app.dotversehub30.dot npm run qa:patrol`：加载 `/assets/index-AbCnItqY.js`，4 页签 `0px` 溢出、5 项深度交互全 `OK`、`0` 异常、`0` 控制台错误、`0` 网络错误、`FlightRecorder attached: true`（报告：`reports/desktop-qa-patrol-1795701226044.json`）；顺手优化 `scripts/desktop-qa-patrol.mjs` 优先跳过 `file://` Electron 壳页匹配实际 `webview`。
- **候选门禁（`v1.9.3`）：** 递增 `appVersion: [1, 9, 3]` 与诊断版本 `'1.9.3'`，`npm run verify:local` **81/81** 全绿，`0.29.0` Rust-WASM Host E2E **4/4（6.1s）** 全绿，构建产物 `/assets/index-DrzNw3BS.js`。
- **`v1.9.3` Devnet 原地发布回执（`dotversehub30.dot`）：**
  - **Bulletin Chain：** Root CID `bafybeifqtqck6qvhv7vo5hiotfigc5vbt3eptyazl6syrekakhlt6er6xy`，Block `1816256`（tx `0x02f008ad6974b8058257b9360223b5afa327a06e193eda8395f31d76acccb88d`），全部 12 个分片通过 GRANDPA 最终确认，**P2P retrieval `✓ (303ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` `contenthash` Block `16253287`（tx `0x931fb3aa0a816b20bf7f097bcf52244fc9ea060095a6fdec65ed6eb58db2054d`）；应用子域 `app.dotversehub30.dot` 原子更新 `contenthash + executable`（tx `0xd7ae3b6919ab66b4c048fcf97bd216b742bfe6bbba8b372ee0ed5eba6886f73e`）。经 `dotns content view` 与 `dotns text view app.dotversehub30.dot executable` 独立回读，主域与子域均为新 CID 且 `{"$v":1,"kind":"app","appVersion":[1,9,3]}`；Web 网关 `https://dotversehub30.dev-dot.li/` 返回 `HTTP 200`。
- **发布后 Desktop 真机自动拉取巡检（`v1.9.3`）：** 重载 `polkadot://app.dotversehub30.dot/` 后，Desktop 自动拉取最新 **`/assets/index-DrzNw3BS.js`**，`npm run qa:patrol` 四页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常、`0` 控制台错误、`0` 网络错误、`FlightRecorder attached: true`（报告：`reports/desktop-qa-patrol-1795704299095.json`）。
- **后续可选方向：** 1) 如需补完 Phase 2A 最后两项外域真桶证据，可绑定自定义域到 R2 测试桶完成 `V-06` / `V-07`；2) 或直接进入 Phase 2D（本机 Linux 环境联调 `ps-node` `V-08` → `T-09` / `T-10` → `v2.0.0`）。

## 15. 2026-11-27 Phase 2D 完成（`V-08` + `T-09` + `T-10` / `v2.0.0` 候选就绪）

- **真实 `psnode 0.1.0` 二进制联调（`V-08`）：** 在本机 Linux（`rustc 1.93.0`）直接启动 `/data/gitRespo/research/personal-space/target/debug/psnode`（`c6b38e3`，严格遵循 ADR-010 零 Rust 重写），完成 `init` → `serve` → `pair` → `GET /v1/node` → `claim` → 挑战登录 → 小文件与 `150 KiB` 断点分片上传 → 原地覆写 → 公开免鉴权回读与 SHA-256 校验 → 委托检查 → `withdraw` → `logout` 全流程实测，并顺手修复原地覆写 `file_id` 保留与魔数嗅探 `kind` 匹配两处真实协议细节。
- **`T-09` 存储驱动与协议实现（单文件均 `<= 297` 行）：**
  - `docs/DATA_SCHEMAS.md`、`packages/shared-types/src/{schemas.ts,guards.ts,dynamic-url-guard.ts,flight-recorder.ts}`：扩展 `StorageDriverType` 支持 `'ps-node'`、新增非敏感 `psNodeSpaceId`、声明 `ps-node` 驱动能力、加固 `FlightRecorder` 脱敏规则。
  - `packages/sdk-adapter/src/ps-node-signer.ts`（+ `types.ts`/`host-sdk-adapter.ts`/`mock-host-adapter.ts`）：支持 Host 真钱包 `sr25519-substrate-bytes` 与 Dev/Mock `ed25519` 控制器签名。
  - `packages/storage-drivers/src/{ps-node-protocol.ts,ps-node-client.ts,ps-node-session.ts,ps-node-driver.ts,storage-audit.ts,migration-planner.ts,local-kv-store.ts}`：实现 `PsNodeClient` 与 `PsNodeStorageDriver`（严格 11 字段挑战校验、仅内存 Bearer 会话 + `LocalKvStore` 剥离防护、`4.5s` 离线提示 `VF-19`、委托过期阻断写入但保留读者公开只读软警告 `VF-26`、`ps-node → R2` 迁移预检降级说明）。
- **`T-10` 折叠 UI 与双语词典：**
  - `apps/social-hub/src/{services/ps-node-ops.ts,services/content-reader.ts,services/migration-ui-ops.ts,components/PsNodeSetupFields.tsx,components/StorageSetupWizard.tsx,components/StorageSovereigntyCard.tsx,components/MigrationPreflightModal.tsx,i18n/locales/{zh-CN,en}/{errors.ts,storage.ts}}`：将 `ps-node` 完整折叠在「数据与存储主权 → 高级自托管节点」抽屉内，不干扰普通用户 R2/Pinata 95% 默认路径。
- **验收门禁结果：** `npm run verify:local` **88/88** 全绿（含新增 `v2-phase2d-ps-node.test.ts` 与 `v2-phase2d-ps-node-ui.test.tsx`，覆盖 `VAT-16`/`VAT-17`）、全仓 `<= 300` 行、0 直接 `@parity/product-sdk*` 导入、`@parity/truapi-host@0.29.0` Rust-WASM Host E2E **4/4（6.6s）** 全绿、编译后 `PsNodeStorageDriver` 直连真实 `psnode 0.1.0` 二进制 **4/4** 全绿。
- **`v2.0.0` Devnet 原地发布回执（`dotversehub30.dot`，2026-11-27）：**
  - **Bulletin Chain：** Root CID `bafybeidbaqaka62bmsaq46iecv46mgunemm7enaui3eglnbfe45azzypue`，Block `1823201`（tx `0xb4afa610469e29a571e23fbd4e8aca85ed6ca612c91c1e54e632d5ad19889d1b`），12 个分片全部 GRANDPA 最终确认，**P2P retrieval `✓ (2050ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` `contenthash` Block `16273978`（tx `0xd002f614b6371244363712fb0184d220c602898102502bb52a7987d4e319b9ab`）；应用子域 `app.dotversehub30.dot` 原子更新 `contenthash + executable`（tx `0x8296d8fd3f67b3e8274f997366dda5b26898b6b434a2ea8d40fbfdefa07935ae`）。经 `dotns content view` 与 `dotns text view app.dotversehub30.dot executable` 独立回读，主域与子域均为新 CID 且 `{"$v":1,"kind":"app","appVersion":[2,0,0]}`；Web 网关 `https://dotversehub30.dev-dot.li/` 返回 `HTTP/2 200`。
  - **发布后 Desktop 真机自动拉取巡检（`v2.0.0`）：** 重载 `polkadot://app.dotversehub30.dot/` 后，Polkadot Desktop `0.1.4` 自动拉取最新 **`/assets/index-7QxC3io4.js`**，`npm run qa:patrol` 4 页签 `0px` 溢出、5 项深度交互全 `OK`、`0` 异常、`0` 控制台错误、`0` 网络错误、`FlightRecorder attached: true`（报告：`reports/desktop-qa-patrol-1795746334644.json`）。
  - **后续按需项：** 自定义域 R2 真桶（`V-06`/`V-07`）与公网 HTTPS `ps-node` VPS 联调可在具备对应域名/服务器时按需补充。

## 16. 2026-11-27 `v2.1.0` 原地发布完成（跨设备真熵加密存储保险箱 + Host 规范入口收口 + 多空间切换）

- **方案 A 跨设备端到端加密 BYOS 保险箱（`EncryptedByosVaultV1`）：**
  - `docs/DATA_SCHEMAS.md`、`packages/shared-types/src/{byos-vault.ts,schemas.ts,index.ts}`：新增向后兼容的 `SpaceManifestV1.encryptedByosVault` 与 `UserByosStorageSettingsV1.syncVaultAcrossDevices`。
  - `packages/sdk-adapter/src/byos-vault-crypto.ts`（+ `types.ts`/`host-sdk-adapter.ts`/`mock-host-adapter.ts`）：仅使用波卡 Host RFC-0007 `deriveEntropy('dotverse:byos-vault-aes256:v1')` 派生 256-bit 密钥 + `AES-256-GCM` 加解密（**安全红线：绝不降级到公开地址派生密钥；绝不含 `ps-node` 内存 Bearer 令牌**）。
  - `packages/storage-drivers/src/{vault-sync-helper.ts,local-first-engine.ts}`、`apps/social-hub/src/services/multi-space-ops.ts`、`StorageSovereigntyCard.tsx`：保存 BYOS 时自动加密写入清单（默认勾选开关，关闭即移除）；新设备（Linux / macOS / Android）登录后拉回清单即自动解密恢复 R2/Pinata 写入配置（0 手动重填）。
- **Host 规范入口收口与同账户多空间切换：**
  - `apps/social-hub/src/services/multi-space-ops.ts`、`components/{WorkspaceBanners.tsx,MySpaceHeroCard.tsx,OnboardingPanel.tsx}`、`App.tsx`：Host 容器内误开根域 `dotversehub30.dot` 时展示横幅一键切换至规范入口 `polkadot://app.dotversehub30.dot/`；「我的空间」识别链上同一账户名下所有 `.dot` 空间（如 `jon123` / `jon2343`）支持下拉一键切换。
- **验证门禁：** `npm run verify:local` **91/91** 全绿（新增 `apps/social-hub/test/v21-vault-and-multispace.test.tsx`），全仓单文件 `<= 300` 行，0 越层 SDK 导入，`0.29.0` Rust-WASM Host E2E **4/4（6.0s）** 全绿。
- **`v2.1.0` Devnet 原地发布回执（`dotversehub30.dot`，2026-11-27）：**
  - **Bulletin Chain：** Root CID `bafybeif2jeapcrvqabegeeqi6lhthun4qjnurpnevf2ip6iqnzgx7l6uve`，Phase A Block `1823969`（tx `0xfd2ba929755a738acb46f4405da04e2ad41cebb7df6b485eb5435880b606a47b`），Phase B 最终根 Block `1823972`（tx `0xe74d845331089673643df6001975a43c3cd147f287498e492b92e336c97c44ff`），12 个分片全部 GRANDPA 最终确认，**P2P retrieval `✓ (225ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` `contenthash` Block `16276283`（tx `0x62618da97941f1cad56030fab84b2bb180a813ba8fde32ddb207fc1e6b861c16`）；应用子域 `app.dotversehub30.dot` 原子更新 `contenthash + executable`（tx `0x73fe4e51c0a7fdd6a55a9c8a8647148e0881a636ca45add64e256f14df63e478`）。经 `dotns content view` 与 `dotns text view app.dotversehub30.dot executable` 独立回读，主域与子域均为新 CID 且 `{"$v":1,"kind":"app","appVersion":[2,1,0]}`；Web 网关 `https://dotversehub30.dev-dot.li/` 返回 `HTTP/2 200`。
  - **发布后 Desktop 真机自动拉取巡检（`v2.1.0`）：** 重载 `polkadot://app.dotversehub30.dot/` 后，Polkadot Desktop `0.1.4` 自动拉取最新 **`/assets/index-4MbL0NyB.js`**，`npm run qa:patrol` 4 页签 `0px` 溢出、5 项深度交互全 `OK`、`0` 异常、`0` 控制台错误、`0` 网络错误、`FlightRecorder attached: true`（报告：`reports/desktop-qa-patrol-1795751012539.json`）。

## 17. 2026-11-27 `v2.1.1` 热修复发布（`SpaceRegistry` 超 50 条自动翻页，修复多空间切换与发现页截断）

- **根因定位：** 线上 Asset Hub `SpaceRegistry` 空间总数已增至 `90` 个（`jon2343.dotversehub30.dot` 位于 `#52`），原 `HostChainAdapter.listSpaceRecords()` 与 `queryCirclesList()` 硬编码仅查 `[0, 50)`，导致 `#50+` 空间在多空间下拉切换器、新设备自动恢复与发现广场中均不可见。
- **修复与门禁（`6f81cc9`）：** `host-chain-adapter.ts`、`host-circle-ops.ts` 改为每页 50 条自动翻页循环（最多 20 页 / 1000 条），`multi-space-ops.ts` 增加冷启动单次重试；新增翻页单测，`npm run verify:local` **92/92** + `0.29.0` Rust-WASM Host E2E **4/4（6.2s）** + 真链实查 90 个空间均全绿。
- **`v2.1.1` Devnet 原地发布回执（`dotversehub30.dot`，2026-11-27）：**
  - **Bulletin Chain：** Root CID `bafybeiat5q2dqa5spe7e4ttfkvq2i2jmoew6x3xqctazlscb36auyck37m`，Phase A Block `1825576`（tx `0xb2f9419c...`），Phase B 最终根 Block `1825579`（tx `0xd5df9d5374af2618ee96b64830d53fc1eeef5076009dcff822af55a5e8e6e8bb`），12 片全 GRANDPA 最终确认，**P2P retrieval `✓ (360ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` Block `16281121`（tx `0xfea17b761138ecdf7d86b2954694b3362bdd6e369d08602088aa79d85b558243`）；`app.dotversehub30.dot` 原子更新 tx `0x74b8f276b4d80c0b28b22b08e47d1875d8bf9e4eb7f7f215bc6f0da4979bf10f`；`dotns` 独立回读双域 CID 一致且 `executable.appVersion=[2,1,1]`，Web 网关 `HTTP/2 200`。
  - **Desktop 真机自动拉取巡检（`v2.1.1`）：** 重载 `polkadot://app.dotversehub30.dot/` 后自动拉取 **`/assets/index-34vrM-MX.js`**，`qa:patrol` 4 页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常、`0` 报错、`0` 网络错误（报告：`reports/desktop-qa-patrol-1795760678435.json`），且真机实测「我的空间」多空间下拉框完整展示 `jon2343.dotversehub30.dot` 与 `jon123.dotversehub30.dot`。

## 18. 2026-11-27 `v2.1.2` 发布完成（Host 交易超时/补播 + BYOS 表单防清零校验 + 右上角空间切换器）

- **问题修复（`5657b92`、`3f80ce2`）：**
  - **Host 交易通道加固（`host-revive-client.ts`、`truapi-v1-compat.ts`、`host-chain-adapter.ts`）：** `submitAndWatch` 超时由 `65s` 放宽至 `150s`，记录签名回传阶段 `[stage=..., mode=..., signed=...]`，手机签名回传后若 Smoldot `validate$` 卡顿超过 `10s` 自动触发 `PolkadotClient._request('transaction_v1_broadcast')` 补播并立即启动 `nonceWatcher`；`pendingBlobs` 改为仅在交易确认成功后清理。
  - **BYOS 表单防清零与占位校验（`StorageSovereigntyCard.tsx`、`migration-ui-ops.ts`、`space-storage-ops.ts`、`hub-controller.ts`）：** 点击已选中驱动不再重置已保存 R2 字段，拦截 `pub-demo.r2.dev` / 示例 Worker / 残缺 S3 凭据的保存与探针请求；保存与一键 R2 配置 `await` 完成加密保险箱写入并即时回调 `onSpaceUpdated` 弹出 `Sync to Chain`。
  - **右上角账户菜单空间切换器（`TopNavBar.tsx`、`App.tsx`）：** 多空间账户点击右上角 `● <dotName> ▾` 弹窗亦可直接切换空间。
- **验证门禁：** `npm run verify:local` **94/94** + `0.29.0` Rust-WASM Host E2E **4/4（6.1s）** 全绿，单文件均 `<= 299` 行。
- **`v2.1.2` Devnet 原地发布回执（`dotversehub30.dot`，2026-11-27）：**
  - **Bulletin Chain：** Root CID `bafybeiguo5v6c42gt6tjzuo3eflacjdxrklzru7yeo7yejnkxvgtxq6s2i`，Phase A Block `1826160`（tx `0x4c0255c7...`），Phase B 最终根 Block `1826164`（tx `0x8ec2f068aec1b25e1b627c0d1045c14827afb7218a3609addf4289f106cec703`），12 片全 GRANDPA 最终确认，**P2P retrieval `✓ (176ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` Block `16283125`（tx `0x32823814eda247e54dc2d3e1ca31393d7bc60c765e2cb4276ff3c55f44c598db`）；`app.dotversehub30.dot` 原子更新 tx `0x3ce8ac134c2fe630ed2b4b6b625d75803b20be5a31df979e0172df0729e34802`；`dotns` 独立回读双域 CID 一致且 `executable.appVersion=[2,1,2]`，Web 网关 `HTTP/2 200`。
  - **Desktop 真机自动拉取巡检（`v2.1.2`）：** 重载 `polkadot://app.dotversehub30.dot/` 后自动拉取 **`/assets/index-DADGcK_H.js`**，`qa:patrol` 4 页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常、`0` 报错（报告：`reports/desktop-qa-patrol-1795764709663.json`）。

## 19. 2026-11-27 `v2.1.3` 热修复发布（修复 Polkadot Desktop `0.1.5` `app.<domain>` 签名账户漂移 `Invalid.Payment`）

- **根因定位（Android `adb logcat` + Asset Hub `System.Account` 实证）：**
  - Polkadot Desktop `0.1.5`（`@parity/truapi@0.31.0`）加载 `polkadot://app.dotversehub30.dot/` 时，`truApi.system.getProductContext().productId` 返回 `app.dotversehub30.dot`。Desktop 在 `getAccount` 时剥离 `app.` 向手机请求 `dotversehub30.dot` 子树，派生出有余额账户 `5Cogp4Y3uX...`（`64.91 PAS`，`nonce=18`）；但在 `createTransaction` 签交易时原样透传 `signer.dotNsIdentifier = "app.dotversehub30.dot"` 给手机，手机按 `//product//app.dotversehub30.dot/0` 派生出 `5HMXMrzh...`（`0 PAS` 仅 5 PGAS、`nonce=0`）签名，导致 Asset Hub 以 `Invalid.Payment` 拒收。
- **修复与门禁：**
  - `packages/sdk-adapter/src/{host-kv-wrapper.ts,host-sdk-adapter.ts,index.ts}`：新增 `toCanonicalProductId()` 剥离前缀 `app.`，确保 `HostSdkAdapter` 派生账户、`createDualVersionHostSigner` 签交易与 Ring-VRF 别名统一使用根产品 ID `dotversehub30.dot`；同时 `detectHostProductDomain()` 优先读取 `polkadot:` 协议 `window.location.hostname`，消除 `polkadot://app.dotversehub30.dot/` 上的误显规范入口提示条。
  - `apps/social-hub/src/services/hub-controller.ts`（诊断版本号 `2.1.3`）、`apps/social-hub/polkadot-app-deploy.config.ts`（`appVersion: [2, 1, 3]`）、`packages/sdk-adapter/test/sdk-adapter.test.ts`（新增 `toCanonicalProductId` 回归单测）。
  - **验收门禁：** `npm run verify:local` **95/95** + `0.29.0` Rust-WASM Host E2E **4/4（6.3s）** 全绿，修改文件全部 `<= 299` 行。
- **`v2.1.3` Devnet 原地发布回执（`dotversehub30.dot`，2026-11-27）：**
  - **Bulletin Chain：** Root CID `bafybeiazs4wa62hpft6jfr67vummt2ywoah4n6slu7a355ginopx4g42dq`，Block `1830893`（tx `0xa80fa552ba1b642cbfbf71a3f0de44989ad98eaa096000b495c2646049e8a7e7`），**P2P retrieval `✓ (193ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` Block `16296954`（tx `0x5bcc910b17392ecf3eb3c361bd1ee5fae2ffb12c71766801ec68584483a070cc`）；`app.dotversehub30.dot` 原子更新 tx `0x3161a1ee419a8040e3d0e2072ad494b311180baa603aaddf23d60af0fe5ce31b`；`dotns` 独立回读双域 CID 一致且 `executable.appVersion=[2,1,3]`，Web 网关 `HTTP/2 200`。
  - **Polkadot Desktop `0.1.5` 真机自动拉取巡检（`v2.1.3`）：** 重开 `polkadot://app.dotversehub30.dot/` 自动拉取 **`/assets/index-XYLUUw-S.js`**（`version: "2.1.3"`），实测 `resolvedDappName: "dotversehub30.dot"`、`account: "5Cogp4Y3uXGZD6XaTpCn1C5fnr2X5AbKtLrvEKM9ASnjUp4u"`、`hasYellowBanner: false`，`qa:patrol` 4 页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常、`0` 控制台错误（报告：`reports/desktop-qa-patrol-1795792857456.json`）。

## 20. 2026-11-28 `v2.1.4` 发布与三端实机联调完成（已有缓存设备自动快进同步 + 冲突合并保留 BYOS 保险箱）

- **根因定位（macOS `19222` SSH CDP + Linux `9222` CDP + Android USB 三端实测）：**
  - 先验证底层加密跨设备完全一致：Linux `Polkadot Desktop 0.1.5` 成功用 RFC-0007 `deriveEntropy` 解密 macOS 上传至真实 R2 的 `encryptedByosVault`，还原出完整 R2 S3 配置。
  - 阻断自动加载的两处逻辑漏口：1）`space-storage-ops.ts` 在本地已有旧 `localManifest` 缓存时提前 `return`，未比对链上 `SpaceRegistry` 是否已由其他设备更新了新 `manifestUri`；2）`conflict-ops.ts` 与 `manifest-conflict.ts` 在无本地 BYOS 的设备上点击冲突 `Merge` 时，未先解密激活远端 `encryptedByosVault`，导致合并清单被上传到 `pub-demo.r2.dev` 并抹除保险箱。
- **修复与门禁：**
  - `apps/social-hub/src/services/{multi-space-ops.ts,space-storage-ops.ts}`：新增 `reconcileLocalWithOnChainSpace()`，即使本机已有本地缓存也会比对链上 `manifestUri`，0 待同步变更时自动快进拉取链上最新清单并解密激活 `encryptedByosVault`；即使存在本地待同步修改也会优先解密远端保险箱升级为真实 BYOS 驱动。
  - `packages/storage-drivers/src/manifest-conflict.ts`、`apps/social-hub/src/services/{conflict-ops.ts,hub-controller.ts}`、`apps/social-hub/src/App.tsx`：冲突 `Merge` 前先尝试解密激活 `remoteManifest.encryptedByosVault`，合并优先保留真实 BYOS `storageConfig` 与 `encryptedByosVault`，并同步刷新控制器与 React UI 中的 `byosSettings`。
  - `apps/social-hub/test/v21-vault-and-multispace.test.tsx`：新增旧缓存设备快进同步+自动解密与冲突合并保留保险箱回归单测。
  - **验收门禁：** `npm run verify:local` **96/96** + `0.29.0` Rust-WASM Host E2E **4/4（6.2s）** 全绿，修改文件全部 `<= 298` 行。
- **`v2.1.4` Devnet 原地发布与三端实机闭环回执（`dotversehub30.dot`，2026-11-28）：**
  - **Bulletin Chain：** Root CID `bafybeif6aitbkzfuwishlg5ejmitvngmzvbpnnzzek5abjeashfzl64f4u`，Block `1838549`（tx `0x541cd58a590508d1ae29cb52f595cf0add8c45ecf84e6ca798abe0fe175e4ed8`），**P2P retrieval `✓ (185ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` Block `16322565`（tx `0x548833393cb332051d94ca86a56bbcdb6df09ca17f906e49b877da47531c21e3`）；`app.dotversehub30.dot` 原子更新 tx `0xe201a09a645a424b151abe678c63cb034fae0c17cbcc349d5c40d4bd3262c946`；`dotns` 独立回读双域一致且 `executable.appVersion=[2,1,4]`，公开网关 `HTTP/2 200`。
  - **macOS + Linux + Android 三端实机闭环验证：** macOS 与 Linux 双端 Polkadot Desktop `0.1.5` 均自动拉取 `/assets/index-CPTBtY50.js`（`v2.1.4`）；macOS 签发同步 `seq=6` 含 `encryptedByosVault` 清单至真实 R2（`210c95fa...`）并更新 Asset Hub（真实 R2 探针 `ok: true, 3083ms`）；Linux 重载 `polkadot://app.dotversehub30.dot/` 后自动快进同步至 `seq=6`、弹出 `🔐 Auto-decrypted and restored your cross-device storage config (R2)` 提示条并自动切换至 `isByosLive: true`（`https://pub-83c64692e285413496f22ba45846a744.r2.dev/`），实测通过 R2 SigV4 写入鉴权，`qa:patrol` 4 页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常、`0` 控制台错误（报告：`reports/desktop-qa-patrol-1795845055860.json`）。
