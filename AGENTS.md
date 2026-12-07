# AGENTS.md — 项目总宪章、防漂移协议与第一性原理（Single Source of Truth）

> **致所有参与本项目的 AI Agent 与人类开发者：**
> 本文件是跨会话、跨模型、跨上下文压缩后的**最高优先级对齐宪章**。每次开启新会话后，在编写或修改任何代码之前，**必须**先完成文档对齐并严格校验本协议中的所有红线、产品禁令与当前里程碑目标。

---

## 1. 项目第一性原理与产品定位（First Principles & Product Positioning）

本项目（**DotVerse**）构建于 **Polkadot Products Devnet**（`@parity/product-sdk`、`DotNS`、`Asset Hub`、`People Chain`、`Statement Store`、`Bulletin Chain`），奉行 **"Come for the tool, stay for the network"** 理念，只守住两件本质之事：

1. **用户 100% 拥有并掌控个人数据（Data Sovereignty First）：**
   * 用户的长文、书单、读书笔记、图片、视频等全部内容资产，唯一权威归属在**用户本机（`acct:<ss58>:*` Local-First）+ 用户自己配置且随时可更换的外部存储（BYOS：Cloudflare R2 / Pinata IPFS / Arweave）**。
   * 用户必须在 UI 首屏一眼看清每份数据具体存在哪里（存储位置、网关前缀、每篇文章真实 `contentUri`），随时可**一键导出 `.json` 离线全量备份（或导入恢复）**，随时可**一键将全部内容无缝搬家到新存储商**（`migrateSpaceStorage`）。
   * **终极检验标准：** 哪怕 `dotverse01.dot` 平台明天关停，用户的 `.dot` 域名、R2/IPFS/Arweave 中的原文与媒体文件、本机离线备份依然 100% 完整归用户所有，永不被平台锁死。
2. **平台的克制边界（Creation Assistant + Lightweight Verified Index）：**
   * 唯一规范主域 **`dotverse01.dot`** **绝不做中心化内容托管商，绝不做链上大文件数据库，也绝不做算法喧嚣的公域流量广场**；平台仅提供两项轻服务：
     * **个人 `.dot` 独立书房建站与写作助手：** 帮用户零门槛绑定 `*.dotverse01.dot` 子域名或独立顶级 `.dot` 域名，在 Local-First 环境下无感写作并发布至自有存储。
     * **真人高信噪比聚合发现轻索引：** 依托 Asset Hub `SpaceRegistry`（`0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35`）上极轻量的 `<200B` 目录指针（`manifestUri` + `interestsBloom`）与 **People Chain 真人证明（Proof of Personhood）**，帮助用户过滤 AI 批量垃圾内容，按共同兴趣、阅读书单与真人圈层发现同频书友并连接私密共读社群。

* **技术栈：** Node / npm + `pnpm-workspace.yaml` Monorepo + TypeScript (Strict) + React + Vite + `@parity/product-sdk` + Solidity / PolkaVM (`pallet-revive` + `cdm.json`) + `vitest` + Playwright Rust-WASM Host E2E。

---

## 2. 强制必读顺序（Mandatory Reading Order）

每次开启新会话、切换 Agent 或发生上下文压缩（Compaction）后，**必须**按以下顺序读取文档，严禁凭记忆猜测架构或接口字段：

1. **[AGENTS.md](./AGENTS.md)**（本文件 — 第一性原理、现状快照、硬性红线与交接协议）
2. **[docs/FEATURE_TRACKER.md](./docs/FEATURE_TRACKER.md)**（全量 25 项功能实现/测试/验收追踪矩阵 — 单一进度真源）
3. **[docs/PROGRESS.md](./docs/PROGRESS.md)**（当前版本发布凭证、已决策 ADR 与下一步精确任务）
4. **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)**（单域名四层存储与状态架构、核心业务时序）
5. **[docs/DATA_SCHEMAS.md](./docs/DATA_SCHEMAS.md)**（锁定的数据结构、512B 守卫、8KB 体验上限、BYOS 配置与合约接口）
6. **[docs/CODING_STANDARDS.md](./docs/CODING_STANDARDS.md)**（Monorepo 目录结构、单向依赖边界、300 行上限与 `Result<T, E>` 规范）
7. **[docs/ROADMAP.md](./docs/ROADMAP.md)**（已完成基线与三阶段核心演进路线、验收门禁命令）
8. **[docs/v2-design/README.md](./docs/v2-design/README.md)**（**V2.0 渐进式主权演进设计包：** ADR-006~010、协议/验签、5×5 跨存储迁移矩阵、26 项故障评审、防碎片化边界、验证任务书与实测台账 — 任何 V2 开发前必读）

---

