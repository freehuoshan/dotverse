# 项目进展与交接日志（PROGRESS）

> **交接提示：** 任何 Agent 在开始编码或结束任务时，必须同步核对并更新本文件与 **[docs/FEATURE_TRACKER.md](./FEATURE_TRACKER.md)**（全量功能实现/测试/验收矩阵）。

---

## 1. 当前状态概览（Current Status）

* **当前所处阶段：** **`v2.1.7` 已原地发布至 `dotversehub30.dot`，历史三端实机联调 11/11 通过。** 本地最新 Git 标签仍是 `v2.1.4`，线上 `v2.1.7` 对应变更尚在工作区；`v2.1.8` 当前候选包含多空间待同步保护、草稿恢复和社群目录重试，尚未上线。最新复核见第 27 节。M1–M3 的 25/25 项核心功能是历史验收基线：
  * **M1（`v0.7.0`）：** 单域名收敛（`dotversehub30.dot`）、真实 Cloudflare R2 / Pinata IPFS / Arweave BYOS 直传与一键存储搬家、8KB 体验上限与媒体上链硬禁、`acct:<ss58>:*` 多账户隔离与链上自动恢复；
  * **M2（`v0.8.0`）：** `@parity/product-sdk-individuality` People Chain PoP 状态读取、Ring-VRF 上下文别名、Host `deriveEntropy` 真 X25519 私钥与链上社群成员公钥目录动态端到端加密、`StatementStoreAllowance` 跨节点 P2P；
  * **M3（`v0.9.0`）：** 创作者一键批量导入本地 Markdown / Obsidian 笔记包（YAML Frontmatter 解析 + 仅 1 笔链上目录轻指针更新）、结构化书单（`book_list`）、图文媒体动态（`media_post`）、仅作者私钥可解的 `private` 自加密模式、`SpaceManifestV1.signature` 密码学验签与 `manifest.circles` 自动同步、`redirectTo` 旧域重定向横幅与跳转、发现广场关注订阅（`acct:<ss58>:following-dots`）与分页、`AgentDiscoveryFeedV1` AI Agent 发现索引导出，以及 `@parity/product-sdk-renderer` `androidLimits` 零错误校验的 Polkadot App Pocket 个人 `.dot` 知识名片卡！
* **Products Devnet 线上唯一规范基础设施凭证（单域名架构，严禁新建编号域名）：**
  * **唯一规范域名：** `dotversehub30.dot`（同时承载主应用、子域名只读空间 `?space=` / `#<name>.dot`，以及作为独立 `.dot` 域名的共享零续费内容哈希源）
    * **Bulletin Chain 最新线上根 CID (`v2.1.7`, `appVersion: [2, 1, 7]`):** `bafybeiezmksxhlbdjhuij2zhk335tpk2q4g6cpvowoobttjfksk4xx6bxu`（Bulletin Block `1842025`，P2P `217ms`；主域 DotNS @ Asset Hub Block `16330188`；`app.dotversehub30.dot` `executable.appVersion=[2,1,7]`；macOS 与 Linux Desktop `0.1.5` 双端实机自动拉取 `/assets/index-D6545wba.js`，实机 11/11 跨设备联调全绿 + `qa:patrol` 0 异常/0 控制台错误全绿；详见下文第 21 节发布回执）。
    * **Cloudflare R2 一键配置无状态 Worker（`v1.7.2` 已线上生效）：** `https://dotverse-r2-provisioner.free-huoshan.workers.dev/provision-r2`（`Version ID: 8ee696ac-1899-48ce-bb1c-a233b05586c8`，支持 3 步并行幂等调用、`cfut_`/`cfat_` 双令牌、camelCase R2 CORS 与 CORS-safe 异常处理；配套客户端零预检分步重试与新建桶 S3 探针重试已随 `v1.7.2` 发布至 `dotversehub30.dot`）
    * **Devnet Web 网关地址：** `https://dotversehub30.dev-dot.li`（子域名只读空间：`https://dotversehub30.dev-dot.li/#<subname>.dotversehub30.dot`；Host 内：`https://dotversehub30.dot/?space=<subname>.dotversehub30.dot`）
    * **域名链上所有者（用户手机钱包）：** `5FvErN9YQVAnetebpku8fce1FFMrLBc6r3qiuqpwrtuXF4Qc` (`0x58ac3103dcc9fa426fe4b04b06980c9038ec67cf`)
  * **Asset Hub `SpaceRegistry` 智能合约（`pallet-revive` 真实链上部署）：**
    * **合约 H160 地址：** `0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35`（Block `15894067`）
  * **共享 Product Icon CID：** `bafk2bzaceaocc46iy4i4xldossa4llzw64r2xofuw4xy5da7o5qxyij2bhc5e`
  * **旧包与旧域名清理：** `apps/space-template` 与 `dotversespace30.dot` 已彻底移除/退役。
* **本地守护进程状态：**
  * 2026-11-30：Linux Polkadot Desktop `0.1.5` 的 `9222` 可达，应用 WebView 正在加载 `v2.1.7` 的 `/assets/index-D6545wba.js`；ADB 可见 Redmi K30 5G，本轮未跑 Android 交互。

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

## 21. 2026-11-28 `v2.1.5` ~ `v2.1.7` 全功能三端实机自动化联调与 12 项核心缺陷根治（11/11 全绿收官）

- **根治缺陷清单：**
  1. **R2 单传视频 `HTTP 411 Length Required`（`packages/storage-drivers/src/r2-s3-sigv4.ts`）：** `putObjectToR2S3` 将 `File`/`Blob` 转为 `Uint8Array<ArrayBuffer>` 保证显式 `Content-Length`，支持 `AbortSignal` 立即取消，并升级为 6 次递增退避重试（`250/500/800/1100/1500ms`）。
  2. **R2 大视频分片冷连接瞬断（`r2-s3-multipart.ts`、`r2-multipart-upload.ts`、`byos-connection-probe.ts`、`whitelisted-drivers.ts`）：** 分片阈值/片大小降为 `8 MiB`（符合 S3 5 MiB 下限），为 `InitiateMultipartUpload` (`POST ?uploads=`)、`UploadPart`、`CompleteMultipartUpload` (`POST ?uploadId=`) 全部补齐 6 次退避重试，同时为 R2 公开探针 `GET` 与 `getJson` 补齐瞬断自动重试。
  3. **Polkadot Statement Store 跨设备群聊失效与多设备去重碰撞（`packages/sdk-adapter/src/host-statement-adapter.ts`）：** 修复 `expiry` 为 64 位 `(unixSeconds << 32n) | seq`（根治 `alreadyExpired`）；先直发免配额弹窗阻塞（仅失败时按需请求 `StatementStoreAllowance`）；改为完整 `stmt.data` 去重 + 随机 31 位起始 `seqCounter` + 断线自动重订/重试，实测 Linux ↔ macOS 双向群聊 **3.6s** 送达。
  4. **多空间切换误删原空间 R2 清单（`pending-chain-sync.ts`、`multi-space-ops.ts`、`space-storage-ops.ts`、`hub-controller.ts`、`m3-space-ops.ts`）：** `markManifestSyncedOnChain` 新增 `preservePreviousSyncedUri` 与 `activeDotName` 同域校验，切换/恢复空间严禁删除前空间清单，杜绝 `jon2343 ↔ jon123` 切换丢失清单。
  5. **跨设备存储切换/迁移传播与顺序修复（`vault-sync-helper.ts`、`local-first-engine.ts`、`manifest-conflict.ts`、`multi-space-ops.ts`、`conflict-ops.ts`、`space-storage-ops.ts`）：** 搬家时以目标 `targetByosSettings` 签入新保险箱并在发链上交易前先落盘待同步状态；跨设备快进/冲突合并/多空间切换按 `if-newer` / `always-if-different` 自动更新本机 BYOS 凭据。
  6. **跨设备删长文清理嵌入图片 & UI/发现页修复（`remote-cleanup.ts`、`discovery-matcher.ts`、`OnboardingPanel.tsx`、`CirclesPanel.tsx`、`StudioEditorPanel.tsx`、`host-circle-ops.ts`）：** 删除他端长文时回读远端文章一并清理嵌入 R2 图片；发现广场 50+ 空间搜索置顶匹配域并按 `${uri}#${updatedAt}` 版本缓存；编辑资料面板随空间切换同步字段；社群面板显示已加入状态与含线缆封装的 512B 精确计数。
