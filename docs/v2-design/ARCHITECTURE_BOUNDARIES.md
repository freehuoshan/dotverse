# V2.0 防碎片化架构边界与模块落位蓝图（ARCHITECTURE_BOUNDARIES）

> **目的：** 明确规定 V2.0 每一项能力该落在 Monorepo 的哪一个包、哪一个文件、遵循哪一个公共接口，**彻底杜绝多 Agent 接力开发时出现代码散落、重复造轮子、越层导入、UI 硬编码驱动分支或单文件失控膨胀（>300 行）**。

---

## 1. 严守单向依赖 DAG（严禁越层与循环依赖）

```text
packages/shared-types        [纯类型 · JCS 规范化 · stateDigest · URL 安全护栏 · Result<T,E> · FlightRecorder]
        ▲                    (零外部副作用：严禁 window / fetch / localStorage / @parity/*)
        │
packages/sdk-adapter         [@parity/product-sdk* 唯一入口 · ensureRemoteOriginPermission · ed25519/sr25519 真验签]
        ▲                    (支持 Host 真容器 + MockHostAdapter 双模式)
        │
packages/storage-drivers     [统一存储契约 · R2/IPFS/GDrive/Arweave/ps-node · 流式哈希与断点续传 · 5×5 迁移预检与执行]
        ▲                    (所有 HTTP 必须走统一安全护栏 + 动态权限协商 + AbortSignal 超时)
        │
apps/social-hub              [唯一前端应用 dotversehub30.dot · 只读 driver.capabilities 驱动 UI · 中英双语 i18n]
                             (硬禁直接导入 @parity/product-sdk*，硬禁在 React 组件写裸 fetch())
```

---

## 2. V2.0 精确文件落位白名单（按 Phase 规划，拒绝碎片化）

任何接手 Agent **只允许按本清单定位新增/修改文件**；如确需额外拆分（例如为遵守 300 行上限），必须同步更新本表并在 `IMPLEMENTATION_LOG.md` 说明原因。

### Phase 2A：动态外域权限 + 大视频流式哈希与断点续传（`T-01` ~ `T-03`）
| 包 | 文件路径 | 类型 | 单一职责 | 行数预算 |
| :--- | :--- | :--- | :--- | :--- |
| `shared-types` | `src/dynamic-url-guard.ts` | 新增 | `validateDynamicExternalUrl()`（禁 HTTP/私网 SSRF/端口/凭据/危险协议）与 `StorageDriverCapabilities` | `<= 160` |
| `shared-types` | `src/result.ts`、`src/schemas.ts`、`src/index.ts` | 修改 | 新增错误码 `PERMISSION_DENIED_BY_USER`、`VERSION_CONFLICT`、`MIGRATION_BLOCKED`；导出新类型 | `<= 280` |
| `sdk-adapter` | `src/host-remote-permission.ts` | 新增 | `ensureRemoteOriginPermission()`（封装 `requestPermission({ tag: 'Remote' })` + 会话缓存 + 60s 超时 + Mock 支持） | `<= 150` |
| `sdk-adapter` | `src/types.ts`、`src/host-sdk-adapter.ts`、`src/mock-host-adapter.ts` | 修改 | 在 `PolkadotProductAdapter` 接口暴露 `ensureRemoteOrigin(url)` | `<= 295` |
| `storage-drivers` | `src/resumable-upload.ts` | 新增 | `streamSha256Blob()`（1 MiB 切片增量哈希让出主线程）+ `UploadCheckpointStore`（`acct:<ss58>:upload-cp:*`） | `<= 240` |
| `storage-drivers` | `src/r2-s3-multipart.ts`、`src/whitelisted-drivers.ts` | 修改 | S3 分片接入流式切片读取（不再整文件 `arrayBuffer()`）、断点续传、取消时调用 `AbortMultipartUpload` | `<= 295` |
| `apps/social-hub` | `src/components/VideoPostForm.tsx`、`R2SetupFields.tsx`、`DiscoveryPlazaPanel.tsx` | 修改 | 暴露自定义域名输入、上传暂停/继续/取消按钮、发现广场非白名单域“点击授权加载”占位卡 | `<= 295` |