## 3. 五大硬性架构红线与三大产品禁令（Hard Invariants & Product Prohibitions）

任何代码或方案若违背以下任一条红线或禁令，均视为**架构/方向漂移（Drift）**，必须立即回退或修正：

### 🔴 红线 1：严禁链上存储大文件与 Bulletin Chain 边界（Invariant 1）
* **Bulletin Chain 边界：** 仅用于部署平台唯一单域名 **`dotverse01.dot`** 的静态前端应用包（含共享只读空间模式）；**绝对禁止**写入任何用户的文章、读书笔记、书单、图片或视频。
* **Asset Hub `SpaceRegistry` 轻索引边界：** 合约严格只做目录索引与指针登记（`<200B` 的 `manifestUri`、`interestsBloom` 与社群元数据）：
  * **图片、视频、PDF 等二进制媒体（`putBlob`）硬禁止写入区块链**，未配置 BYOS 时必须阻断并引导用户在「我的空间 → 存储主权」配置自己的 R2 / Pinata IPFS。
  * 未配置 BYOS 时的临时纯文本体验镜像（`putContentBlob`）硬封顶 **`ONCHAIN_TRIAL_BLOB_MAX_BYTES = 8192`（8 KB）**。
  * 一旦用户启用 BYOS（`mode: 'byos'`），**零链上内容 Blob 写入**，正文与媒体全部走用户自有外部存储，链上仅触发 1 笔更新 `manifestUri` 的轻指针交易。

### 🔴 红线 2：单域名唯一性红线（Invariant 2 — Single-Domain Consolidation）
* 全网**唯一**规范部署域名为 **`dotverse01.dot`**（由 `apps/social-hub` 单包构建，同时承载主应用、子域名只读空间 `?space=` / `#<name>.dot` 的 `StandaloneSpaceView` 模式，以及作为独立顶级 `.dot` 域名的共享 `contenthash` + `executable.appVersion` 源；原 `dotversehub30.dot` 已于 2026-12-07 按用户决定迁出并退役）。
* 废弃的 `apps/space-template` 与旧域名 `dotversespace30.dot` / `dotversehub30.dot` 已不再作为发布目标。**绝对禁止**重新拆回双应用，也**绝对禁止**再擅自新开编号域名；所有版本发布均须在 `dotverse01.dot` 原地升级并递增 `appVersion`。

### 🔴 红线 3：沙盒与网络白名单边界（Invariant 3 — Sandbox, 14-Pattern Static Fast-Lane & ADR-006 Dynamic Origin Guard）
* **绝对禁止**应用代码裸连未授权 WebSocket RPC 或绕过统一安全护栏向任意外部域名发起 `fetch()`。
* 所有 Polkadot 链、身份、本地 KV 与 Statement Store 交互必须统一通过 `packages/sdk-adapter`。
* 所有链外 BYOS 读写分为两层受控通道：
  * **14 条静态零弹窗快车道：** R2 / Pinata IPFS / Google Drive / Arweave 默认网关严格匹配 `packages/shared-types` 的 `ALLOWED_EXTERNAL_GATEWAY_PATTERNS` 与 `apps/social-hub/product.manifest.json` 静态声明的 **14 条 `ExternalRequest` 白名单**（0 弹窗直连）；
  * **ADR-006 动态外域授权通道：** 用户自定义 HTTPS 域名（如绑定自有域名的 R2 桶或 Phase 2D `ps-node` 节点）必须先通过 `validateDynamicExternalUrl()`（生产环境硬禁 `http://`、内网/回环/私网 IP SSRF、`.local`/`.internal`、非标准端口、含凭据 URL 及危险协议），并在访问前通过 `packages/sdk-adapter` 的 `ensureRemoteOriginPermission()` 经 Polkadot Host `requestPermission({ tag: 'Remote' })` 显式授权（发现广场批量加载严禁静默弹窗）。
  * 所有外部网关读取须携带 `AbortSignal.timeout`（默认 `4.5s`）防失效节点拖慢界面。

### 🔴 红线 4：Statement Store 负载上限（Invariant 4 — <= 512 Bytes）
* 所有经 Statement Store 发布的数据（`publish()` 与 `writeChannel()`），发送前**必须**通过 `packages/shared-types` 的 `assertStatementSize()` 守卫校验，确保 UTF-8 字节长度 **`<= 512`**。

