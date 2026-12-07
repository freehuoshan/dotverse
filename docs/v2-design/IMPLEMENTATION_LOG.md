# DotVerse V2.0 实现记录与真机验收台账（IMPLEMENTATION_LOG）

> **交接铁律：** 本文件是 V2.0 实施过程中的**唯一实测真相台账**。任何 Agent 每完成一轮前置实测（`V-*`）或实施任务（`T-*`），**必须**按底部标准模板如实追加一条记录，明确区分「本地自动测试」与「真机宿主实测」，严禁跳过失败或隐瞒局限。

---

## 1. V2.0 分阶段完成基线（`v1.8.0` @ `7538836` → `v2.0.0`）

后续线上版本与验收见 [PROGRESS.md](../PROGRESS.md)。2026-11-30 的多空间待同步保护是 `F-14` / `F-23` 后续加固；`0.29.0` Rust-WASM Host 夹具和本机测试通过，未发布，`V-06` / `V-07` 真机证据状态不变。

| 阶段 | 状态 | 任务进度 | 对应目标版本 | 阻塞项 / 备注 |
| :--- | :--- | :--- | :--- | :--- |
| **V2-D 详细设计评审** | ✅ **用户已接受** | 7/7 设计文档完稿，ADR-006~010 拍板 | — | 2026-11-25 确认接受，进入分阶段实施 |
| **Phase 2A**（动态外域权限 + 流式大视频续传） | 🟡 **代码与 Android `V-02` 已随 `v1.9.3` 上线，待自定义域真桶** | `T-01` ✅ / `T-02` ✅ / `T-03` 已实现 | `v1.9.3` | 真 R2 续传/取消（`V-03`/`V-04`）与 Android `V-02` 全路径已通过；ADR-006 Schema 校验对齐与 Android `HostTimeoutError` 绕过修复已随 `v1.9.3` 发布并通过 Desktop 巡检；仅剩自定义域 R2 真桶 `V-06` 与真链自定义域卡 `V-07` |
| **Phase 2B**（JCS 真验签 + 冲突保护 + 离线校验） | ✅ **真链双会话已验证并发布** | `T-04` ✅ / `T-05` 已实现 / `T-06` ✅ | `v1.9.2` | `T-06` 的 Host 夹具点击与真实 Devnet 双 Node 会话写入通过；主域和应用子域均完成回读。 |
| **Phase 2C**（5×5 迁移预检 + 混沌门禁） | ✅ **已上线并完成真机实测** | `T-07` ✅ / `T-08` ✅ | `v1.9.1` | `MigrationPreflightModal` 真机实开验证 + `VAT-09`~`VAT-15` & `VAT-18` 全绿 |
| **Phase 2D**（可选 `ps-node` 自托管节点驱动） | ✅ **已上线 `v2.0.0` 并通过真实 `psnode 0.1.0` 联调与 Desktop 真机巡检** | `T-09` ✅ / `T-10` ✅ | `v2.0.0` | `V-08`（真实 Linux `psnode 0.1.0`）、`VAT-16`、`VAT-17`、`VAT-18` 与 Desktop 真机 `qa:patrol` 全绿 |

---

## 2. 宿主前提实测登记表（`V-01` ~ `V-08`）

| ID | 状态 | 实测日期 | 宿主与版本 | 实测结论与局限 |
| :--- | :--- | :--- | :--- | :--- |
| `V-01` | ✅ **已实测通过** | 2026-11-25 | Polkadot Desktop Dev `0.1.4-rc.3` | 触发非白名单域 `https://example.com/upload` 连通性测试：宿主优雅返回 `host-unavailable`（无崩溃/无阻塞）且 Electron webview 实际放行该自定义 HTTPS 域直连（收到真实 Cloudflare `HTTP 405`），证明 `0.1.4-rc.3` 兼容自定义外域 |
| `V-02` | ✅ **已实测通过（同意/拒绝/冷重启持久性全闭环）** | 2026-11-26 | Redmi K30 5G，Android 12，Polkadot Dev 1.0.0 build 66 (`v1.9.2`) | 原生权限弹窗（`Allow once` / `Allow always` / `Don't allow`）实测：`Don't allow` 立即返回 `PERMISSION_DENIED_BY_USER`（0 泄露、同会话重试 `16ms` 记忆拒绝）；`Allow always` 放行直连；`am force-stop` 整机冷重启后 `Allow always`（`63ms`、0 弹窗）与 `Don't allow`（`22ms`、0 弹窗）均持久化生效；同时捕获并修复了弹窗等待 >6s 触发 `HostTimeoutError` 被误降级绕过的安全漏洞 |
| `V-03` | ✅ **已实测通过** | 2026-11-25 | Polkadot Desktop Dev `0.1.4-rc.3` + 真实 Cloudflare R2 | 真实 `52 MiB`（`54,525,952 B`）视频 `1 MiB` 流式哈希 ~3s；第 1 片 20 MiB `200 OK` (6.5s) 后点击 `⏸` 暂停，重选同文件 **0 次新建 UploadId、跳过第 1 片** 仅传第 2/3 片并 `Complete 200 OK` (418ms)，公网 R2 `HEAD` 返回 `200 OK`, `Content-Length: 54525952`, `ETag: "149989946994c4da83ae037eb90ce346-3"` |
| `V-04` | ✅ **已实测通过** | 2026-11-25 | Polkadot Desktop Dev `0.1.4-rc.3` + 真实 Cloudflare R2 | 52 MiB 上传第 1 片传输中点击 `✕` 取消：立即中止第 1 片 `PUT` 并发出 SigV4 `DELETE ?uploadId=***`，真实 Cloudflare R2 返回 **`HTTP 204 No Content` (976ms)**，UI 提示已清理云端未合并分片 |
| `V-05` | ✅ **已实测通过** | 2026-11-25 | Polkadot Desktop Dev `0.1.4-rc.3` + Node CLI | 线上构建 `index-Bf-N0LPr.js` gzip `422.80 kB`（较 `v1.8.0` 增量 `~31 KB < 80 KB` 预算）；真机发布短帖通过 Host `deriveEntropy` 0 弹窗自动签出 `dotverse-jcs-ed25519-v2`（全流程含 R2 上传 `4.03s`），导出离线备份经零依赖 `scripts/verify-backup.mjs` 返回 `signatureLevel: "verified-v2"`，篡改 1 字节精准拦截 |
| `V-06` | ⚪ 待自定义域 R2 | — | — | 实测 `*.r2.dev` 桶已验证 `Access-Control-Expose-Headers: ETag` 与分片读写正常；待用户为 R2 桶绑定自有自定义域名时补充复验 |
| `V-07` | 🟡 线上首页与受控 Host 点击已验证 | 2026-11-26 | Polkadot Desktop Dev `0.1.4-rc.3` / Rust-WASM Host `0.29.0` | 线上发现广场 0 异常、0 网络错误。浏览器夹具验证初次渲染零授权请求，点击后仅一次权限请求，同意加载清单、拒绝保留重试；真实 Devnet 自定义域卡片点击待补 |
| `V-08` | ✅ **已实测通过（本机 Linux 真实 `psnode 0.1.0` 二进制）** | 2026-11-27 | Linux `rustc 1.93.0` + `psnode 0.1.0` (`c6b38e3`) | 实测 `init` → `serve` → `pair` → `GET /v1/node` → `POST /v1/setup/claim` (`sr25519-substrate-bytes` & `ed25519`) → 挑战登录（仅内存 Bearer）→ 小文件与 `150 KiB` 断点分片上传 → 发布/原地覆写（携带 `file_id`）/公开免鉴权回读与 SHA-256 校验 → `records` 委托检查 → `withdraw` → `logout` 10/10 全绿；线上公网 HTTPS VPS 反代联调待用户自建节点时补充 |