- **验收门禁与线上发布回执（`v2.1.7`，`dotversehub30.dot`，2026-11-28）：**
  - **本地门禁：** `npm run verify:local` **99/99** + `0.29.0` Rust-WASM Host E2E **4/4（6.4s）** 全绿，全部源码文件严格 `<= 299` 行。
  - **Bulletin Chain：** Root CID `bafybeiezmksxhlbdjhuij2zhk335tpk2q4g6cpvowoobttjfksk4xx6bxu`，Block `1842025`（tx `0xed6eb14dacb02ef6e6727711d9e41c8a75423433a6acb4dc071c8797b54d8d35`），**P2P retrieval `✓ (217ms)`**。
  - **DotNS（Asset Hub）：** 主域 `dotversehub30.dot` Block `16330188`（tx `0x421c44b5ea0cd2721d923f0e0791a58cfa671f9b47b4d609f2d801e1c572b685`）；`app.dotversehub30.dot` `appVersion: [2,1,7]` 最终确认（tx `0xb349f2e1145cf61f5968ac51024020662be4b0966038a6bb9ebda012ebe7d660`），公网网关 `HTTP/2 200`。
  - **Linux (`9222`) + macOS (`19222`) + Android (`41f95a31`) 三端实机联调矩阵（`11/11` 全绿）：** 双端版本与 R2 探针、PNG+短帖跨端读取与删除 404、长文编辑+跨端删除清理嵌入 PNG、1.5MB 单传视频（HTTP 206 + 删除 404）、10MB 分片视频（HTTP 206 + 删除 404）、私密 E2EE 密文验证与跨端解密、存储守卫+备份+`jon2343↔jon123↔jon2343` 多空间切换、发现广场 13 空间检索、`19` 社群列表 + Linux↔macOS 3.6s 双向实时 Statement Store 群聊、零异常与 Android 运行健康全部通过；已清理全部临时测试 R2 对象；`qa:patrol` 4 页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常、`0` 控制台错误（报告：`reports/desktop-qa-patrol-1795860445947.json`）。

## 22. 2026-11-30 进度复核与多空间待同步保护

- **线上/工作区对齐：** 公开 Devnet 入口 HTTP 200；通过 Linux Desktop `0.1.5` CDP 只读复核线上 WebView 的 `/assets/index-D6545wba.js`。修改前本地工作区构建也得到同名 JS。`main` 为 `42da3f1`（标签 `v2.1.4`），比本地 `origin/main` 跟踪引用超前 10 个提交；后续 `v2.1.7` 变更尚未提交。本轮未修改线上版本、未写链。
- **本轮完成（`F-14`、`F-23`）：** `apps/social-hub/src/services/multi-space-ops.ts` 的 `switchActiveOwnedSpace` 在加载目标之前和应用目标清单之前检查当前账户的待同步状态，避免覆盖原空间本地清单或重置待同步 URI。`App.tsx` 统一提示先同步，`MySpaceHeroCard.tsx` 仅在切换成功后显示成功消息；右上角与「我的空间」两入口均覆盖。
- **验证：** `apps/social-hub/test/multi-space-pending-sync.test.ts` 先复现切换错误成功，修复后验证原清单/待同步记录不变，并回读同步后的模拟链指针；`edge-cases-ui-controller.test.ts` 固定 R2 写入响应与无外网的发现页夹具，消除一次 5s 超时（`F-16`）。`npm run verify:local` 构建、类型检查和 **100/100** 测试通过；`DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e` **5/5（8.6s）**，新增 `multi-space-host.spec.mjs` 验证两入口保留待同步短帖、同步后可以切换，使用 `0.29.0` Rust-WASM 内核和模拟链数据。`git diff --check` 与源码 300 行门禁通过。
- **接续：** 先把现有 `v2.1.7` 发布基线与本轮 `F-14`/`F-23` 修复分别整理入 Git，再为修复候选递增 `appVersion`，原地发布后回读双域 CID、应用版本与 Desktop JS。外域验收 `V-06`（`F-16`/`F-17`）仍需绑定自定义域的 R2 测试桶，`V-07`（`F-18`）仍需真实 Devnet 自定义域卡片；两项未计入本轮通过结果。

## 23. 2026-11-30 `v2.1.8` 候选构建与发布进度

- **候选：** `polkadot-app-deploy.config.ts` 的 `appVersion` 及 `hub-controller.ts` 的诊断版本均递增至 `2.1.8`。恢复 `scripts/deploy-devnet.mjs`：使用 PAD 官方本地预检和 CAR 分块 API，仅检查 `apps/social-hub/dist`，校验规范域名、单一应用、构建入口及每个分块的大小。`npm run verify:local` **100/100**；`0.29.0` Rust-WASM Host **5/5（9.7s）**；入口 JS 为 `/assets/index-D4mbiwah.js`，本地 CAR 11 帧，最大 `922056` 字节。
- **Bulletin：** PAD `0.24.0` 轮询确认候选根 CID `bafybeigkvciul2jj3ojgzjgksqbftlsc3w76zytbsr5jh6whavbtltylwy` 及全部 12 个块最终确认（Block `1866168`，tx `0x47d6818aa73b5b8633de876b86cba67fd819e37470a595b1f6af4cca8d11e6a4`）。独立 P2P 探针本次未通过；Devnet IPFS 网关 CAR HTTP 200（`3211621` 字节）。
- **DotNS：** PAD 报告主域已属当前手机签名会话；无交互终端的尝试停在 `Link content`，复查主域仍指向 `v2.1.7`。随后在交互终端重试，Bulletin RPC 分块查询/提交未返回，已中止重试，尚未发起手机签名。发布前主域和 `app.` 子域的 CID 已独立回读一致，`appVersion` 为 `[2,1,7]`。
- **接续（`VAT-18`；`F-14`、`F-23`）：** Bulletin RPC 恢复后，在交互终端从仓库根目录执行 `npx --no-install pad ./apps/social-hub/dist dotversehub30.dot --env devnet --environment-file scripts/pad-devnet.environments.json --no-transfer-to-signedin-user --js-merkle`，按 `Link content` 提示完成手机签名。随后回读两个域名的 CID 及 `executable`，并复核 Desktop 实际加载的 JS 和入口 HTTP 状态。

## 24. 2026-11-30 三端回归与无需发布的测试路径

- **本轮真机：** Android 原生 WebView 对线上 `v2.1.7` 严格巡检 5/5；Linux Desktop 同版 4/5，社群列表返回 0 条，按钮计数和超限保护仍正常。macOS SSH 未连通。本轮不是三端全功能通过，详细测试矩阵和运行命令见 [THREE_PLATFORM_QA.md](./THREE_PLATFORM_QA.md)。
- **已修复（`F-13`、`F-19`、`F-20`、`F-23`）：** 「开始写作」恢复自动保存草稿，不再按标题误删同名草稿；空白只能由明确的「新建空白」等操作触发。社群目录增加加载状态、超时、可见错误、重试及诊断记录。巡检改用实际存储抽屉/语言控件并核对状态变化，社群为空或新网络错误不再误判通过。
- **无需发布的回归门禁：** 构建、类型检查及 **100/100** 本地测试；Rust-WASM Host **9/9（21.0s）**，含移动视口创作、Markdown 导入、备份、社群聊天和异常恢复。Chopsticks `--write-fork` 已验证启动、运行时读取和本地出块；场景绑定阶段超时，业务写入未验收。
- **发布候选变化：** 含上述修复的新本地入口为 `/assets/index-D_fEaQGp.js`，通过离线发布预检但未上传。第 23 节 Bulletin CID 属于旧候选，不能关联成这次通过本地门禁的包；线上仍是 `v2.1.7`。恢复 macOS CDP 后优先定位 Linux 社群目录，并补三端真签名、存储、密文与 P2P，再决定发布。

## 25. 2026-11-30 Parity PPN 本地发布闭环与 macOS 恢复