### 🔴 红线 5：UI / SDK 强解耦与 Local-First 零打断创作流（Invariant 5）
* `apps/*` 中任何组件与前端服务**绝对禁止**直接导入 `@parity/product-sdk` 或 `@parity/product-sdk-*`，统一经由 `packages/sdk-adapter`（支持真实 `host` 与本地 `mock` 双模式）。
* 写作草稿撰写、自动保存、历史加载、本地备份导出、BYOS 凭据保存（按 `acct:<ss58>:byos-settings` 隔离且绝不上链）必须在本地毫秒级完成，**0 钱包签名弹窗**；仅在用户主动「绑定域名 / 发布或删除并同步目录指针 / 一键搬家更新轻指针 / 创建或加入社群」时才发起精简签名。

### ⛔ 三大产品禁令（Anti-Drift Product Rules）
1. **绝不做公域热点信息流/推特替代品：** 发现广场核心是「真人 + 兴趣标签/书单语义匹配」，不引入制造焦虑的热搜、机器刷量或伪造活跃度。
2. **绝不用高频上链弹窗打断写作者：** 坚持 Local-First 创作体验，把重资产留在本地与用户自有桶。
3. **绝不为了炫技堆砌协议：** 凡增加用户理解成本、或削弱「数据归用户且随时可搬家」原则的设计，一律否决。

---

## 4. 当前项目基线快照与三阶段目标路线（Current Status & Milestone Goals）

* **当前已验证基线版本：`v2.1.11`（已全量发布至唯一规范主域 `dotverse01.dot`，含主应用 + Pocket Worker，三域独立链上回读与网关 HTTP/2 200 全绿）**（涵盖 V2 Phase 2A–2D、`v2.1.0`~`v2.1.7` 历史三端实机 11/11 全功能联调基线、`v2.1.8`~`v2.1.10` 多空间待同步保护/草稿恢复/社群目录重试/冲突合并弹窗，以及 `v2.1.11` 完整集成 Pocket Knowledge Card Worker `dotverse-space-card`；详见 `docs/v2-design/IMPLEMENTATION_LOG.md` 与 `docs/PROGRESS.md`）。
  * **线上唯一部署：** `dotverse01.dot` — App Root CID `bafybeie4kc3cab5sdoexyg7doahxxsz6y322zwicyo2d2grj6gxwfq6vhm`（Bulletin `1968506`，入口 `/assets/index-bxN-Rl8e.js`，`app.dotverse01.dot` `appVersion: [2,1,11]`），Pocket Worker CID `bafybeiaaht6lsh324yupihbb67pjgjiomkzxntdbo5euetwba5zpgmq6gi`（Bulletin `1968536`，`worker.dotverse01.dot` `appVersion: [0,1,0]`，`dotverse-space-card`），Icon CID `bafk2bzaceaocc46iy4i4xldossa4llzw64r2xofuw4xy5da7o5qxyij2bhc5e`。三域归属统一为专用部署账号 `0x657d5dA951D954963684113C611d9c64782e213d`（`5E7M4vVooKq3UmUWtoZqZSM7a4UmLCH5DCqZdWXqxfSAmbtL`），`https://dotverse01.dev-dot.li/` 返回 `HTTP/2 200`（见 `docs/PROGRESS.md` 第 39 节完整回执）。
  * **链上轻索引合约：** Asset Hub `SpaceRegistry` `0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35`。
  * **功能与质量盘点：** 25 项核心功能、V2 `T-01`~`T-10` 与 `v2.1.11` 全部上线。本地门禁 **`100/100`**，`0.29.0` Rust-WASM Host E2E 基线全绿，历史三端实机联调矩阵 **`11/11`**，真实 `psnode 0.1.0` 二进制集成 **`4/4`**（自定义域 R2 真桶 `V-06`/`V-07` 与公网 HTTPS `ps-node` VPS 按需补充）。
* **三阶段核心演进路线：**
  * **✅ Milestone 1（已完成，`v0.7.0`）— 数据与存储主权重对齐：**
    * 单域名收敛并彻底删除 `apps/space-template`；实现 R2 / Pinata IPFS / Arweave 真实 BYOS 上传与一键存储搬家、8KB 体验镜像封顶与媒体上链硬禁、`acct:<ss58>:*` 多账户隔离与链上自动恢复、草稿/编辑/删除/媒体 Markdown `<img>`/备份导入恢复、对齐 `product.manifest.json`。
  * **✅ Milestone 2（已完成，`v0.8.0`）— P0 真链身份、真端到端加密与跨节点 P2P：**
    1. `F-07` + `F-08`：接入 `@parity/product-sdk-individuality` 真实 People Chain PoP 状态读取 + Host Ring-VRF 防跨应用关联别名（移除 Host 钱包模式下本地按钮模拟 PoP）。
    2. `F-11`：使用 Host `deriveEntropy` 派生真实 `X25519` 私钥 + 链上公钥登记（`dotverse://circle-members/<circleId>`）+ 动态社群成员列表端到端加密（移除公开地址派生密钥占位）。
    3. `F-20`：接入 `StatementStoreAllowance` 并穿过真实 Rust TrUAPI WASM 内核实测语句授权提交与跨节点实时在读状态推送。
  * **✅ Milestone 3（已完成，`v0.9.0`）— 创作者极致顺手度与协议完备：**
    1. 创作者一键批量导入本地 Markdown / Obsidian 笔记目录生成 `.dot` 独立书房 + `book_list`（书单）/ `media_post`（图文媒体动态）与 `private` 可见性（`F-12`）。
    2. `SpaceManifestV1.signature` 密码学验签与 `manifest.circles` 成员同步（`F-15`）+ 升级独立 `.dot` 后的 `redirectTo` 重定向跳转（`F-06`）。
    3. 发现广场分页与关注订阅 + Agent 语义检索导出增强（`F-18`, `F-21`）+ Polkadot Pocket 知识名片卡（`F-25`）。