---

## 3. 验收测试通过登记表（`VAT-01` ~ `VAT-18`）

| ID | 状态 | 最近验证日期 | 验证类型 | 对应 Git Commit / 报告路径 |
| :--- | :--- | :--- | :--- | :--- |
| `VAT-01` | ✅ 通过 | 2026-11-25 | `U` | `1991b9c` / `packages/storage-drivers/test/v2-phase2a-resumable-and-origin.test.ts` |
| `VAT-02` | ✅ **真机 Android + 0.29.0 Host 全通过**（真链自定义域发现卡待 `V-07`） | 2026-11-26 | `U`, `E`, `H` | 真 Desktop `V-01`、真 Android `V-02`（同意/拒绝/冷重启持久性 + `HostTimeoutError` 修复）及 `0.29.0` Host E2E 完整自定义域清单均已通过 |
| `VAT-03` | ✅ 标准 R2 实测通过（自定义域待 `V-06`） | 2026-11-25 | `U`, `H` | `5da2b91` + 实机 R2 ETag/CORS 验证 |
| `VAT-04` | ✅ 通过 | 2026-11-25 | `U`, `H` | `5da2b91` + 实机 52 MiB 流式哈希实测 |
| `VAT-05` | ✅ **实机+真桶全通过** | 2026-11-25 | `U`, `C`, `H` | `5da2b91` + 实机 `V-03`/`V-04` 真实 Cloudflare R2 52 MiB 续传与 `204` 取消清理 |
| `VAT-06` | ✅ **实机全通过** | 2026-11-25 | `U`, `X`, `H` | `c0115d6`, `8098d99` + 实机 `legacy-v1` 自动平滑升级为 `verified-v2` |
| `VAT-07` | ✅ **实机全通过** | 2026-11-25 | `U`, `C`, `H` | `c0115d6`, `aa14ca4`, `8098d99` + 实机 1 字节篡改拦截 |
| `VAT-08` | ✅ 离线备份验签与真链双会话通过 | 2026-11-26 | `U`, `X`, `E`, `H` + Devnet Node 集成 | 上线版真机备份经独立 CLI 验签；最新冲突回归在两个独立 Devnet Node 会话中完成写入与验签，另有受控 Rust-WASM Host UI 点击记录。 |
| `VAT-09` | ✅ 通过 | 2026-11-25 | `C` | `aa14ca4` / `v2-phase2bc-conflict-migration-chaos.test.ts` + `chaos-sovereignty.test.ts` |
| `VAT-10` | ✅ 通过 | 2026-11-25 | `C` | `aa14ca4` / `v2-phase2bc-conflict-migration-chaos.test.ts` |
| `VAT-11` | ✅ **实机 UI 全通过** | 2026-11-25 | `U`, `C`, `H` | `aa14ca4`, `8098d99` + 真机实开 `MigrationPreflightModal` |
| `VAT-12` | ✅ 通过 | 2026-11-25 | `C` | `aa14ca4` / 60 步多账号多存储状态机混沌验收 |
| `VAT-13` | ✅ 通过 | 2026-11-25 | `U` | `8098d99` / `78/78` 全绿 + `<= 300` 行 + SDK 边界 + 双语词典键对齐 |
| `VAT-14` | ✅ 通过 | 2026-11-25 | `U`, `H` | `reports/desktop-qa-patrol-1795613259873.json`（`FlightRecorder` 脱敏快照零明文凭据） |
| `VAT-15` | ✅ 通过 | 2026-11-25 | `H` | `reports/desktop-qa-patrol-1795613259873.json`（4 页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常/报错/断网） |
| `VAT-16` | ✅ **单测 + 真实 `psnode 0.1.0` 二进制全通过** | 2026-11-27 | `U`, `X` | `packages/storage-drivers/test/v2-phase2d-ps-node.test.ts` + 本机真实 `psnode 0.1.0` 集成（`claimAndLogin` / `putJson` / 原地覆写 / `150 KiB` 分片 `putBlob` / `deleteUri` / `logout` + `LocalKvStore`/`FlightRecorder` 零凭据落盘） |
| `VAT-17` | ✅ **单测 + UI 预检全通过** | 2026-11-27 | `U`, `C` | `v2-phase2d-ps-node.test.ts` + `v2-phase2d-ps-node-ui.test.tsx`（委托过期阻断作者写入但允许读者只读+软警告、`ps-node → R2` 迁移预检展示动态鉴权降级提示） |
| `VAT-18` | ✅ **发布、链上回读与 Desktop 真机自动拉取全通过** | 2026-11-27 | 链 + P2P + Desktop 真机 | `dotversehub30.dot` `v2.0.0`（CID `bafybeidbaqaka62bmsaq46iecv46mgunemm7enaui3eglnbfe45azzypue`、Bulletin `1823201`、P2P `2050ms`、Asset Hub `16273978`、`appVersion: [2,0,0]`、Desktop 真机 `qa:patrol` 加载 `/assets/index-7QxC3io4.js` 全绿、0 错） |