- **PPN 本地多链（`F-02`、`F-03`）：** 在 Linux 运行 `@parity/ppn@0.19.1`。`scripts/qa-ppn-health.mjs` 实测 Relay/Asset Hub/People/Bulletin/Web3 Storage **5/5 最终高度增长**；`scripts/qa-ppn-space-registry.mjs --write-local` 在本地块 `17` 部署合约并回读目录指针创建/更新、分页、PoP 社群。
- **本地分发（`F-04`、`F-22`、`F-24`）：** 最新 `v2.1.8` 只上传到 PPN Bulletin（24 个数据块，CID `bafybeiatgitzqj7jwphoslrgyjp7yvmuy7j5zfugpzqixqqstb2kvj7x74`）。本地 `dotversehub30.testnet` 与 `app.dotversehub30.testnet` 独立回读同 CID，应用 `appVersion=[2,1,8]`；IPFS 入口与 JS HTTP 200 且逐字节匹配，Chromium 成功渲染四页签。线上仍是 `v2.1.7`。
- **原生三端（`F-19`、`F-20`、`F-23`）：** 使用专用 SSH key 恢复 macOS `19222`。三端同轮核对现网 `v2.1.7`：Android 5/5；Linux、macOS Desktop `0.1.5` 都是 4/5，社群目录为空，其余通过。三端都尚未加载 PPN 构建作为原生宿主应用；Android 当前包不接受 stack 导入深链。后续对接支持 PPN 的宿主并隔离测试配置，同时定位两个 Desktop 的目录失败。端口、测试回执、命令见 [THREE_PLATFORM_QA.md](./THREE_PLATFORM_QA.md)。

## 26. 2026-12-01 TrUAPI 宿主到 PPN 的社群读写

- **`F-02`、`F-03`、`F-19`：** 在 `scratch/host-e2e/{ppn-fixture.tsx,ppn-circle-signing.ts,e2e/ppn-circles-host.spec.mjs}` 加入显式启用的 PPN 集成场景。它校验三个本地节点身份，经 `getHostProvider` 连接真实 Rust-WASM Host；点击社群目录读取本地 `ReviveApi_call`，点击公开建群用宿主测试账号签名，确认最终性，再用独立 RPC 回读社群 ID `0x3a32283ccccc38a1d13a6b07c3839e1e70d3dec69a9a46184a175f7d14225955` 和正确的创建者。
- **门禁：** `npm run verify:local` **100/100**；`DOTVERSE_PPN_REGISTRY=0x5fbdb2315678afecb367f032d93f642f64180aa3 DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e` **11/11（1.1 分钟）**；PPN 重启保留原数据，五链最终高度复核 **5/5**。应用构建仍为 `index-D_fEaQGp.js`，本轮未发布到公共 Devnet。
- **下一步（`F-02`、`F-19`、`F-20`）：** 两台 Desktop 在现网社群页停留 36 秒仍为空，Android 和独立 Dwellir RPC 均读取 19 条。用隔离原生宿主构建继续排查链目录读取；三端切入 PPN 仍需能导入本地栈的客户端及本地合约配置。当前 PPN 浏览器夹具不代表原生手机签名或真实链上配额/P2P 验收。[复跑命令与证据](./THREE_PLATFORM_QA.md)。

## 27. 2026-12-01 会话接续复核：三端前台巡检通过，最新候选待发布

- **现场恢复（`F-02`、`F-19`、`F-23`）：** 后续巡检脚本 `scripts/desktop-qa-patrol.mjs` 只选择 `visibilityState === "visible"` 的目标；留存的三份线上 `v2.1.7` 报告（`reports/desktop-qa-patrol-1796093764417.json`、`1796093784423`、`1796093810346`）均 5/5，三端均读到 19 个社群、无新网络错误或控制台错误。这说明前一轮空列表不是持续故障，尚不能仅凭巡检判定根因。工作区 `useCircleDirectory` 已支持回到前台自动重载；`studio-workspace-host.spec.mjs` 新增对应回归覆盖。
- **候选与证据：** 本次重跑 `npm run verify:local`，构建、类型检查及 **100/100** 测试通过，复现本地 `v2.1.8` 的 `/assets/index-b3PFC_nK.js`。留存 `reports/host-e2e-results.json` 是更新的一轮 **12/12**（66.9s，含 PPN 社群读写和回前台重载）；本次未重跑该套件。现网公开入口 HEAD HTTP 200。已记录的公开 Bulletin CID 与本地 PPN 发布 CID 均属于较早构建，尚无本次候选的发布回执。
- **接续（`F-14`、`F-19`、`F-23`、`F-24`）：** `main` 仍为 `42da3f1`（`v2.1.4`），较本地 `origin/main` 超前 10 个提交。先核对并分清工作区的线上基线与新修复，再针对 `index-b3PFC_nK.js` 生成新发布包和 CID；原生宿主验证后，走公开 Bulletin 上传、DotNS 钱包签名及双域回读。原生客户端接入 PPN、三端真签名与 P2P 验收仍待补。

## 28. 2026-12-01 Parity PPN 本地三设备回归

- **本地链与分发（`F-02`～`F-04`、`F-22`～`F-24`）：** 恢复 Parity PPN `0.19.1` 原数据，五条链最终高度 **5/5** 继续增长。用仓库 `dotns` CLI `1.1.1` 上传当前 `v2.1.8` 构建至 PPN Bulletin（24 个数据块），CID `bafybeihqamcilifgnfmmntmltlwgpmwxbuuwklcuxsrxsrnepzhb3meysm`。本地 `dotversehub30.testnet` 与 `app.dotversehub30.testnet` 回读同 CID，`appVersion=[2,1,8]`；IPFS HTTP 200，入口 JS `index-b3PFC_nK.js` 与本地字节一致。`ppn-device-smoke.mjs` 在 Linux、macOS、Android 三个实际浏览器从 PPN 取包、验证四页签/主题/语言。公共版本未变更。
- **本地合约（`F-03`、`F-19`）：** `scripts/qa-ppn-space-registry.mjs --write-local` 在 PPN Asset Hub `19885` 部署新测试合约 `0xdc64a140aa3e981100a9beca4e685f962f0cf6c9`，验证指针创建/更新、分页、公开群加入及成员回读、无 PoP 拒绝、重复加入拒绝和满员拒绝。
- **三设备交互（`F-02`、`F-09`、`F-12`～`F-14`、`F-18`～`F-20`、`F-23`）：** `npm run verify:local` **100/100**；`scratch/host-e2e/device-test.mjs` 支持通过 loopback CDP 使用真实设备浏览器。完整 `0.29.0` WASM Host 套件 Linux **12/12**、macOS **12/12**、Android **12/12**。每端两个社群用例使用真实 PPN Asset Hub，浏览器宿主测试账户签名并等最终性，独立 RPC 验创建者；其余十项为夹具覆盖。真实设备发现测试交互差异，草稿提示先滚入视口、手机填写视频链接后先失焦再点击发布。命令与报告见 [THREE_PLATFORM_QA.md](./THREE_PLATFORM_QA.md)。
- **全功能验收未完成：** 浏览器宿主测试不代表三端原生 Polkadot 宿主。当前 Android Dev `1.0.0` build 69 无 `polkadotapp://stack` 接收 Activity，上游 Android nightly 源码仍按环境加载内置签名栈；上游 Desktop 源码也要求所选栈随包内置。原生测试需兼容本地签名栈的隔离客户端和 DotVerse 测试网络配置，优先补域名绑定、真实钱包批准/拒绝、People 身份与 P2P，再做 BYOS/密文、跨端恢复和 Pocket。现有生产配置不用于访问本地 PPN 合约。

## 29. 2026-12-01 本地 PPN 双桌面原生验收与 Android 构建阻塞