---

## 5. 上下文交接协议（Context Handoff Protocol）

涉及本地 PPN 或三端验收时，先按 [PPN 复跑手册](./docs/PPN_QA_RUNBOOK.md) 恢复现有环境，再查看 [三端测试记录](./docs/THREE_PLATFORM_QA.md)。

在结束当前工作、移交下一位 Agent，或上下文接近上限时，当前执行者**必须**同步更新 **[docs/FEATURE_TRACKER.md](./docs/FEATURE_TRACKER.md)** 与 **[docs/PROGRESS.md](./docs/PROGRESS.md)**，明确记录：
1. **功能状态矩阵（`docs/FEATURE_TRACKER.md`）：** 逐项更新涉及的 Feature ID（`F-01` ~ `F-25`）的「实现 / 测试 / 验收」状态并在底部「验收变更流水」追加一条实测记录；
2. **已完成项（`docs/PROGRESS.md`）：** 具体创建/修改/删除的文件路径与符号名；
3. **已运行验证：** 实际执行过的构建、类型检查、单测或真实 Host E2E 命令及其真实结果（含线上部署 CID/区块回执）；
4. **当前阻塞与未决问题：** 若存在环境、RPC 节点或余额阻塞，写明具体现象；
5. **下一步接续任务：** 精确指出下一个待推进的 Milestone 与 Feature ID。

---

## 6. 开发工作流与零人工手测交付铁律（Workflow & Zero-Manual-QA Discipline）

* **先文档与类型，后实现：** 所有跨模块接口变更必须先更新 `docs/DATA_SCHEMAS.md` 与 `packages/shared-types`。
* **严格单向依赖：** `shared-types` -> `sdk-adapter` -> `storage-drivers` -> `apps/social-hub`，禁止循环依赖或越层导入。
* **文件体积控制：** 单个源码文件不得超过 **300 行**（含空行与注释），超过必须按单一职责拆分，防止阅读截断。
* **错误处理统一：** 禁止在 `sdk-adapter` 与 `storage-drivers` 的公共 API 中直接 `throw` 业务异常，一律返回 `Promise<Result<T, AppError>>`。
* **单一主力 Desktop Host 全交互点击验收（Single-Host Full-Click E2E）：**
  * **为什么只测一个 Host：** `0.21` / `0.29` / `0.31` 的底层签名协议二进制兼容由 `packages/sdk-adapter/test/sdk-adapter.test.ts` 本地毫秒级单测守卫；所有真实链上 UI 业务 E2E **统一只使用主力桌面端同源内核 `@parity/truapi-host@0.29.0`（`Polkadot Desktop Dev`）**，避免重复跑 3 套浏览器拖慢 3 倍耗时、触发公共 RPC 限流或浪费 3 倍 Paseo Gas。
  * 每次新增或修改任何前端按钮、弹窗、表单、上传、迁移、导入导出或导航功能，**必须**在 `scratch/host-e2e` 的 `0.29.0` Desktop Host E2E 套件中真实点击触发该元素，并断言视觉结果在视口可见（`toBeInViewport()`）且跨 `.dot` 导航经 `testHost.getNavigationLog()` 验证。
* **零人工 QA 全自动闭环铁律（Zero-Manual-QA Mandate）：**
  * 严禁将未跑通全套自动化测试的代码交给用户手动点测。每个里程碑开发完成后，Agent **必须自己全自动完成**：`npm run build && npm run typecheck && npm run test` → 启动本地服务并跑通 `0.29.0` 真实 Desktop Host Playwright E2E → 原地部署至 `dotverse01.dot` 并回读验证链上 `contenthash`、`appVersion` 与 IPFS 网关 `HTTP 200` → 更新 `docs/FEATURE_TRACKER.md` 与 `docs/PROGRESS.md` 后再向用户汇报。
