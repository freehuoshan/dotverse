# DotVerse V2.0 实现记录与真机验收台账（IMPLEMENTATION_LOG）

> **交接铁律：** 本文件是 V2.0 实施过程中的**唯一实测真相台账**。任何 Agent 每完成一轮前置实测（`V-*`）或实施任务（`T-*`），**必须**按底部标准模板如实追加一条记录，明确区分「本地自动测试」与「真机宿主实测」，严禁跳过失败或隐瞒局限。

---

## 1. 当前进度总览（Baseline: `v1.8.0` @ `7538836` → Live `v1.9.0`）

| 阶段 | 状态 | 任务进度 | 对应目标版本 | 阻塞项 / 备注 |
| :--- | :--- | :--- | :--- | :--- |
| **V2-D 详细设计评审** | ✅ **用户已接受** | 7/7 设计文档完稿，ADR-006~010 拍板 | — | 2026-11-25 确认接受，进入分阶段实施 |
| **Phase 2A**（动态外域权限 + 流式大视频续传） | ✅ **已推链上线 `v1.9.0`** | `T-01` ✅ / `T-02` ✅ / `T-03` ✅ | `v1.9.0` | 本地 `VAT-01`/`02`/`04`/`05` + Desktop `qa:patrol` 全绿；交互式真机项 `V-01`~`V-04`/`V-06` 待人工触发验证 |
| **Phase 2B**（JCS 真验签 + 冲突保护 + 离线校验） | ✅ **已推链上线 `v1.9.0`** | `T-04` ✅ / `T-05` ✅ / `T-06` ✅ | `v1.9.0`（合并发布） | `VAT-06`/`07`/`08` 全绿（含 `scripts/verify-backup.mjs` 实跑）；`V-05` 实测 gzip 增量 `~29 KB < 80 KB` 预算 |
| **Phase 2C**（5×5 迁移预检 + 混沌门禁） | ✅ **已推链上线 `v1.9.0`** | `T-07` ✅ / `T-08` ✅ | `v1.9.0`（合并发布） | `VAT-09`~`VAT-15` & `VAT-18` 全绿（含 60 步混沌门禁与真机 Desktop 巡检） |
| **Phase 2D**（可选 `ps-node` 自托管节点驱动） | ⚪ 未开始（按需） | `T-09` ⬜ / `T-10` ⬜ | `v2.0.0` | 前置实测：`V-08`（复用 `freehuoshan/personal-space` 二进制） |

---

## 2. 宿主前提实测登记表（`V-01` ~ `V-08`）

| ID | 状态 | 实测日期 | 宿主与版本 | 实测结论与局限 |
| :--- | :--- | :--- | :--- | :--- |
| `V-01` | ⚪ 待交互实测 | — | — | Desktop `requestPermission(Remote)` 真实弹窗需用户手工配置一个非白名单自定义域名触发，本轮未自动修改用户真实 R2 凭据 |
| `V-02` | ⚪ 待真机实测 | — | — | 本轮无 USB 连接的 Android 设备；待 Android 接入后复验 |
| `V-03` | ⚪ 待真桶实测 | — | — | 25 MiB 流式哈希 + 分片断点续传已通过本地协议全量单测；本轮未向用户真实 R2 桶上传 50+ MiB 脏测试视频 |
| `V-04` | ⚪ 待真桶实测 | — | — | `AbortMultipartUpload` SigV4 签名与 204 解析已通过本地 mock S3 测试；待实桶取消视频上传时记录真实响应 |
| `V-05` | 🟡 部分已实测 | 2026-11-25 | Polkadot Desktop Dev `0.1.4-rc.3` | 线上构建 `index-lb7oY78R.js` 实测 gzip `420.05 kB`（较 `v1.8.0` 仅增加 **~29 KB**，远低于 `80 KB` 预算，无需懒加载）；纯 JS Ed25519/SR25519 单测验签 `< 5ms`，真机 `deriveEntropy` 首次发布 v2 实测耗时待下次真机发帖补充 |
| `V-06` | ⚪ 待真桶实测 | — | — | 当前用户真实 R2 使用标准 `*.r2.dev` 静态白名单域，未绑定自定义域名；待配置自定义域时验证 |
| `V-07` | 🟡 部分已实测 | 2026-11-25 | Polkadot Desktop Dev `0.1.4-rc.3` | 真机打开 `polkadot://app.dotversehub30.dot/` 发现广场 `0` 弹窗、`0` 异常、`0` 网络错误；因当前链上活跃空间均为白名单域，非白名单域延迟授权占位卡由 `v2-phase2a-discover-origin.test.ts` 自动化覆盖 |
| `V-08` | ⚪ 待实测 | — | — | Phase 2D 前置：DotVerse 直连真实 `ps-node` HTTPS 节点联调 |