---

## 4. 逐轮实现与实测记录（追加区 — 禁止覆盖历史记录）

### Round 0（2026-11-25 — V2.0 设计文档完稿，零代码改动）
* **完成内容：** 完成 `freehuoshan/personal-space` 代码与架构比对，在 `docs/v2-design/` 下落盘完整 7 份 V2 设计、协议、存储迁移矩阵、26 项故障评审、防碎片化边界与验证任务书。
* **本地门禁：** 基线 `v1.8.0` 保持 68/68 全绿、全仓 `<= 300` 行、线上 `dotversehub30.dot` 稳定运行（CID `bafybeicpapaseph36fvp46wyeg2fjfc2mv2zob62ibgf6bxb3g366unboi`）。
* **下一步：** 等待用户评审 [README.md](./README.md) 中的 `ADR-006` ~ `ADR-010` 并确认启动阶段（推荐按 `Phase 2A` → `2B` → `2C` → `2D` 顺序推进）。

---

### Round 1（2026-11-25 — Phase 2A `T-01` ~ `T-03`：动态外域权限 + 1 MiB 流式哈希与 R2 断点续传）
* **涉及范围：** `T-01` / `T-02` / `T-03`；自动验收 `VAT-01`、`VAT-02`、`VAT-04`、`VAT-05`、`VAT-13`
* **新增/修改文件（全部 `<= 299` 行）：**
  * `packages/shared-types/src/dynamic-url-guard.ts`（179 行，SSRF/私网/非 HTTPS/带端口硬护栏 + `StorageDriverCapabilities`）
  * `packages/shared-types/src/result.ts`、`src/index.ts`（新增 `PERMISSION_DENIED_BY_USER`、`VERSION_CONFLICT`、`MIGRATION_BLOCKED` 与 `appErr` 结构化 i18n 参数）
  * `packages/sdk-adapter/src/host-remote-permission.ts`（117 行，封装 `@parity/product-sdk-host` `requestPermission({ tag: 'Remote' })` + 静态白名单零弹窗快车道 + 会话缓存 + 60s 超时）
  * `packages/sdk-adapter/src/types.ts`、`host-sdk-adapter.ts`、`mock-host-adapter.ts`、`index.ts`
  * `packages/storage-drivers/src/resumable-upload.ts`（162 行，1 MiB 切片增量 `streamSha256Blob` + 按账户/桶/内容哈希/大小隔离的 24h `UploadCheckpointStore`）
  * `packages/storage-drivers/src/r2-s3-multipart.ts`（269 行，按需切片读取、断点跳过已传分片、502/503/504 重试、取消调用 `AbortMultipartUpload`）、`r2-s3-sigv4.ts`、`byos-http-transport.ts`（295 行）、`whitelisted-drivers.ts`（298 行）、`gateway-seed.ts`（201 行）、`local-first-engine.ts`（296 行）、`index.ts`
  * `apps/social-hub/src/services/content-reader.ts`、`space-storage-ops.ts`、`hub-controller.ts`、`discovery-matcher.ts`（279 行，发现广场非白名单域延迟授权占位卡，0 批量弹窗）、`components/DiscoveryPlazaPanel.tsx`（299 行）、`components/VideoPostForm.tsx`（299 行，直传 `File` 零整包 OOM + 暂停/取消按钮）、`i18n/error-formatter.ts`、`i18n/locales/{zh-CN,en}/errors.ts`
  * 新增测试：`packages/storage-drivers/test/v2-phase2a-resumable-and-origin.test.ts`、`apps/social-hub/test/v2-phase2a-discover-origin.test.ts`
* **本地自动门禁：** `npm run verify:local` 全绿（73/73 单元+混沌测试通过）、全仓 `<= 300` 行（`ALL_SOURCE_FILES_UNDER_300_LINES_OK`）、零越层 SDK 导入（`SDK_BOUNDARY_OK`）、中英双语词典键编译期 100% 对齐。
* **真机宿主实测证据：** 本轮尚未推送至 `dotversehub30.dot` 做真实 Desktop/Android 弹窗与 50MiB 真视频续传实测（`V-01`~`V-04`、`V-06`、`V-07` 保持「待实测」，将在 Phase 2B/2C 完成或随 `v1.9.0` 推送后逐项真机复验登记）。
* **残留局限：** 发现广场自定义域卡片已落地“零弹窗延迟授权”；`AbortMultipartUpload` 与断点续传已在完整 mock S3 协议测试中通过，真实 Cloudflare R2 `204` 响应待 `V-04` 真桶实测确认。

