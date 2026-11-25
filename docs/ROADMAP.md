# 分阶段实施路线图与三阶段重对齐规划（ROADMAP）

> **执行原则：** 本路线图锁定项目的**历史已完成基线**与**核心重对齐三阶段里程碑（M1 / M2 / M3）**。所有 Agent 均应严格依据 **[AGENTS.md](../AGENTS.md)**（第一性原理与五大红线）、**[docs/FEATURE_TRACKER.md](./FEATURE_TRACKER.md)** 与 **[docs/PROGRESS.md](./docs/PROGRESS.md)** 接续当前最高优先级任务，禁止偏离用户数据主权方向做无关扩张。

---

## 已完成基线：Phase 0 ~ Phase 6（底层骨架与单域名收敛 → `v0.6.2`）

* **核心交付（已验收并稳固运行）：**
  * **Phase 1~3（`packages/shared-types` / `sdk-adapter` / `storage-drivers`）：** 落地 `Result<T, AppError>`、512B Statement Store 守卫、11 条白名单网关守卫、TrUAPI 三代交易协议协商器（兼容 `0.21` / `0.29` Desktop / `0.31` `dev-dot.li`）、`MockHostAdapter`、Local-First 引擎与 `X25519 + AES-256-GCM` 模块。
  * **Phase 4（`contracts/space-registry`）：** 在 Paseo Asset Hub 部署真实 `SpaceRegistry` 合约（`0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35`），实现子域名免费绑定、独立 `.dot` 一键注册与原子同步、`interestsBloom` 与 PoP 门禁社群。
  * **Phase 5~6（单域名产品化 UI 重构 → `v0.6.2`）：** 将原双应用彻底收敛至唯一主域 **`dotversehub30.dot`**（主应用 + `StandaloneSpaceView` 共享只读阅读室），实现发现/我的空间/创作/社群极简多页签与安全 Markdown 渲染。

---

## 核心重对齐三阶段里程碑（Re-Alignment Milestones：回归用户数据主权）

为杜绝工程实现漂移，我们于 `v0.7.0` 起将全部后续开发严格锁定为以下三个里程碑：

### ✅ Milestone 1（已完成，`v0.7.0`）：单域名、真·用户自有存储（BYOS）与创作闭环
* **核心目标：** 让用户看得清数据存在哪里、绝不把大文件/图片/视频塞上链、支持随时更换存储商一键搬家，并补齐 Local-First 全生命周期创作能力。
* **已完成项与验收状态：**
  * [x] **清理架构冗余：** 彻底删除废弃 `apps/space-template/`，对齐 `product.manifest.json` 至 `dotversehub30.dot` 与 11 条白名单（`F-24`）。
  * [x] **BYOS 直传 + 一键存储搬家 + 8KB 上限（`F-16`, `F-17`）：** 支持 Cloudflare R2 / Pinata IPFS / Arweave 真实 HTTP 上传、媒体硬禁止上链、无 BYOS 体验文本硬封顶 `8KB`、`StorageSovereigntyCard` 透明主权看板与 `migrateSpaceStorage` 一键迁移（仅更新 1 条链上轻指针）、`4.5s` 外部超时保护。
  * [x] **账户隔离与全生命周期创作（`F-13`, `F-14`）：** `acct:<ss58>:*` 本机隔离与新设备链上自动恢复、草稿自动保存、文章二次编辑、删除同步链上、真实图片上传与 Markdown `<img>` 渲染、`.json` 备份导出/导入。
  * [x] **验证与部署：** 32/32 本地单测 + 4/4 三代真实 Rust-WASM Host E2E 全绿；`v0.7.0` 已原地部署至 `dotversehub30.dot`（Bulletin Block `1737674`，CID `bafybeialxvjz6fzymroq6sjgsyby5ftf5a76f6ifuzw6urtpnuyxpyy2um`）。

---