---

## 3. 验收测试通过登记表（`VAT-01` ~ `VAT-18`）

| ID | 状态 | 最近验证日期 | 验证类型 | 对应 Git Commit / 报告路径 |
| :--- | :--- | :--- | :--- | :--- |
| `VAT-01` | ✅ 通过 | 2026-11-25 | `U` | `1991b9c` / `packages/storage-drivers/test/v2-phase2a-resumable-and-origin.test.ts` |
| `VAT-02` | 🟡 自动通过（真实弹窗待 `V-01`/`V-02`） | 2026-11-25 | `U` | `9d4962e` / `apps/social-hub/test/v2-phase2a-discover-origin.test.ts` |
| `VAT-03` | 🟡 自动通过（自定义域实桶待 `V-06`） | 2026-11-25 | `U` | `5da2b91` / `packages/storage-drivers/test/v2-phase2a-resumable-and-origin.test.ts` |
| `VAT-04` | ✅ 通过 | 2026-11-25 | `U` | `5da2b91` / `packages/storage-drivers/test/v2-phase2a-resumable-and-origin.test.ts` |
| `VAT-05` | ✅ 自动通过（真桶 50MiB 待 `V-03`/`V-04`） | 2026-11-25 | `U`, `C` | `5da2b91` / `packages/storage-drivers/test/v2-phase2a-resumable-and-origin.test.ts` |
| `VAT-06` | ✅ 通过 | 2026-11-25 | `U`, `X` | `c0115d6` / `packages/sdk-adapter/test/v2-phase2b-crypto-and-vectors.test.ts` |
| `VAT-07` | ✅ 通过 | 2026-11-25 | `U`, `C` | `c0115d6`, `aa14ca4` / `v2-phase2b-crypto-and-vectors.test.ts` & `v2-phase2bc-conflict-migration-chaos.test.ts` |
| `VAT-08` | ✅ 通过 | 2026-11-25 | `U`, `X` | `aa14ca4` / `scripts/verify-backup.mjs` + `v2-phase2bc-conflict-migration-chaos.test.ts` |
| `VAT-09` | ✅ 通过 | 2026-11-25 | `C` | `aa14ca4` / `v2-phase2bc-conflict-migration-chaos.test.ts` + `chaos-sovereignty.test.ts` |
| `VAT-10` | ✅ 通过 | 2026-11-25 | `C` | `aa14ca4` / `v2-phase2bc-conflict-migration-chaos.test.ts` |
| `VAT-11` | ✅ 通过 | 2026-11-25 | `U`, `C` | `aa14ca4`, `1763cc5` / `migration-planner.ts` + `v2-phase2bc-conflict-migration-chaos.test.ts` |
| `VAT-12` | ✅ 通过 | 2026-11-25 | `C` | `aa14ca4` / 60 步多账号多存储状态机混沌验收 |
| `VAT-13` | ✅ 通过 | 2026-11-25 | `U` | `1763cc5` / `78/78` 全绿 + `<= 300` 行 + SDK 边界 + 双语词典键对齐 |
| `VAT-14` | ✅ 通过 | 2026-11-25 | `U`, `H` | `reports/desktop-qa-patrol-1795610451335.json`（`FlightRecorder` 脱敏快照零明文凭据） |
| `VAT-15` | ✅ 通过 | 2026-11-25 | `H` | `reports/desktop-qa-patrol-1795610451335.json`（4 页签 `0px` 溢出、5 项交互全 `OK`、`0` 异常/报错/断网） |
| `VAT-16` | ⚪ Phase 2D 未开始 | — | `U`, `H` | 按需实施 `T-09`~`T-10` |
| `VAT-17` | ⚪ Phase 2D 未开始 | — | `U`, `C` | 按需实施 `T-09`~`T-10` |
| `VAT-18` | ✅ 通过 | 2026-11-25 | `H` | `dotversehub30.dot` `v1.9.0`（CID `bafybeic77eknydfaqaddmrzoeppoijfpg7ysgq2qsq5bn5tolts6vfldky`，真机加载 `/assets/index-lb7oY78R.js`） |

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