---

### Round 2（2026-11-25 — Phase 2B & 2C `T-04` ~ `T-08`：JCS 真验签 + 冲突保护 + 独立离线校验器 + 5×5 迁移预检与 60 步混沌门禁）
* **涉及范围：** `T-04` / `T-05` / `T-06` / `T-07` / `T-08`；自动验收 `VAT-06`、`VAT-07`、`VAT-08`、`VAT-09`、`VAT-10`、`VAT-11`、`VAT-12`、`VAT-13`
* **新增/修改文件（全部 `<= 299` 行）：**
  * `packages/shared-types/src/canonical-json.ts`（90 行，RFC 8785 受限 JCS `canonicalizeJson`、域分隔 `buildDomainSigningInput`、`buildManifestStateDigestInput`）
  * `packages/shared-types/src/schemas.ts`、`src/index.ts`（向后兼容扩展 `manifestSeq`/`stateDigest`/`signatureSpec`/`signerPublicKey`/`recoveryPublicKey`）
  * `packages/shared-types/test/fixtures/v2-protocol-vectors.json`（固定跨实现协议测试向量）
  * `packages/sdk-adapter/src/manifest-crypto.ts`（153 行，`computeManifestStateDigest`、`signManifestV2Ed25519`、`prepareManifestV2ForSr25519`、`verifyManifestV2` 严格 Ed25519 / `<Bytes>` SR25519 双算法真验签 + `legacy-v1` 平滑兼容）
  * `packages/storage-drivers/src/manifest-conflict.ts`（131 行，单调 `recordKnownManifestSeq`、防回滚 `checkManifestFreshness`、3s 超时多设备冲突检测 `detectRemoteManifestConflict` 与无损合并 `mergeConflictingManifests`）
  * `packages/storage-drivers/src/migration-planner.ts`（175 行，5×5 迁移前置预检 `planSpaceStorageMigration` 与 `assertMigrationPlanReady`）、`byos-migration.ts`、`byos-media-migration.ts`、`local-first-engine.ts`（单调 `manifestSeq` + `stateDigest` 自动填充）
  * `scripts/verify-backup.mjs`（140 行，零外部依赖 Node 独立离线备份验证 CLI，校验结构 + `stateDigest` + Ed25519 真签名 + 逐篇正文 SHA-256）
  * `apps/social-hub/src/services/discovery-matcher.ts`（升级为 `verifyManifestV2`）、`services/migration-ui-ops.ts`、`components/MigrationPreflightModal.tsx`（105 行）
  * 新增测试：`packages/sdk-adapter/test/v2-phase2b-crypto-and-vectors.test.ts`、`packages/storage-drivers/test/v2-phase2bc-conflict-migration-chaos.test.ts`（含真实调用 `scripts/verify-backup.mjs` 与 60 步多账号/多存储状态机混沌测试）
* **本地自动门禁：** `npm run verify:local` 全绿（**78/78** 单元+混沌+跨实现向量+CLI 离线校验测试通过）、全仓 `<= 300` 行、零越层 SDK 导入。
* **真机宿主实测证据：** `appVersion` 已递增至 `[1, 9, 0]`，待推送至 `dotversehub30.dot` 后统一执行本机 Polkadot Desktop 深度巡检与 `V-01`~`V-07` 真机复验登记。

---

### Round 3（2026-11-25 — `v1.9.0` 正式原地推送至 `dotversehub30.dot` 与本机 Polkadot Desktop 真机巡检验收）
* **涉及范围：** `v1.9.0`（合并发布 Phase 2A + 2B + 2C `T-01`~`T-08`）；真机核验 `V-05`（包体积增量）、`V-07`（首页发现零弹窗）、`VAT-14`、`VAT-15`、`VAT-18`
* **更新发布文档：** `AGENTS.md`、`docs/PROGRESS.md`、`docs/FEATURE_TRACKER.md`、`docs/v2-design/IMPLEMENTATION_LOG.md`
* **线上发布回执（`dotversehub30.dot`，单域名原地升级）：**
  * Bulletin Root CID：`bafybeic77eknydfaqaddmrzoeppoijfpg7ysgq2qsq5bn5tolts6vfldky`
  * Bulletin Phase A Block：`1800718`（`tx 0xbe4b7fc817db8533dc3bb59157c069a77ad659b6b057c830c2be29bc1ee9a494`）
  * Bulletin Full CAR Block：`1800721`（`tx 0x2eed37873dc6f99cfd790b721e795cf384f09dfa0260a6955bd7becd55141156`）
  * Asset Hub `dotversehub30.dot` `contenthash` Block：`16207040`（`tx 0x12392da2917441f8ce0672d1c7c262f5ac1126b9be7f1ca62452681ab8d184ab`）
  * Asset Hub `app.dotversehub30.dot` 原子 `contenthash + executable`（`appVersion: [1, 9, 0]`）：`tx 0xc022fc10aba80bc3a3b6dbff343a6159dfd5a35b481ed2ab0608fdf8757fc96a`
  * P2P retrieval：`405ms`；Web 网关 `https://dotversehub30.dev-dot.li/`：`HTTP/2 200`