### ✅ Milestone 2（已完成，`v0.8.0`）：真链身份、真端到端加密与跨节点 P2P
* **核心目标：** 清除原型期残留的两处安全性简化占位（模拟 PoP 开关与公开地址派生加密密钥），实现完全经得起源码级与跨节点实测检验的安全闭环。
* **已完成项与验收状态：**
  * [x] **真实 People Chain 真人证明与隐私别名（`F-07`, `F-08`）：** 接入 `@parity/product-sdk-individuality`（`readPersonhoodState`、`lookupUsername`、`displayUsername`、`productContext`、`peopleRing`、`litePeopleRing`）与 Host `listRingVrfKeys` -> `getProductAccountAlias`；移除 Host 钱包模式下本地按钮伪造 PoP，改为「刷新链上认证」。
  * [x] **真·端到端加密（`F-11`）：** 经 Host `deriveEntropy` 生成真实 X25519 私钥、链上社群成员公钥目录（`dotverse://circle-members/<circleId>`）与创作台动态加密目标社群选择器，彻底淘汰公开地址派生密钥占位。
  * [x] **Statement Store 跨节点 P2P（`F-20`）：** 接入 RFC-0010 `StatementStoreAllowance`（`requestResourceAllocation`），在 `0.29.0` Desktop Host 实测穿过 Rust TrUAPI WASM 内核的语句授权提交与跨节点实时推送。
  * [x] **验证与部署：** 33/33 本地单测 + `m2-pop-e2ee-p2p-host.spec.mjs`（22.2s 全绿）；`v0.8.0` 原地部署至 `dotversehub30.dot`（Bulletin Block `1756343`，CID `bafybeiaaw6htyntvm66hrkzaoknohhmvyegsi4ak5aivnd4ubeh6uhwe3y`）。

---

### ✅ Milestone 3（已完成，`v0.9.0` — 25/25 功能全量收官）：创作者批量迁入自由与协议完备
* **核心目标：** 把「Come for the tool」做到创作者零摩擦使用，同时补齐清单验签、重定向、发现分页订阅与 Polkadot App Pocket 知识名片卡。
* **已完成项与验收状态：**
  * [x] **创作者批量迁移与富内容格式（`F-12`）：** 一键批量导入本地 Markdown / Obsidian `.md` 笔记（自动解析 YAML Frontmatter `title/tags/visibility`，直传自有存储并仅发 1 笔链上轻指针更新）；落地 `BookListDocumentV1`（`book_list`）、`MediaPostDocumentV1`（`media_post`）与 `private`（仅作者本人私钥可解 `private-self` 自加密）编辑器与只读查看器。
  * [x] **协议签名与域重定向完备（`F-06`, `F-15`）：** 实现 `SpaceManifestV1.signature` 密码学验签（`verifySpaceManifestSignature`）与创建/加入社群自动同步 `manifest.circles`；支持 `redirectTo` 声明与只读空间重定向横幅一键跳转。
  * [x] **发现增强与生态名片（`F-18`, `F-21`, `F-25`）：** 发现广场支持按账户隔离的 `.dot` 关注订阅（`acct:<ss58>:following-dots`）、分页加载更多与 AI Agent 标准化发现索引 `AgentDiscoveryFeedV1` JSON 导出；接入 `@parity/product-sdk-renderer`（`validateFace` + `androidLimits`）与 `getPocketManager` 生成零错误零警告的 Polkadot App Pocket 知识名片卡。
  * [x] **验证与部署：** 34/34 本地单测 + `m3-obsidian-pocket-agent-host.spec.mjs`（1.6m 全绿）；`v0.9.0` 原地部署至 `dotversehub30.dot`（Bulletin Block `1756975`，CID `bafybeigb3c5udkol7jnh2hytjwm4rdf6mggn4lufprdgrpjbgxy4bcsvam`，IPFS `HTTP 200`）。

---

## 标准验证命令清单（Verification Commands）

```bash
# 1. 全 Monorepo 构建、严格类型检查与 Vitest 单测门禁
npm run build && npm run typecheck && npm run test

# 2. 单文件 300 行红线与白名单一致检查
wc -l packages/*/src/*.ts apps/social-hub/src/*.tsx apps/social-hub/src/components/*.tsx apps/social-hub/src/services/*.ts

# 3. 单一主力 Polkadot Desktop Dev (0.29.0) 真实 Rust-WASM Host Playwright 全交互 E2E
node --no-webstorage scratch/host-e2e/node_modules/.bin/playwright test \
  --config scratch/host-e2e/playwright.config.mjs \
  e2e/m1-byos-sovereignty-host.spec.mjs \
  e2e/m2-pop-e2ee-p2p-host.spec.mjs \
  e2e/m3-obsidian-pocket-agent-host.spec.mjs \
  e2e/single-domain-space-host.spec.mjs \
  --workers=1 --reporter=list
```