- **原生接入（`F-02`～`F-04`、`F-22`～`F-24`）：** 新增 `scripts/qa-ppn-native-config.mjs`，按 RPC 独立核对五链链名和 genesis，验证轻／全链规范摘要，生成本地签名栈和 Desktop 配置。官方 `trinity-stack 0.4.0 add` 验签通过。隔离编译 `polkadot-desktop-community@3f9498e`，Linux/macOS 原生 Electron `45.5.0` 都打开 `polkadot://dotversehub30.testnet/`。
- **候选对照：** 原构建双端 4/5，FlightRecorder 证实仍请求公共 Devnet Asset Hub genesis。隔离副本 `/tmp/opencode/dotverse-native-product` 用 `papi add ppn_asset_hub` 生成描述符，仅在该副本的 `host-revive-client.ts` 和 `dotns-utils.ts` 切换本地链与合约地址。入口 `index-DoDl8w5N.js`，本地 Bulletin 24 块，主域及应用子域同 CID `bafybeicfyytk4hp4m63bk4i655wy5yman6bjksbwu4phvyply6hdlc7enm`，应用 `appVersion=[2,1,9]`。双端原生巡检均 **5/5**，0 控制台/网络错误。主仓门禁 **100/100**；未更新公共 Devnet。
- **社群链上读写（`F-02`、`F-03`、`F-19`）：** Linux 拒绝 ChainSubmit 后建群返回 `SIGNATURE_REJECTED`；macOS 允许后以内置测试账号创建公开群，Linux 从原生社群页读到该群。独立本地 `ReviveApi.call` 在最终确认块 `21178` 查到 ID `0x4e76c495a0e4d3b5028eb28c762a8361b25f427604afe131af82254d5c939ed2` 和正确创建者，确认不存在 Linux 所提交的测试群名。未验收手机钱包签名。
- **Android（`F-02`）未接通：** build 69 实机对本地签名栈链接仍返回 `No activities found`。上游 `trinity-user-agents@b9960fa` 以 JDK 21 运行 `:app:assembleVanillaDebug`，Gradle convention 已编译，应用配置阶段报 `Missing secret 'APPLICATION_ID'`；也没有匹配包名的测试 Firebase 配置及签名路径。需要可旁装、内置本地 PPN 栈并可登入测试账户的 Android APK，才能继续三端钱包批准／拒绝、建站与同步、BYOS/加密、PoP/P2P 和 Pocket。[复跑与证据](./THREE_PLATFORM_QA.md#2026-12-01双桌面原生-ppn-与-android-阻塞)。

## 30. 2026-12-01 Android 本地栈上游调研（F-02）

- Parity [#2254](https://github.com/paritytech/trinity-user-agents/issues/2254) 正在跟踪非发布版从 adb/测试工具读取本地签名栈；仍开放。已合入的 [#1968](https://github.com/paritytech/trinity-user-agents/pull/1968) 只支持打包时内置签名栈；应用网络/身份配置迁移 [#1904](https://github.com/paritytech/trinity-user-agents/issues/1904) 和运行时导入 [#1565](https://github.com/paritytech/trinity-user-agents/pull/1565) 尚未完成。未找到可直接接当前本地 PPN 的公开 APK。
- 接续建议：在独立 Android debug 副本按 #2254 适配本地配置，使用现有生成的 PPN 签名栈同时配置钱包、聊天、TrUAPI、身份和分发端点。先验独立包名、自有测试签名、USB 回环与三链 genesis，再试本地测试身份、手机批准/拒绝、跨端回读。官方 `ci:android-device` 依赖维护者分支权限及 CI 配置；[PCF 自构建指南](https://github.com/Polkadot-Community-Foundation/polkadot-android-community/blob/main/docs/DEPLOYMENT.md#41-remote-config-keys) 允许用自有签名与测试 Firebase 项目，单换 Firebase 不足以替换 Parity Android 已内置的栈。方案和可并行的官方工具见 [三端测试记录](./THREE_PLATFORM_QA.md)。本轮为源码/Issue 核查，PPN 本地身份服务 `/readyz` 返回 `ready`；未构建、安装或验收新 APK。

## 31. 2026-12-02 中断恢复入口（F-02、F-03、F-19、F-23、F-24）

- 新增 [PPN QA 复跑手册](./PPN_QA_RUNBOOK.md)，并从 `AGENTS.md`、`FEATURE_TRACKER.md` 和 `THREE_PLATFORM_QA.md` 指向它。记录原状态保留启动、五链门禁、浏览器/原生调试端口、三端自动化命令、本地已发布包和合约、隔离源码改动及 Android 续作顺序。
- 只读复核：五链最终高度增长 5/5，DUB `/readyz` 为 `ready`，本地双域回读同 v2.1.9 QA CID，应用版本 `[2,1,9]`。三个浏览器留存报告各 12/12、两个原生巡检报告均 `passed: true`。Mac 原生与 Android 浏览器的转发需要重接。Android 仍从独立 debug 包开始，不重做上游 Issue 调研或浏览器夹具来替代该步骤。

## 32. 2026-12-02 Android 原生 PPN 调试构建（F-02）

- Android QA 补丁落盘到 `scratch/android-ppn/b9960fa.patch`，针对 Parity `trinity-user-agents@b9960fa`。开启 `dotversePpnAssets` 时只构建 `arm64-v8a` 的 `vanillaDebug`，使用 Android 独立 QA 包 `dev.dotverse.ppn.debug`、开发签名、已签名本地栈和回环 RPC/身份/IPFS 配置，不依赖 Firebase Remote Config 或生产钱包。仍使用原生 TrUAPI 权限和签名路径。
- 新增 `scripts/qa-ppn-android-assets.mjs`、`scripts/qa-ppn-android-build.sh`、`scripts/qa-ppn-android-install.sh`。已在现有 PPN 逐条实测五链 genesis、一致的签名 descriptor，DUB 已就绪；已验证补丁与上游副本一致。JDK 21 下独立构建通过 Gradle 配置和资源阶段，联网重试补齐 Google Maven 等依赖并进入 TrUAPI Rust 生成阶段。当前后台 `dotverse-android-build`，日志 `/tmp/opencode/dotverse-native-config/android-online.log`。
- 在构建日志出现 `BUILD SUCCESSFUL` 且 APK 验签后，再执行安装/启动；Android 真机加载本地包、测试身份恢复和钱包批准/拒绝仍待验收。[复跑命令](./PPN_QA_RUNBOOK.md#7-android-调试包构建与安装)。

### 09:39 内存压力中断与恢复

- 本机同时运行本地五链、桌面测试宿主与 Android 构建。内核在 08:42、09:21 记录 OOM 杀进程；09:39:54 `systemd-oomd` 确认因持续内存压力终止 GNOME Terminal 进程组。其中的 `tmux`、PPN 与构建退出，`android-online.log` 无 `BUILD SUCCESSFUL` 或 `BUILD FAILED`。补丁、签名配置、Gradle/Rust 中间产物和本地链数据目录仍在。
- 已将续编启动在独立用户服务 `dotverse-android-resume.service`，软限 5 GiB、硬限 7 GiB、swap 限 512 MiB、CPU 配额为三个逻辑核的等效量。构建脚本降低为单 Gradle worker、默认单 Cargo job，后续运行使用 `--no-daemon`，避免复用服务外的进程。续编期间保持 PPN 停机，APK 完成后再保留原状态恢复 PPN 和设备转发。新日志 `/tmp/opencode/dotverse-native-config/android-resume.log`。

### 傍晚续编：宿主动态库通过

- `generateCoreDispatcher` 完成后，`buildHostCdylib` 在 5 GiB 软限下长期进行内存回收，cgroup 的 `memory.events` 已计约 2500 万次 `high`，没有 OOM kill。确认主机可用内存约 13 GiB 且 PPN 停机后，将现有用户服务的运行时软／硬限调整到 9／11 GiB；未重启构建。日志随后确认 `codegen` 配置的宿主动态库编译完成，已进入 `generateUniffiKotlin`。APK 和真机验收尚未完成。

### 晚间续编：应用编译完成，调整 DEX 堆限制

- Kotlin 绑定、应用 Kotlin/Java 编译和资源合并均已通过。原 Gradle 进程卡在 `mergeExtDexVanillaDebug`：`jstat` 连续采样 JVM 老年代均为 99.98%，Full GC 在 4.5 秒内增加 5 次，没有新的编译任务日志。停止该构建服务，保留 Gradle/Rust 中间产物。
- `scripts/qa-ppn-android-build.sh` 将构建 JVM 堆设为默认 5 GiB（可用 `DOTVERSE_ANDROID_GRADLE_HEAP` 调整），保持单 worker、单 Cargo job 和独立服务 9／11 GiB 限额。已启动增量续编，日志 `/tmp/opencode/dotverse-native-config/android-resume-heap5g.log`；还没有 APK，也未进行手机验收。

### 21:10 独立 APK 构建通过，真机安装待授权

- 5 GiB JVM 堆解决 DEX 合并。ARM64 TrUAPI 编译期间检测到 cgroup 内存压力，确认主机余量后将运行中服务软／硬限调至 11／13 GiB；未重启任务，随后完成 ARM64 链接、APK 打包及签名。`android-resume-heap5g.log` 显示 `BUILD SUCCESSFUL in 28m 34s`。产物 `/tmp/opencode/dotverse-trinity-upstream/hosts/android/app/build/outputs/apk/vanilla/debug/app-vanilla-debug.apk`（188 MiB，SHA-256 `89bf679dd10e9bbc71deeff8d8c9848ef735e676e961589de652b3acfd8eda1e`）。已验证 APK v2 签名、独立包名 `dev.dotverse.ppn.debug`、`arm64-v8a`，并对照三个嵌入的 PPN 文件逐字节一致。
- Redmi K30 USB 在线。首次 `adb install -r` 返回 `INSTALL_FAILED_USER_RESTRICTED: Install canceled by user`，包未安装；待手机端允许本次 USB 安装后重试 `qa-ppn-android-install.sh`。原生 PPN 链连接、钱包账户恢复与手机签名尚未开始。已从原链数据启动 `dotverse-ppn-resume.service` 恢复 PPN，见 `/tmp/opencode/dotverse-native-config/ppn-resume.log`，使用健康门禁确认出块后再开始钱包流程。

### 21:16 真机旁装成功，排查首次启动

- 第二次标准 ADB 安装返回 `Success`，已确认 Redmi K30 安装 `dev.dotverse.ppn.debug`。八个 USB 回环转发已恢复；PPN 五条链均前进，DUB `ready`，15180 继续提供原签名描述符。
- 第一次启动时，`PasskeysBackupEncryptionKeyStore` 在依赖注入时提前初始化 Firestore，导致无 Firebase 的 QA 包退出。已在隔离源码与 `scratch/android-ppn/b9960fa.patch` 中改为延后初始化，并仅对本地 QA 的云备份调用返回明确不支持；本地账户和链配置路径不变。修复包正通过 `dotverse-android-startup-fix.service` 复用缓存增量构建，日志 `/tmp/opencode/dotverse-native-config/android-startup-fix-offline.log`。修复后重装并验证 Activity 持续运行，再进入本地账户及钱包验收。

## 33. 2026-12-03 Android 原生本地账户与钱包签名（F-02、F-03、F-19、F-23）

- **真机启动：** 依次解决 Firestore 提前初始化、上游硬编码 People 资产和缺 XCM 配置引起的首启退出。`b9960fa.patch` 仅让本地 QA 使用原生 PAS 作为钱包默认显示资产；`qa-ppn-android-assets.mjs` 由已核验 PPN 栈生成 coinage 实例、XCM para ID 和空跨链转账路线。增量构建日志 `android-config-fix.log` 显示 `BUILD SUCCESSFUL in 2m 13s`，APK SHA-256 `60ba493dc8ccd22d690ba21b1d1bd7415af2cca84d964827342a517a93ca97fb`。已重装并持续运行于 Redmi K30。当前 Android 的签名描述符在 `/tmp/opencode/dotverse-native-config/android-stack-current`，通过 15180 提供；桌面旧包的公钥与之不同。
- **恢复本地链并接入原生钱包：** 夜间 `systemd-oomd` 终止旧 PPN 服务。保留原链数据重启后，五链最终高度 **5/5**，DUB `ready`，本地 IPFS 仍提供 `index-DoDl8w5N.js`。手机原生注册界面向本地 DUB 请求测试用户名并获得 `202 Accepted`（`dotverseqa.01`）；在 `https://app.dotversehub30.testnet/` 原生 WebView 加载该 JS，`adapterMode=host`，连接测试钱包。DUB 用户名搜索当时还没有该记录，不计姓名索引/PoP 验收。
- **真实手机签名批准和拒绝：** 两次都出现原生 `Revive.call` 签名确认（`dotversehub30.testnet #0`）。拒绝一笔返回 `SIGNATURE_REJECTED`（`signed=false`），批准另一笔后建群成功。独立 PPN Asset Hub `ReviveApi.call` 在最终确认块 `32539`（`0x0ed959e845bdd1e6a3cc5b214569d3e29b2e4d6ebc949db564a63fb72d883948`）验证 `QA Android Approved` 的创建者等于手机产品账户 H160，社群 ID `0xda0c9c605dd1f900b91cbf27e6190d38ec612bccc442609c35b22420f6e25352`；`QA Android Rejected` 不存在。
- **巡检：** Android 原生 CDP `19424`。签名后的巡检交互 5/5、零网络错误，但记录了一条 `[tx] Transaction subscription error Object`；重载 WebView 后巡检 5/5 且 0 异常／控制台错误／网络错误。报告 `reports/desktop-qa-patrol-1796268803438.json`、`reports/desktop-qa-patrol-1796268917591.json`。接续桌面回读 Android 创建的社群、跨设备配对与签名、社群聊天和创作/存储等全量场景。
- **三端社群回读：** 恢复 Mac SSH 反向转发，将隔离桌面宿主改用当前已签名栈，并在 QA profile 中选用本地 RPC（PPN 重启改变 Relay 轻链规范摘要，旧 Smoldot 配置无法启动）。Linux `19422` 和 macOS `19423` 均以 `index-DoDl8w5N.js`、`adapterMode=host` 打开本地应用，实际点击社群页，看到 `QA Android Approved`，没有 `QA Android Rejected`。同一闭环覆盖 Android 原生签名及两台桌面的原生回读。

### 安卓到桌面 Statement Store 与本地身份恢复（F-07、F-20）

- 三端打开同一个已确认的公开社群，Android 发临时测试消息，两台桌面均未收件。手机本地回显不是 P2P 证据；Host 日志为 `createProofAuthorized failed: UnableToSign`，资源申请明确报告 `signing account is not a personhood ring member; cannot grant statement-store allowance`。
- 定位 202 请求未入链的原因：PPN 的系统 `dot` 实际是 Graphviz，启动时官方配置子任务未生效。DUB writer 对本地 `dotverseqa.01` 连续失败并终止（`PeopleLite::NoAttestationAllowance`）。先核对回环 RPC 的 genesis，再用临时 `polkadot-cli@1.25.0` 与 `@parity/ppn@0.19.1` 运行官方 `ppn service increase-people-lite-attestation-allowance`、`increase-dotns-attestation-allowance` 和 `set-dispatcher-address`。首项最终确认的存储值为 1000，后两项分别最终确认于本地 Asset Hub 块 `33117`、`33165`。只将本地 QA 数据库中这条因缺配额进入终止状态的预约重新入队，没有清手机数据。People 已 `ASSIGNED`、DotNS 已 `RESERVED`；People 最终确认块 `33212` 独立确认该测试身份的 `PeopleLite.LitePeople` 和 `Resources.Consumers` 均存在。
- Android 冷启动保留测试身份。最后一次跨端重试在 Linux 未能定位同一社群时停下，未发送新消息；既有 P2P 失败还不能改为通过。下一步让三端重新选中 `QA Android Approved`，核对手机实际签名 key 是否已进入 People/LitePeople 的可用 ring，申请 Statement Store 配额并以对端收件为验收；随后测试桌面配对的远程签名以及创作/存储。若 PPN 重启导致子任务缺失，先检查 PATH 下的 `dot --version`。

## 34. 2026-12-04 Android 建站与创作闭环、PPN ring 复测

- **本地 PPN 已恢复：** 从既有数据启动 `dotverse-ppn-resume.service`，本次把正确的 `polkadot-cli@1.25.0` 和 `@parity/ppn@0.19.1` 一起放入 npm 执行环境。`node scripts/qa-ppn-health.mjs` 五链最终高度前进，DUB 返回 `ready`。重接 Android USB（19424）与 macOS SSH（19423），Android 继续使用已装的独立 QA 包和 `dotverseqa.01`。
- **F-07/F-20 阻塞缩小到 ring root：** People 最终确认块 `34406` 中，测试账号的 LitePeople ring 位置是 `Onboarding`，本地 cohort 阈值为 3。只在核对 genesis 的隔离 PPN 将阈值暂降至 1；最终确认块 `34522` 已出现 `Included(ring_index=0)`。但 `Members.RingKeysStatus` 仍为 `{ total: 1, included: 0 }`，`Root` 缺失、`StaleRings` 原始存储为 `0x`。手机原生批准配额仍报非环成员；授权 ring build 的外部提交被 runtime 拒绝。两次诊断均把阈值恢复为 3，最后恢复交易在 People 最终确认块 `34750`。跨端收件和依赖 Statement Store 的远程配对签名仍待验证。
- **F-04/F-09/F-13/F-15：** Android 从「我的空间」激活 `androidqa`。`SpaceRegistry` 记录和所有者在 Asset Hub 最终确认块 `34786` 可读，应用内显示 `androidqa.dotversehub30.dot`。本地 QA 合约的目录记录是 `androidqa`；用本地 DotNS CLI 独立查询 `androidqa.dotversehub30.testnet` 返回 `exists:false`，本轮不能把目录激活计作实际子域注册。长文 `QA Android local-first essay` 自动保存草稿、保存文章不弹签名，并显示一项待同步；一键同步只出现一次手机原生 `Utility.batch_all` 签名。独立 `ReviveApi.call` 在最终确认块 `34825` 读回新 manifest 指针，从体验文本镜像读出索引和完整 Markdown 正文。Android 导出的 JSON 备份预览包含标题和正文；将同一 JSON 经 WebView 文件输入重新导入，界面报告当前账户恢复 1 篇文章，列表可读。未清空本机数据，尚未验空设备恢复。
- **F-25：** Android 点生成知识名片后，DotVerse 显示卡面预览与 `androidLimits` 零错误。当前 `syncPocketKnowledgeCard` 只构建卡面并取得 `PocketManager`，没有执行向原生 Pocket 添加/移除，因此本轮只计卡面校验；真卡片需按当前 SDK 的 worker manifest/渲染注册实现后再测。真实 BYOS、跨设备编辑/恢复、桌面远程签名、实时聊天与完整 Pocket 仍待收尾。
- **桌面→手机配对实测（F-02）：** macOS 隔离客户端生成本地配对 QR；归一化透明 QR 图后在内存解码，不落盘、不输出配对链接。将该 Intent 交给 Android QA 包，手机出现 `Link a new device?` 并识别 macOS。点击 `Link` 后 Mac 停在 `Completing pairing…`，手机仍停在配对页，未进入登录态或发起远程交易确认；尚不能将其归因于单一模块，接续与 ring root、Statement Store 配额一起查。Mac 原生发现页此次未出现安卓文章，不能用独立链上回读代替桌面 UI 验收。

## 35. 2026-12-04 原生只读空间、发现与 Agent 导出（F-18、F-21、F-22）

- Linux 和 Android 从原生产品包用 `?space=androidqa.dotversehub30.dot` 打开 Android 发布的只读空间。两端均显示清单验签通过，实际点击「阅读全文」后，以 Markdown 标题 `PPN note` 和完整正文确认加载。新增 `scratch/host-e2e/ppn-native-reader.mjs`，先核对本地 Asset Hub genesis，再驱动隔离 CDP、检查构建、签名徽章和实际正文；Linux `19422`、Android `19424` 复跑通过。macOS 的 SSH 后来返回 `No route to host`，本轮三端脚本的 macOS 项超时，不能记为通过。
- Linux 发现页默认仅显示 PoP，关闭该筛选后真实读出了 `Android PPN QA` 和测试长文。点击 Agent 导出，解析 JSON 回读 `schemaVersion=1`、该空间 `itemCount=1`、`manifestSignatureValid=true`、`popVerified=false`。这解释了默认发现列表不显示该样本；未因此把 Lite 测试账户计作 PoP 验证，也未计实际子域注册通过。
- **F-07/F-20 独立排查：** 对照 PPN 本机 runtime 的固定版本 `individuality-community v0.3.6`，`build_ring_authorized` 只允许 `Local` 或 `InBlock` 事务来源；这与 API 外部提交被拒吻合。诊断日志重启后五链再次最终出块，People `offchain-on-block` 指标递增，LitePeople `total=1/included=0`，最终确认块 `37051` 仍无 `Root`。暂未定位本地 OCW 生成或未纳入 build 事务的原因。接续在 People collator 的节点 `-l` 参数显式启用 `runtime::indiv-pallet-members=debug`（本次仅用进程环境 `RUST_LOG` 未得到提交日志），确认交易生成与进入池的阶段后复测。macOS 配对随后明确报 `pairing did not complete within 300s; the peer may be answering on a different SSO envelope`；桌面远程签名仍未到交易确认。

### macOS 恢复后，三端只读复测通过（F-22）

- Mac 的旧局域网地址不可达；`jons-mac-mini.local` 已解析到新地址。通过原有 SSH 主机密钥核实身份，移除失效的 QA 转发并重接 `19423` 和本地链反向转发。Mac 成功访问本地 PPN 描述符和含 `index-DoDl8w5N.js` 的 IPFS 包。
- 先独立执行 `node scratch/host-e2e/ppn-native-reader.mjs 19423`，再执行 `node scratch/host-e2e/ppn-native-reader.mjs`。Linux、macOS、Android 三端均通过：原生包通过只读链接打开 Android 发布的文章，显示清单签名已验证，并展开 Markdown 标题和正文。macOS 本轮只读不再阻塞；远程签名及本地 PPN 群聊待补。

## 36. 2026-12-05 Android 跨端收件与 macOS 远程钱包（F-02、F-07、F-20）

- **本地 People 环根与 Android 扩展版本已修复。** People collator 的定向日志显示 OCW 正常提交 `Build stale rings`，但缺 `ChunksManager.Chunks` 三页 `R2e9` 参数。用 `scripts/qa-ppn-ring-chunks.mjs` 对照 `individuality-community v0.3.6` 官方参数补齐，People 最终确认块 `37642` 读回 ring 0 `{total:1,included:1}` 和 `Root`；重启后块 `39681` 仍存在。`qa-ppn-android-assets.mjs` 按本地 V16 元数据生成 `preview-people` / `preview-ah` 的 pipeline 1（分别为 `AsResources` / `AsPgas`），保持原签名栈。独立 APK `a1b82efecfcd6d3e060a7351f2afe0bfb0d6db5da75885a7c994d2056f4c74a4` 以 `adb install -r` 更新，原测试身份保留。
- **原生 Android → 双桌面通过。** 三端从本地 `index-DoDl8w5N.js` 选择 `QA Android Approved`。Android 唯一聊天标识 `PPN chat 6e95257b-bf3`，独立 People RPC 订阅约 `67ms` 收到，Linux / macOS UI 在 `913ms` / `973ms` 检测到。同轮在读状态 `PPN presence 96efb795-15b`，独立订阅约 `60ms` 收到，两桌面在 `1078ms` / `1161ms` 检测到。两个尚未配对的桌面反向发包均失败：只本端回显，独立订阅和两对端均无消息，产品告警 `createProofAuthorized failed: UnableToSign`。复跑脚本 `scratch/host-e2e/ppn-native-statement.mjs` 核对本地 People genesis、三端 bundle 和独立 Store 订阅，不把本地回显计为通过。断线重订和精确 512B 边界仍需本地真链专测。
- **macOS ↔ Android 原生配对成功，批准路径仍有独立阻塞。** QA 手机上的 `Link` 被明确确认；手机日志显示 LitePeople `period=20792, seq=1` 配额交易已执行并建立 SSO，Mac 从未登录切为已登录并自动恢复同一 `androidqa` 空间。Mac 创建 `QA Mac Remote Approved 1205`，本地桌面 `Asset Hub Local / Revive Call` 提示点 `Continue` 后，手机出现同一产品账户的原生签名请求。批准进入 Android 的 `SponsorReviveCallsWithPgas`，报 `Cannot find PGAS asset in Asset Hub Local with id: 4`；未返回有效签名。随后手机拒绝这笔仍待签的请求，Mac 得到 `SIGNATURE_REJECTED`（`mode=v2,signed=false`）。Asset Hub 最终确认块 `40059` 的独立 `listCircles` 当时无该社群；验收批准仍需排除 PGAS 配置/链状态后重跑并回读最终块。
- **重启后双向群聊通过，首次配额弹窗有并发缺陷。** PPN 达到 90 分钟运行上限后从原数据目录恢复，五链最终高度前进，DUB `ready`。Linux 隔离宿主重载后生成 QR，手机批准，原生 Linux 登录成功，日志显示 LitePeople `seq=2` 配额成功。两个桌面在未完成产品配额批准时只本端回显；Android 在处理两个相邻分配请求时出现 `ResourceAllocationRequestContext is not set` 崩溃。保留手机数据重开 QA 包后，逐台确认配额再重发：Mac `PPN chat 6d1337ae-630`（独立 RPC `24ms`，Linux / Android `536ms` / `543ms`），Linux `PPN chat 2432d3a2-2d5`（RPC `23ms`，Mac / Android `571ms` / `533ms`）均入 Store 且两端收件。Android 的普通聊天、在读状态也在重启后再次通过。`--send-local chat-limit 19424` 验证 UI 对 UTF-8 `513B` 禁发、`512B` 可发送，独立 RPC 收到且双桌面显示（`PPN chat-limit 26239dfc-c92`，约 `1.08s`）。这里的 512B 是产品 UI 预算；未把它当作链上编码实际字节数。未修复宿主并发弹窗，未验在线断线自动重订。
- **本地 PGAS 初始化。** Asset Hub runtime 的 `Pgas.PgasAssetId` 是 `2000000000`，Android 所需的 `4` 是宿主资产目录索引。链在最终块 `41713` 尚无该资产；本地 `Pgas.create_pgas_asset` 入块 `41862`，最终确认块 `41866` 独立读到 `Assets.Asset(2000000000)`。`scripts/qa-ppn-android-assets.mjs` 现从最终状态生成 catalog 映射；新 APK `1918ccf5ce55e612fa4f63494b1b3eefa060b46a4720fa32479dc3f5b87cec57` 构建 `1m 40s`、验签并旁装成功。
- **PGAS claim 与交易版本修复。** 起初 Asset Hub `MembersSubscriber.Subscription=Inactive`，`RingRoots` 为空。确认本地 People 已白名单允许 AH para `1500`（两种 personhood、`R2e9`、目标 pallet `97`），用 `MembersNotifier.subscribe_whitelisted` 注册于 People 最终块 `42069`；随后 Asset Hub 最终块 `42025` 独立确认 `Active` 与 LitePeople ring 0 根。再次在手机批准 Mac 的 `Revive.call` 与 Smart contract allowance，钱包成功执行 `claim_pgas slotIndex=0`，资产 `50000000000` 基础单位在最终块 `42082` 回读。Mac 已收到签名，链上预验证拒绝 `Invalid.UnknownOrigin`（`mode=v2,signed=true`）。Android 的 `RealTxPayloadExtensionsResolver` 在请求 pipeline 0 时复用配置的 V5 决策，但本地 Asset Hub 只有 pipeline 1 含 `VerifyMultiSignature`。隔离补丁 `scratch/android-ppn/b9960fa.patch` 为签名请求在 pipeline 0 无该扩展时选择 V4。增量构建 `2m 33s`，APK `9ee58d5ab716106eb375b6d2eb869735cab40ee712f057e4f5eade2197dc9c5f` 验签并保留数据旁装成功。
- **两台桌面的手机批准、拒绝均通过。** 新 APK 上 Mac 发起、手机批准 `QA Mac V4 Approved 1205`，Mac 显示创建成功；独立 RPC 在 Asset Hub 最终块 `42244` 回读社群 `0x4b535365d8c46a8303fd315c727c55f883afafb24204cf371d58976c19c19033`。Linux 最初被先前保留的 `Chain Submit: Denied` 拦截；通过隔离宿主设置恢复 `Ask (Default)` 后用 `Allow Once`。`QA Linux V4 Phone Rejected 1205` 在手机拒签后收到明确 `SIGNATURE_REJECTED`、`signed=false`。首次 Linux 批准时 WebView 进入后台，桌面 `120000ms` 超时、未落链（未单独确认后台是根因）。重载隔离宿主，前台等待 `androidqa.dotversehub30.dot` 账户恢复，再发 `QA Linux Foreground Approved 1205`，手机批准、Linux 显示创建成功。最终块 `42460` 独立回读 Linux 社群 `0xd5449842363ca53ceb46dd6ba4ba3831ba5a709414da06f54e8e1def8d732a76` 和 Mac 成功记录；两笔已拒绝的社群、第一次 Linux 后台超时尝试均不存在。下一项优先补真实子域（F-04），随后补真 BYOS、空设备恢复、Pocket 及故障场景。
- **回归：** Monorepo 构建、严格类型检查及 `npm run test` 100/100 均通过。DotNS 子域、真实 BYOS/密文、空设备恢复与 Pocket 添加/移除仍待验。
- **F-04 子域缺口已定位。** 隔离 `SpaceRegistry` 的链上 `dotnsRegistry()` 为零地址、`defaultParentLabel()` 为空，`registerSubname` 因此只写空间目录。独立本地 DotNS `owner(namehash(...))` 验到 `dotversehub30.testnet` 已有所有者，`androidqa.dotversehub30.testnet` 为零地址。隔离产品也仍默认生成 `.dot`。下一步先核对当前 DotNS 合约的授权/注册接口，再修正隔离构建的域后缀与本地合约配置；验收必须读回实际子域所有者和 resolver。

## 37. 2026-12-06 本地真实子域注册与剩余原生用例（F-04、F-20、F-25）

- **F-04 Android 原生注册通过。** 保留旧 `SpaceRegistry` 与原链状态，部署仅限本地父域的 `LocalSubnameRegistrar` 到 `0x610178da211fef7d417bc0e6fed39f05609ad788`，由本地父域持有人给单个名称委派。隔离应用 `/tmp/opencode/dotverse-native-product` 改为 `.testnet` namehash 和注册路径，真实 DotNS claim 与 `updateSpaceWithName` 同一批交易，第二次手机签名写内容哈希。Android 在批准前先同步原有待保存内容。新页面显示 `androidqa.dotversehub30.testnet` 已激活；`node scripts/qa-ppn-subnames.mjs --read-local androidqa` 在 Asset Hub 最终块 `43956` 回读手机账户的 H160 `0x99Efa16eE515972557B07052CB1aC272606112e5`、resolver `0x7F74D7CD50f5a834270E2ad395a01b01891AB37d`、空间目录和内容哈希；锁定版 `dotns content view` 独立解出相同 CID `bafybeidsor77bt4vaj5sz4cj2aoalctncuwrga4k6uatsf6pt3p7cen6oi`。QA `appVersion=[2,1,10]`、`index-B1VKqXKf.js` 仅发布到本地测试域，公网不变。
- **F-20 并发宿主补丁已旁装。** `scratch/android-ppn/allocation-single-prompt.patch` 防止第二个资源请求覆盖活动弹窗的 context，只允许所属弹窗清理；忙时返回 `NotAvailable`。增量构建 `5m 2s`，APK SHA-256 `f86434a6268fe5f50434b75cab30f7976b6c41e5a6d5df6de5336261ccb87c4b`，成功保留数据旁装。此次 Android 消息独立 RPC 与 Mac 收到；Linux 在后台未收件，不能算自动重订或并发回归通过。
- **F-20 macOS 活跃连接断线重订通过。** 先以 `PPN chat ce83ea19-138` 验收三端在线收件，再断开专用 macOS QA SSH 转发 9 秒并重建，保留 Mac 原产品 WebView 和选中的社群。Android 发 `PPN chat b2c39b73-b96` 后独立 People RPC `43ms`、Linux `538ms`、macOS `6854ms` 收到；核对 Mac CDP target ID 与 `performance.timeOrigin` 前后完全一致，无重载。Android/Linux 各自的断线与配额并发故障仍单独验收。
- **F-25 原生 Pocket 测试卡添加、渲染和移除均通过。** `node scripts/qa-ppn-pocket-build.mjs` 生成通过 `androidLimits` 的预览与 worker，`worker.dotversehub30.testnet` 指向 `bafybeiaiexbf7iy54f53okwf3kdcuz4dys7ifgvl3h5q5ifeygbmlghnmy`、声明 `dotverse-space-card`。Android 的文本查询只使用链上指定的 resolver，前三个名称原来指向反向解析器，虽可由 CLI 读取内容解析器中的文本，手机仍报 `This product has no Pocket cards.`。`node scripts/qa-ppn-subnames.mjs --wire-pocket-local` 在 Asset Hub 块 `44375` 把根、`app.`、`worker.` 指向内容解析器，冷启动消除旧缓存。原生 add 深链出现确认和预览，批准后 Pocket 渲染了预览中没有的 `Live DotVerse Pocket worker`；长按卡片、确认 `Remove` 后卡片和实时文案均消失。此项验证 QA worker 生命周期，产品个人资料与 Pocket 卡面联动仍待补。
- **F-13/F-14 空白原生配置的链上恢复通过。** 独立 Linux Electron 新 profile `/tmp/opencode/dotverse-fresh-restore-dec06`（CDP `19425`），首次连接前本机显示 `0 articles · 0 notes`。经手机配对、允许 `app.` 访问本地根产品账户后，DotVerse 报 `Automatically restored your space from chain: androidqa.dotversehub30.testnet`，出现文章列表。复开原隔离 profile、点 View，确认清单签名徽章与 Markdown 标题 `PPN note`、全文 `Native Android draft and sync check.`。此证据覆盖链上体验镜像恢复；外部存储凭据和导入全量离线备份另计。
- **F-25 个性化接线。** `host-pocket-card.ts` 仅在用户点击「添加到 Pocket」时写经验证的本机卡面并调用原生深链；只计算公开条目数。`pocket-worker.ts` 读取并验证卡面，缺失则使用默认卡面。`npm run build:pocket` 与 `npm run verify:local`（100/100）均通过，新增 `e2e/pocket-card-host.spec.mjs` 在 WASM Host 点击预览/添加，断言预览阶段无导航、添加时跳转正确。隔离 app bundle `index-CDKJjxnK.js` 与 `/tmp/opencode/dotverse-pocket-integrated` 已构建待本地发布。
- **回归阻塞记录。** 默认 WASM Host 11 通过、1 项 PPN 门禁跳过。带 PPN 的复跑 11/12，只有签名建群等待最终确认 45 秒超时；随后五链健康探针证实所有最终高度静止（Relay `19454`、Asset Hub `45762`、People `45844`、Bulletin `15325`、W3S `15264`），新 Pocket worker 上传也出现 heartbeat timeout。保留原数据重启后仍卡同一 Relay 高度；8 个验证人均有连接，GRANDPA 样本为 `8` prevotes / `0` precommits，Relay 日志有候选区块 `Data is unavailable`。下一步先恢复最终确认，再上传候选 App/worker，并补并发配额实测。真实 BYOS 迁移/加密需要一组专用源/目标测试配置，目前没有可用测试桶或经授权的 HTTPS `ps-node`。

## 38. 2026-12-07 `v2.1.11` Devnet 发布预检

- DotNS 独立读回主域与 `app.dotversehub30.dot` 同指向 `bafybeib5m3vfjmukzgslot47wc75bgcrja44mrqqdr32h6tcl5yka4dpui`，应用 `appVersion=[2,1,8]`，`worker.` 尚未注册。旧 `v2.1.7` 记录为历史验收基线。
- 当前工作区候选版本 `[2,1,11]`；`npm run verify:local` 构建、类型检查和 100/100 测试通过，`npm run build:pocket` 生成 worker，默认 WASM Host 11 通过/1 跳过。`node scripts/deploy-devnet.mjs` 扩展为同时验证 App 与 Pocket worker 两个产物。入口 `assets/index-CBgLxHls.js`；本地 CAR 根 CID 分别为 App `bafybeibb4r5qglxxhkryb6apwusfb3c36fywnu5mdrm6ospuf7pe44ovfu`、worker `bafybeid72amzvdp64e2qev4nw73rdnmf3zcujrz23s5dd4pnn3ww2rajqi`。
- 发布阻塞：PAD 会话 H160 `0x58AC3103Dcc9fA426fe4B04B06980C9038Ec67cf` 是根域持有人，`app.` 持有人为 `0x35Cdb23fF7fc86E8DCcd577CA309bFEA9c978D20`。在 Asset Hub 最终块 `16699577`，`isAuthorised` 和内容解析器 `isApprovedForAll` 对本会话均为 `false`。必须先确认如何取得应用子域签名权限；避免先改主域造成半发布，也不要自行重分配已存在的子域。本轮没有 Devnet 链写入。

## 39. 2026-12-07 `v2.1.11` 切换规范单域名 `dotverse01.dot` 并完成全量 Devnet 发布

- **域名切换与新部署账号：** 原 `dotversehub30.dot` 持有人（`0x58ac3103...`）原手机 App 旧 Firebase Remote Config 返回 `400 Bad Request` 触发 `RealRemoteConfigService.isSynced.awaitTrue()` 永久挂起，且新 estate App 触发设备 `key-attestation` 403；经用户确认后，按单域名原则整体切换至经 `PopRules` 实测可用（`Available to all`，`dotverse.dot` 因 8 位短域限制关闭不可注册）的唯一规范主域 **`dotverse01.dot`**。新建专用 Devnet 部署账号 `5E7M4vVooKq3UmUWtoZqZSM7a4UmLCH5DCqZdWXqxfSAmbtL`（`0x657d5dA951D954963684113C611d9c64782e213d`，助记词仅保存在本机仓库外 `~/.polkadot-apps/dotverse01-devnet-deployer.json`，权限 `0600`，已完成 Revive 映射并注资 `350 PAS`）。
- **代码同步与本地门禁：** 同步更新 `apps/social-hub/{polkadot-app-deploy.config.ts,product.manifest.json,src/components/CirclesPanel.tsx,src/i18n/locales/{zh-CN,en}/common.ts,src/services/multi-space-ops.ts}`、`packages/sdk-adapter/src/{dotns-utils.ts,host-pocket-card.ts}`、`scripts/{deploy-devnet.mjs,desktop-qa-patrol.mjs}` 及对应单测/Host E2E 用例。`npm run verify:local` 全 5 包构建、类型检查与 **100/100** 单测全绿；`npm run build:pocket` 与 `node scripts/deploy-devnet.mjs` 离线预检通过（App 入口 `/assets/index-bxN-Rl8e.js`）。
- **Devnet 全量发布回执（`polkadot-app-deploy v0.24.0`）：**
  - **App Bulletin Root CID：** `bafybeie4kc3cab5sdoexyg7doahxxsz6y322zwicyo2d2grj6gxwfq6vhm`（Bulletin 最终块 `1968506`，tx `0xf3c893db40abf637b0b0a43258b226c0c21a475ec50dc35240d6c395369ce847`）
  - **Icon CID：** `bafk2bzaceaocc46iy4i4xldossa4llzw64r2xofuw4xy5da7o5qxyij2bhc5e`
  - **Pocket Worker Bulletin Root CID：** `bafybeiaaht6lsh324yupihbb67pjgjiomkzxntdbo5euetwba5zpgmq6gi`（Bulletin 最终块 `1968536`，tx `0x835aa995ce8842da17cc3b899092e6608b4990fc45a9c429a596d3eacef3cecd`）
  - **主域与子域写入：** `dotverse01.dot` 解析器与根清单 tx `0x2ffeee1d832a078e21f53e668d1327ce357e24fbeac88305a412e223fcbfdac0`；`app.dotverse01.dot` 注册（Asset Hub 块 `16709023`，tx `0xdbe92fd5e63886090f23cb62920ee8774aabc6da45a51a6c99e0a7c2fd77f4b0`）与内容/可执行记录 tx `0xe37703c628431b232afd29465440cc771be5a1e2e70fc6788d3ac312146c7d22`；`worker.dotverse01.dot` 注册（Asset Hub 块 `16709054`，tx `0xbc13355a3d0888e1e09bf4d98e14e9073825f8ec9abf0dcd3bd5610c93b2aaf0`）与内容/Pocket Worker 记录 tx `0x1a93a6fc4e712950bdeae8cf500499112c286d411800371d1caa5a1b3e35d143`。
  - **三域归属统一转交至新专用账号 `0x657d5dA951D954963684113C611d9c64782e213d`：** `app.dotverse01.dot` tx `0x4313ce9ef9b4c16262b23d59ce130d51e52c77df0af25ced9050adbf2dd7e7cb`；`worker.dotverse01.dot` tx `0x461fffb2a78bc670b084386ae48bdfb9e2d3b283ccba65850fe7478613ecd8fc`；`dotverse01.dot` tx `0x87f22a9392a397241b9a6e6dd26cb08be38f9a433f33d4a3c4776c3312847eae`。
- **独立链上回读与网关验证：**
  - `dotverse01.dot`、`app.dotverse01.dot`、`worker.dotverse01.dot` 独立回读 `owner` 均为 `0x657d5dA951D954963684113C611d9c64782e213d`；
  - `dotverse01.dot` 与 `app.dotverse01.dot` `contenthash` 一致为 `0xe301017012209c50b62007b21b897c1be3700f7bcb3ec6f5acd902c3b43d1a29f1af62c3d53b`（`bafybeie4kc3cab5sdoexyg7doahxxsz6y322zwicyo2d2grj6gxwfq6vhm`），`app.dotverse01.dot` `text[executable]` 为 `{"$v":1,"kind":"app","appVersion":[2,1,11]}`；
  - `worker.dotverse01.dot` `contenthash` 为 `0xe30101701220003cfcb91f7ae628f41c21f7de93250e62b376cc617749424ec10772f3321e32`（`bafybeiaaht6lsh324yupihbb67pjgjiomkzxntdbo5euetwba5zpgmq6gi`），`text[executable]` 含 `appVersion:[0,1,0]`、`entrypoint:"worker.js"` 与 `dotverse-space-card`；
  - `https://dotverse01.dev-dot.li/` 返回 `HTTP/2 200`。