* **真机宿主实测证据（Polkadot Desktop Dev `0.1.4-rc.3`，报告：`reports/desktop-qa-patrol-1795610451335.json`）：**
  * 重启本机 `Polkadot Desktop Dev` 后执行 `npm run qa:patrol`，确认 `polkadot://app.dotversehub30.dot/` 加载最新构建 `/assets/index-lb7oY78R.js`（gzip `420.05 kB`，较 `v1.8.0` 仅增加 `~29 KB < 80 KB` 预算）；
  * 4 页签（`✦Discover` / `⌂My Space` / `✎Create` / `◎Circles`）全部 `overflowPx: 0`、`brokenImgs: []`、`alertWarns: []`；
  * 5 项深度交互（发现过滤、存储面板切换、短帖/长文/视频三形态切换、19 个圈子切换与 `89B/512B` 字节计数、明暗主题与中英文切换往返）全部 `OK`；
  * `exceptions: 0`、`consoleErrors: 0`、`networkFailures: 0`、`FlightRecorder attached: true`（仅记录脱敏上下文与 `account.sync`，零明文凭据泄漏）。
* **发现的偏差或残留局限（如实登记）：**
  * 为避免未经授权修改用户真实 R2 桶与凭据，本轮未自动向真桶上传 50+ MiB 测试视频或强制触发自定义外域弹窗，因此 `V-01`/`V-02`/`V-03`/`V-04`/`V-06` 保持「待真机/真桶交互复验」，将在用户实际配置自定义域名、取消大视频上传或接入 Android 真机时继续补充实证记录。
* **Git Tag：** `v1.9.0`

---

### Round 4（2026-11-25 — 真机 Polkadot Desktop + 真实 Cloudflare R2 全链路实测与 `v1.9.1` 闭环升级）
* **涉及范围：** `V-01` / `V-03` / `V-04` / `V-05` / `V-07`；`VAT-02` / `VAT-04` / `VAT-05` / `VAT-06` / `VAT-07` / `VAT-08` / `VAT-11` / `VAT-14` / `VAT-15` / `VAT-18`
* **实测过程中发现并立即修复的两处真链路缺口（Commit `8098d99`，全部源码维持 `<= 299` 行）：**
  1. `signAndUploadManifest` 补齐 `Host deriveEntropy` Ed25519 V2 实时真签名（`signManifestV2WithHostOrSeed` → `dotverse-jcs-ed25519-v2`，0 弹窗）与 `recordKnownManifestSeq` 防回滚水位记录；`MySpaceHeroCard.tsx` 升级为 `verifyManifestV2`。
  2. `StorageSovereigntyCard.tsx` + `hub-controller.ts` + `space-storage-ops.ts` + `local-first-engine.ts` 全链路接入 `MigrationPreflightModal`（点击迁移先运行 `planStorageMigration` 弹窗预览统计与阻塞项，确认后透传 `skipMediaUris` / `skipUnreachableItems`）。
* **线上发布回执（`v1.9.1`，`appVersion: [1, 9, 1]`，`dotversehub30.dot` 原地升级）：**
  * Bulletin Root CID：`bafybeidpquplofhgxtxzytx7dyrwb6hpizxrb3ve2sqgwtv227f6jxo5a4`（Bulletin Block `1801154`，tx `0x23e0ca580731986c586f5ef2372b1639c8be77543bb09ca90ef67e4e357390bb`）
  * Asset Hub `dotversehub30.dot` Block `16208382`（tx `0x6277e1b6cd9a1ea264b78fb7e4da7f2980f8d19d0ba632b2fb52cf0d1f2ba35b`）
  * Asset Hub `app.dotversehub30.dot` 原子更新 tx `0x222b41a319a424c17112c962c0d7c7d7806f2f92eb67e0923d3bf223014dd8d0`；P2P retrieval `380ms`
* **真机 + 真 Cloudflare R2 桶实测证据：**
  * **`V-01`：** 非白名单域 `https://example.com/upload` 触发 `ensureRemoteOriginPermission` → `Polkadot Desktop Dev 0.1.4-rc.3` 优雅返回 `host-unavailable` 且放行直连，实收 Cloudflare `HTTP 405`。
  * **`V-04`：** 52 MiB 视频传第 1 片时点击 `✕` 取消 → 第 1 片 `PUT` 立即中止 → SigV4 `DELETE ?uploadId=***` 发往真实 R2 → 返回 **`HTTP 204 No Content` (976ms)**。
  * **`V-03`：** 52 MiB 视频 `1 MiB` 流式哈希 ~3s → 第 1 片 20 MiB `200 OK` (`etag="4de80ca26456dccd8bd9fbd7870eba16"`) 后点击 `⏸` → 重选同文件 **0 次新建 `UploadId`、跳过第 1 片** 续传第 2/3 片并 `Complete 200 OK` (418ms) → 公网 R2 `HEAD` 返回 `200 OK`, `Content-Length: 54525952`, `ETag: "149989946994c4da83ae037eb90ce346-3"`。
  * **`V-05` + `VAT-06`/`07`/`08`：** 真机 0 弹窗发短帖（`4032ms`）自动从 `legacy-v1` 升级为 `dotverse-jcs-ed25519-v2`（`manifestSeq: 1`，`signerPublicKey: ed25519:18b3683c...`）→ 导出离线备份实跑 `node scripts/verify-backup.mjs` 返回 **`ok: true, signatureLevel: "verified-v2"`** → 篡改 1 字节返回 `ok: false`（`Ed25519 V2 manifest signature verification FAILED (tampered)`）→ 删除测试帖清理 1 个远端 R2 文件。
  * **`VAT-11` + `VAT-14` + `VAT-15` + `VAT-18`：** 真机实开 `MigrationPreflightModal`（显示 `存储迁移预检 · IPFS`、`3 / 0` 条目统计）并安全取消；`npm run qa:patrol` 实测 `/assets/index-Bf-N0LPr.js` 4 页签 `0px` 溢出、5 项深度交互全 `OK`、`0` 异常、`0` 报错、`0` 网络错误、`FlightRecorder attached: true`（报告：`reports/desktop-qa-patrol-1795613259873.json`）。