### Phase 2B：RFC 8785 规范化真验签 + `stateDigest` + 跨设备冲突检测 + 独立离线校验器（`T-04` ~ `T-06`）
| 包 | 文件路径 | 类型 | 单一职责 | 行数预算 |
| :--- | :--- | :--- | :--- | :--- |
| `shared-types` | `src/canonical-json.ts` | 新增 | `canonicalizeJson()`（RFC 8785 受限子集）与 `computeManifestStateDigestInput()` | `<= 140` |
| `shared-types` | `src/schemas.ts`、`src/m3-validators.ts` | 修改 | 为 `SpaceManifestV1` 增加可选 `manifestSeq` / `stateDigest` / `signatureSpec` / `signerPublicKey` / `recoveryPublicKey` | `<= 280` |
| `sdk-adapter` | `src/manifest-crypto.ts` | 新增 | `signManifestV2()`、`verifyManifestV2()`（`ed25519` / `<Bytes>` `sr25519` 真验签 + `legacy-v1` 兼容分级） | `<= 200` |
| `storage-drivers` | `src/manifest-conflict.ts` | 新增 | `detectRemoteManifestConflict()`、`recordKnownManifestSeq()`（防回滚 + 跨设备合并/覆盖决策） | `<= 180` |
| `storage-drivers` | `src/local-first-engine.ts` | 修改 | 接入 `manifestSeq` 单调递增、`stateDigest` 自动填充与远端冲突预检 | `<= 295` |
| `scripts/` | `scripts/verify-backup.mjs` | 新增 | 独立离线备份验证 CLI（校验结构 + `stateDigest` + v2 密码学验签 + 逐篇 SHA-256） | `<= 220` |

### Phase 2C：5×5 跨存储迁移预检矩阵与混沌门禁（`T-07` ~ `T-08`）
| 包 | 文件路径 | 类型 | 单一职责 | 行数预算 |
| :--- | :--- | :--- | :--- | :--- |
| `storage-drivers` | `src/migration-planner.ts` | 新增 | `planSpaceStorageMigration()`：输出 `MigrationPlanV1`（已迁移跳过、媒体清点、外链保留、密文透传、超限/不可达阻塞器） | `<= 240` |
| `storage-drivers` | `src/byos-migration.ts` | 修改 | 按 `MigrationPlanV1` 执行迁移（支持「跳过超限大视频保留原链」策略 + 每篇断点落盘 + 强制目标探针） | `<= 295` |
| `apps/social-hub` | `src/components/MigrationPreflightModal.tsx` | 新增 | 展示迁移预检报告、超限/不可达策略勾选、逐篇进度条与链上同步提醒 | `<= 240` |
| `storage-drivers` | `test/v2-migration-matrix-chaos.test.ts` | 新增 | 覆盖 5×5 迁移矩阵、中断续迁、15MB 拦截、多设备冲突与 60 步随机状态机探索 | 测试不限 |

### Phase 2D：可选高级驱动 `ps-node`（复用 `personal-space` Rust 节点）（`T-09` ~ `T-10`）
| 包 | 文件路径 | 类型 | 单一职责 | 行数预算 |
| :--- | :--- | :--- | :--- | :--- |
| `storage-drivers` | `src/ps-node-client.ts` | 新增 | 对接 `ps-node` OpenAPI 3.1（`/v1/node`、挑战登录、内存 Bearer、分块上传、发布、撤回、公开目录读取） | `<= 260` |
| `storage-drivers` | `src/ps-node-driver.ts` | 新增 | 将 `ps-node` 包装为标准 `ExternalContentStorageDriver`（`capabilities.maxSingleBlobBytes` 动态取自 `/v1/node`） | `<= 250` |
| `apps/social-hub` | `src/components/PsNodeSetupFields.tsx` | 新增 | 折叠在「高级自托管节点」中的节点地址输入、配对/挑战登录、委托到期提醒 UI | `<= 220` |

---

## 3. 防止代码腐化的 5 条强制工程护栏

1. **禁止 UI 散落 `if (driverType === ...)` 业务判断：** 按钮禁用、单文件上限提示、是否显示「断点续传/自定义域/迁移拦截」全部由 `driver.capabilities` 与 `MigrationPlanV1` 统一驱动。
2. **所有新增错误码必须「三处同步」：**
   * `packages/shared-types/src/result.ts`（`ErrorCode` 联合类型）
   * `apps/social-hub/src/i18n/locales/zh-CN/errors.ts` & `en/errors.ts`（编译期双语键 100% 对齐）
   * `apps/social-hub/src/i18n/error-formatter.ts`（结构化 `i18nKey` 映射）
3. **所有新增 I/O 操作必须接入 `FlightRecorder` 且严禁泄露凭据：**
   * `authorizationToken`、`r2SecretAccessKey`、`bearerToken`、`pairingCode`、`signature` 原始秘密绝不可进入日志或 `LocalKvStore` 的非隔离区；
   * `ps-node` 的会话 Bearer Token **仅存内存（页面刷新后重新挑战登录）**，严格沿用 `personal-space` 安全边界。
4. **单文件 `<= 300` 行硬门禁：** 每次 Commit 前必须通过全仓自动扫描（`packages/*/src`、`apps/*/src`、`workers/`、`scripts/`），超 1 行都不允许提交。
5. **每阶段必须对应独立原子 Git Commit + 验收留痕：** 严禁把 2A/2B/2C 混成一个巨型提交；每完成一个 `T-*` 任务必须立即在 [IMPLEMENTATION_LOG.md](./IMPLEMENTATION_LOG.md) 追加实测结果。