* **残留未测项（如实声明）：** 仅 `V-02`（无 Android USB 设备）与 `V-06`（真实 R2 桶未绑定第三方自定义域名）留待对应硬件/域名接入后补充复验；测试期间上传到 R2 测试桶的 2 个 52 MiB 临时探测视频文件可在需要时在 Cloudflare 控制台随手清理。
* **Git Commit / Tag：** `8098d99` → `v1.9.1`

---

### 📋 后续每轮登记模板（供所有 Agent 严格复制使用）

```markdown
### Round N（YYYY-MM-DD — Task T-XX：<一句话标题>）
* **涉及范围：** T-XX / V-XX / VAT-XX
* **新增/修改文件：** （列出所有路径及 `wc -l` 行数确认 `<= 300`）
* **本地自动门禁：** `npm run verify:local`（X/X 通过）、300 行红线、SDK 边界、i18n 对齐
* **真机宿主实测证据：** 宿主名称与版本、测试步骤、观察到的真实结果、巡检报告路径（若本轮未做真机实测必须如实写「本轮未做真机实测」）
* **发现的偏差或残留局限：** （如实记录，绝不隐藏）
* **Git Commit / Tag：** `<short-sha>`
```

### 2026-11-26 — Phase 2B 同步冲突回归与 Phase 2A 真机复验

- `T-06` 在 `readWorkspaceRemoteConflict` 读取 `SpaceRegistry` 最新指针，对同版本号换址、冲突处理期间远端再次更新和成功同步后的指针做回归。`npm run verify:local` 79/79，通过构建和类型检查。
- `scratch/host-e2e` 已重建，固定 `@parity/truapi-host@0.29.0`。Chromium 4/4 通过，覆盖关闭／保留待同步、合并、强制覆盖、跨域导航日志及发现页授权允许和拒绝。链状态与外域响应使用测试夹具，真实 Devnet 双会话冲突仍待测。
- 真实 Desktop `npm run qa:patrol` 加载 `index-Bf-N0LPr.js`，四页签与五项互动通过，0 异常、0 console.error、0 网络错误。Android build 66 的四页签与五项互动通过，加载 `index-BwhGwOiM.js`，忽略缓存刷新仍同，巡检有 2 个控制台错误和 19 个网络错误。两台设备在当前会话均返回 `Remote: granted`，Android 的拒绝和持久性仍需实测。
- 主域与应用子域均回读到历史 `v1.9.1` CID `bafybeidpquplofhgxtxzytx7dyrwb6hpizxrb3ve2sqgwtv227f6jxo5a4`，公开网关 HTTP 200。当前候选未发布。
- `V-06` 仍需 R2 自定义域测试桶，`validateSpaceManifestV1` 的静态 URL 校验也需与 ADR-006 的动态策略对齐。`V-08` 已核对 `personal-space@c6b38e3` 的 OpenAPI 3.1。上游 `cargo test --locked -p ps-node` 在 macOS 因 Linux 专用 `ioctl_ficlone` 无法编译，尚需符合项目授权边界的 Linux HTTPS 测试节点。

### 2026-11-26 — `c1679dd` 进度复核

- 公开 Devnet 网关 HTTP 200，浏览器实际加载 `v1.9.1` CID 和 `index-Bf-N0LPr.js`；GitHub `main` 已合入最新两笔 `T-06` 提交。
- 本次干净检出因 workspace 版本冲突和公开 npm Renderer 版本缺失，未能重跑本地及 Host 门禁。Desktop CDP 不可达；Android build 66 已识别，未复跑授权路径。命令结果与接续顺序见 [PROGRESS.md](../PROGRESS.md#8-2026-11-26-进度复核)。

### 2026-11-26 — 本地门禁恢复与 `T-06` 发布预检

- **`VAT-11`、`VAT-13`**：修复 workspace 依赖与排序、沿用已锁定的 Renderer `0.12.0`、将缺失正文固定为本地 404 夹具；Node 24 构建、类型检查和 79/79 通过。
- **`VAT-02`、`VAT-08` 自动化**：兼容 Node 24/25 的 `@parity/truapi-host@0.29.0` 入口实跑 Chromium 4/4，链状态和外域返回仍为夹具。真实 Devnet 上仅验证两个独立 RPC 客户端读取现有 `SpaceRegistry` 指针一致，未做双会话写入。
- **`VAT-18` 只读预检**：主域及应用子域 `contenthash` 与线上 `v1.9.1` 回执一致，`executable.appVersion` 为 `[1,9,1]`。Desktop CDP 尚未连上，本机 `pad` 的旧发布会话无法读取。完整记录见 [PROGRESS.md](../PROGRESS.md#9-2026-11-26-构建门禁恢复与发布预检)。

### 2026-11-26 — `VAT-08` 真链双会话写入通过

- 隔离试验空间 `qa-sync-mwx8vb8f.dotversehub30.dot` 使用项目 Devnet 测试签名和两个独立 Node 会话，通过同版本号指针换址冲突、待同步保留、合并 `seq 3`、强制覆盖 `seq 5` 与独立 `verified-v2` 回读；最终指针在已最终确认区块 `16240992` 回读。桌面同源的 UI 点击采用现有 Host 夹具覆盖，未以 Node 集成代替真机签名测试。
- `VAT-18` 尚未执行新版发布：全局 `pad` 识别到新配对，但该会话的两个地址对主域和应用子域的 DotNS `isAuthorised` 都为 `false`。详见 [PROGRESS.md](../PROGRESS.md#10-2026-11-26-双会话真链验收与发布授权复查)。

### 2026-11-26 — `v1.9.2` 候选门禁通过，`VAT-18` 发布预检超时

- 仓库 `pad 0.24.0` 已成功配对到主域所有者；发布配置及诊断已递增为 `1.9.2`，本地 79/79 与 Host 4/4 通过。修正 PAD 默认 DotNS 合约不一致后，Asset Hub RPC 的运行时查询重复超时，仍未获得新版本发布回执。详见 [PROGRESS.md](../PROGRESS.md#11-2026-11-26-v192-候选构建与发布尝试)。

### 2026-11-26 — `v1.9.2` 原地发布与回读通过

- 经同链 HTTPS 获取指定区块的运行时元数据，恢复 PAD 发布。Bulletin Block `1815044`，CID `bafybeiatg5qth3otk4qq54xpm6o6zvznqkc2q5wjygxqkiphpc5ys4g7ki`。主域和应用子域的更新最终确认后独立回读相同 CID，`executable.appVersion=[1,9,2]`。
- CAR HTTP 200；新 Chromium 实际加载 `index-AbCnItqY.js` 并渲染首页。原始发布即时 P2P 探针未就绪，Desktop 真机巡检未重跑。完整交易及区块见 [PROGRESS.md](../PROGRESS.md#12-2026-11-26-v192-devnet-原地发布完成)。

### 2026-11-26 — ADR-006 边界对齐、`HostTimeoutError` 安全修复与 Android 真机 `V-02` 全闭环

- **涉及范围：** `T-01` / `V-02` / `VAT-01` / `VAT-02`（`F-16`、`F-17`、`F-18`、`F-24`）。
- **代码改动（全部源码 `<= 284` 行）：** `packages/shared-types/src/{dynamic-url-guard.ts,guards.ts,index.ts}`（`validateStorageUrlOrCanonicalUri` 对齐 `SpaceManifestV1` 与 ADR-006）、`packages/sdk-adapter/src/host-remote-permission.ts`（拦截 `HostTimeoutError` 防超时绕过 + `host-unavailable`/非宿主模式记录会话授权防发现卡死锁）、`packages/storage-drivers/src/{byos-media-migration.ts,byos-migration.ts,migration-planner.ts,r2-multipart-upload.ts}`（支持自定义 HTTPS 源域媒体迁移）、`apps/social-hub/src/components/MarkdownRenderer.tsx`（`isRemoteOriginSessionGranted`）、`apps/social-hub/index.html`（消除 `favicon.ico` 404），同步更新 `AGENTS.md`、`docs/DATA_SCHEMAS.md`。
- **本地与 Host 门禁：** `npm run verify:local` **81/81** 通过；`@parity/truapi-host@0.29.0` Rust-WASM Host E2E **4/4 通过（6.1s）**（`discover-origin-host.spec.mjs` 夹具已覆盖真实自定义域 `SpaceManifestV1`）。
- **Android 真机实测（Redmi K30 5G / Android 12 / Polkadot Dev `1.0.0 build 66`）：** 冷重启后加载最新 `v1.9.2`（`/assets/index-AbCnItqY.js`，报告 `reports/desktop-qa-patrol-1795699459143.json`：4 页签 `0px` 溢出、5 项交互全过、0 异常、0 控制台错误、0 CORS/RPC 错误、`FlightRecorder attached: true`）；原生权限弹窗 `Don't allow` 立即拦截 `PERMISSION_DENIED_BY_USER`（重试 `16ms`），`Allow always` 放行；整机 `am force-stop` 冷重启后验证 `Allow always`（`63ms`，0 弹窗）与 `Don't allow`（`22ms`，0 弹窗、0 泄露）均持久化。
- **残留未测项：** 绑定自定义域名的 R2 测试桶（`V-06`）、真实 Devnet 自定义域发现卡点击（`V-07`）、以及带 `--remote-debugging-port=9222` 启动的 Desktop 真机巡检；本轮修复尚未原地发布为 `v1.9.3`。

### 2026-11-26 — `v1.9.3` 原地发布与 Polkadot Desktop 真机双巡检闭环

- **Desktop 真机巡检（`v1.9.2` → `v1.9.3`）：** 在 `Polkadot Desktop 0.1.4`（CDP `9222`）先后验证上线前 `v1.9.2`（`index-AbCnItqY.js`，`reports/desktop-qa-patrol-1795701226044.json`）与上线后自动拉取的 `v1.9.3`（`index-DrzNw3BS.js`，`reports/desktop-qa-patrol-1795704299095.json`）：4 页签 `0px` 溢出、5 项深度交互全 `OK`、`0` 异常、`0` 控制台错误、`0` 网络错误、`FlightRecorder attached: true`。
- **线上发布回执：** Bulletin Block `1816256`，Root CID `bafybeifqtqck6qvhv7vo5hiotfigc5vbt3eptyazl6syrekakhlt6er6xy`（12 片全 GRANDPA 确认、P2P `303ms`）；Asset Hub 主域 `dotversehub30.dot` Block `16253287`（tx `0x931fb3aa0a816b20bf7f097bcf52244fc9ea060095a6fdec65ed6eb58db2054d`），`app.dotversehub30.dot` 原子更新 tx `0xd7ae3b6919ab66b4c048fcf97bd216b742bfe6bbba8b372ee0ed5eba6886f73e`；`dotns` 独立回读主域与子域一致且 `appVersion: [1, 9, 3]`，Web 网关 `https://dotversehub30.dev-dot.li/` 返回 `HTTP 200`。详见 [PROGRESS.md](../PROGRESS.md#14-2026-11-26-v193-原地发布与-desktop-真机双巡检闭环)。

### 2026-11-27 — Phase 2D（`V-08` + `T-09` + `T-10` / `VAT-16` & `VAT-17`：可选自托管 `ps-node` 存储驱动）

- **涉及范围：** `V-08` / `T-09` / `T-10` / `VAT-16` / `VAT-17`（`F-16`、`F-17`）；遵循 ADR-010（零 Rust 重写，直接复用 `/data/gitRespo/research/personal-space` `psnode 0.1.0` OpenAPI 3.1）。
- **前置实测 `V-08` 与真实二进制联调：**
  - 编译并启动真实 `/data/gitRespo/research/personal-space/target/debug/psnode`（`0.1.0` @ `c6b38e3`），先后以协议探针（`sr25519-substrate-bytes`）与编译后的 DotVerse `PsNodeStorageDriver`（`ed25519` 控制器）完成 `init` → `serve` → `pair` → `GET /v1/node` → `POST /v1/setup/claim` → 挑战登录 → `putJson` + `getJson` + 携带 `file_id` 原地覆写 → `150 KiB`（`> 64 KiB`）分片断点 `putBlob` → `testConnection` → `deleteUri`（撤回）→ `logout` 全链路实测通过。
  - 真机二进制联调顺手捕获并修复两处服务端真实约束：1) `PATCH /v1/admin/publications/{pubId}` 原地覆写必须携带原 `file_id` 且幂等键需随机防同毫秒碰撞；2) 发布 `kind` 须以服务端魔数嗅探结果 `uploaded.media_type` 为准（避免非标准 MIME 触发 `HTTP 400`）。
- **新增/修改文件（全部源码 `<= 297` 行，0 越层 SDK 导入）：**
  - `docs/DATA_SCHEMAS.md`、`packages/shared-types/src/{schemas.ts,guards.ts,dynamic-url-guard.ts,flight-recorder.ts}`（扩展 `StorageDriverType` 支持 `'ps-node'`、新增非敏感 `psNodeSpaceId`、补充 `getStorageDriverCapabilities('ps-node')` 与 `FlightRecorder` 脱敏 `pairingCode`/`bearer`）
  - `packages/sdk-adapter/src/{ps-node-signer.ts,types.ts,host-sdk-adapter.ts,mock-host-adapter.ts,index.ts}`（新增 `getPsNodeControllerIdentity` / `signPsNodeMessage`，Host 真实钱包走 `sr25519-substrate-bytes` `signBytes`，Dev/Mock 走原生 `ed25519`）
  - `packages/storage-drivers/src/{ps-node-protocol.ts,ps-node-client.ts,ps-node-session.ts,ps-node-driver.ts,storage-audit.ts,migration-planner.ts,local-kv-store.ts,index.ts}`（实现 OpenAPI 3.1 客户端、11 字段严格挑战验真、`4.5s` 离线报错 `VF-19`、仅内存 Bearer 会话 + `LocalKvStore` 纵深剥离、委托过期阻断写入但保留只读软警告 `VF-26`、`ps-node → R2` 迁移预检降级提示）
  - `apps/social-hub/src/{services/ps-node-ops.ts,services/content-reader.ts,services/migration-ui-ops.ts,services/hub-controller.ts,components/PsNodeSetupFields.tsx,components/StorageSetupWizard.tsx,components/StorageSovereigntyCard.tsx,components/MigrationPreflightModal.tsx,components/byos-presets.ts,i18n/locales/{zh-CN,en}/{errors.ts,storage.ts}}`（默认折叠在「高级自托管节点」抽屉内，不干扰 95% 普通用户 R2/Pinata 路径）
  - 新增测试：`packages/storage-drivers/test/v2-phase2d-ps-node.test.ts`（4 用例覆盖 `VAT-16`/`VAT-17`）、`apps/social-hub/test/v2-phase2d-ps-node-ui.test.tsx`（3 用例覆盖折叠 UI 与迁移降级提示）
- **本地与 Host 门禁：** `npm run verify:local` **88/88** 全绿（全部源码 `<= 297` 行、0 直接 SDK 导入、中英双语词典 100% 对齐）；`@parity/truapi-host@0.29.0` Rust-WASM Host E2E **4/4（6.6s）** 全绿；真实 `psnode 0.1.0` 二进制驱动联调 **4/4** 全绿。
- **残留局限（如实登记）：** 本轮 `V-08` 在本机 Linux 回环 `insecure_http = true` 下与真实 `psnode 0.1.0` 完成全协议验证；生产代码默认硬禁 `http://`，公网 HTTPS 反向代理真节点（含 Desktop/Android Host 弹窗 + `signRaw` 真手机签名）待用户自建公网 `ps-node` VPS 时补充实测。
- **`v2.0.0` 线上发布回执与 Desktop 真机巡检：** Bulletin Block `1823201`，Root CID `bafybeidbaqaka62bmsaq46iecv46mgunemm7enaui3eglnbfe45azzypue`（12 片全 GRANDPA 最终确认，P2P `2050ms`）；Asset Hub 主域 `dotversehub30.dot` Block `16273978`（tx `0xd002f614b6371244363712fb0184d220c602898102502bb52a7987d4e319b9ab`），`app.dotversehub30.dot` 原子更新 tx `0x8296d8fd3f67b3e8274f997366dda5b26898b6b434a2ea8d40fbfdefa07935ae`；`dotns` 独立回读主域与子域均为新 CID 且 `appVersion: [2, 0, 0]`，公开网关 `https://dotversehub30.dev-dot.li/` 返回 `HTTP/2 200`；Polkadot Desktop `0.1.4` 重载后自动拉取 `/assets/index-7QxC3io4.js`，`qa:patrol` 四页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常、`0` 控制台错误、`0` 网络错误、`FlightRecorder attached: true`（报告：`reports/desktop-qa-patrol-1795746334644.json`）。
