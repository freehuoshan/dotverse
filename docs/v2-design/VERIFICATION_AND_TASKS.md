# V2.0 待实测前提、验收测试矩阵与分阶段实施任务书（VERIFICATION_AND_TASKS）

> **核心纪律：**
> 1. **先实测前提，再写业务代码：** 涉及 Polkadot 宿主行为的任务，必须先在真机（Desktop / Android）跑通对应的 `V-*` 前置验证并记录到 [IMPLEMENTATION_LOG.md](./IMPLEMENTATION_LOG.md)。
> 2. **只有跑通对应 `VAT-*` 并留存证据，才算完成：** 严禁用“构建通过”替代“验收通过”。

---

## 1. 宿主与外部平台待实测前提（`V-01` ~ `V-08`）

| ID | 待实测行为 | 阻塞任务 | 若不成立时的预案（绝不伪造成功） |
| :--- | :--- | :--- | :--- |
| `V-01` | 在 DotVerse (`dotversehub30.dot`) 真实 Polkadot Desktop (`0.1.4-rc.3`) 中调用 `requestPermission({ tag: 'Remote', value: { domains: [customHost] } })` 是否弹窗、用户同意/拒绝的真实返回值与超时行为 | `T-01` | 若老版本 Desktop 返回 `unavailable`，记录宿主版本并降级提示「当前宿主仅支持默认 14 条白名单域名，请升级 Polkadot Desktop」 |
| `V-02` | 同上，在 USB 连接的真实 Android Polkadot App (`io.pcf.polkadotapp.dev`) 上验证 `requestPermission(Remote)` 弹窗与持久性 | `T-01` | 若移动端不支持动态域，仅在桌面端/Web 放开自定义域，移动端清晰标明限制 |
| `V-03` | 在真实 Polkadot Desktop 中，使用 `1 MiB` 切片 `streamSha256Blob` + S3 `20 MiB` 分片上传 `>= 50 MiB` 真实视频至 R2，测量主线程帧率、内存峰值与暂停/重选续传行为 | `T-02`、`T-03` | 若 Desktop WebView 单次分片 `20 MiB` 触发 Electron 10s 超时，将 S3 分片大小动态下调至 `8 MiB`（S3 最小允许 `5 MiB`） |
| `V-04` | 当用户取消 S3 分片上传时，真实 Cloudflare R2 是否正确接受 SigV4 签名的 `DELETE ?uploadId=...` (`AbortMultipartUpload`) 并返回 `204` | `T-03` | 确认 `r2-s3-sigv4.ts` canonical query 编码与 `CORS AllowedMethods` 含 `DELETE` |
| `V-05` | 在真实 Polkadot Desktop 下，Host `deriveEntropy` 派生的 `ed25519` 签名与 `sr25519` (`signRaw`) 签名由纯 JS 验签库（`@noble/curves` / `@scure/sr25519`）交叉验签的耗时与包体积影响 | `T-05` | 若 `@scure/sr25519` 增大首屏 bundle 超过 80KB，采用按需动态 `import()` 懒加载验签模块 |
| `V-06` | 真实 Cloudflare R2 自定义域名（如绑定在自有域名上的 R2 Bucket）在设置 `ExposeHeaders: ["ETag"]` 后，能否在 Polkadot Desktop 内正常完成 S3 上传与自定义域公开读取 | `T-01`、`T-03` | 更新 `ByosTemplateDrawer` 自定义域名 CORS 排障说明 |
| `V-07` | 发现广场在存在非白名单自定义域名空间时，延迟授权占位卡能否保证首页 0 弹窗、0 网络报错、点击单个卡片仅弹 1 次授权 | `T-01` | 强制发现广场批量拉取阶段过滤非静态白名单域，绝不在 `useEffect` 中触发权限弹窗 |
| `V-08` | DotVerse 前端直接连接独立运行的真实 `ps-node` HTTPS 实例（由 `personal-space` 构建），完成认领/挑战登录/上传/发布/验签阅读 *(Phase 2D 前置)* | `T-09` | 若 `ps-node` OpenAPI 版本变动，锁定受支持的 `protocol_versions: [1]` 并明确报错 |

---

## 2. 验收测试矩阵（`VAT-01` ~ `VAT-18`）

**测试类型说明：** `U` = 单元测试、`C` = 混沌/状态机测试、`X` = 跨工具/固定向量互通、`E` = Playwright 真实 Rust-WASM Host E2E、`H` = 本机真实 Polkadot Desktop / Android 真机巡检（`npm run qa:patrol`）。

| ID | 验收标准（Pass Criteria） | 覆盖故障 | 类型 |
| :--- | :--- | :--- | :--- |
| `VAT-01` | `validateDynamicExternalUrl` 拒绝 `http://`（生产）、`127.0.0.1`、`192.168.*`、`10.*`、`[::1]`、带端口、带凭据、`javascript:`、`data:`；放行标准 `https://` 合法域名 | `VF-16` | `U` |
| `VAT-02` | 动态外域权限：静态 14 条白名单 0 弹窗直通；非白名单域首次触发 `requestPermission`，同意后会话内缓存不再重弹，拒绝后返回 `PERMISSION_DENIED_BY_USER` 并展示重试 UI；发现广场批量加载 0 弹窗 | `VF-15`, `VF-17`, `VF-18` | `U`, `E`, `H` |
| `VAT-03` | 自定义域名存储连通性探针：正常配置通过写→读→清理闭环；缺 `ExposeHeaders: ["ETag"]` 或未开公开读时返回精准双语排障提示 | `VF-07` | `U`, `H` |
| `VAT-04` | `streamSha256Blob` 对 25 MiB Blob 分片计算出的 SHA-256 与整块计算 100% 一致，过程实时上报进度且响应 `AbortSignal` 立即中止 | `VF-10` | `U` |
| `VAT-05` | 断点续传：R2 S3 分片传到第 2/4 片人为中断（模拟 `502`/刷新），重选同一文件自动跳过前 2 片续传完成；改文件 1 字节重选同名文件自动重置不拼脏包；点击取消触发 `AbortMultipartUpload` 并清 checkpoint；切换账号隔离 checkpoint | `VF-11`~`VF-14` | `U`, `C` |
| `VAT-06` | JCS 固定测试向量 100% 通过；v1.8.0 无 `signatureSpec` 历史清单按 `legacy-v1` 正常可读不报错；首次新保存平滑升级为 `v2` 并展示已验签徽章 | `VF-20` | `U`, `X` |
| `VAT-07` | 篡改清单任意字段、删去 1 条、偷改 `visibility` 均触发 `stateDigest`/验签拒绝；`remote.manifestSeq < localKnownSeq` 触发 `rollback-detected` 警告；时钟回拨到 2020 年不导致版本号倒退 | `VF-21`, `VF-25` | `U`, `C` |
| `VAT-08` | 跨设备冲突：模拟设备 B 先写入 `manifestSeq = 5`，设备 A（本地 `seq = 4`）尝试保存时被拦截并成功演示「合并拉取后再保存」与「强制覆盖」；`node scripts/verify-backup.mjs` 通过合法备份并精准拒绝篡改 1 字节的备份 | `VF-22`, `VF-23` | `U`, `X` |
| `VAT-09` | 切存储未迁移直接编辑/删除旧内容：编辑写入新桶不报错、删除先传新清单再删本地且对旧桶返回 `legacySkippedCount`、跨类型共享封面零误删 | `VF-01`, `VF-02`, `VF-06` | `C` |
| `VAT-10` | 迁移全流程与断点续迁：5 篇含图文/视频/加密信封内容迁移中途第 3 篇断网，重跑跳过前 2 篇续迁完成；取消最后链上签名绝不删除旧桶；`circle`/`private` 密文原样透传 | `VF-03`, `VF-05`, `VF-09` | `C` |
| `VAT-11` | 迁移前置预检矩阵：R2(含 45MB 视频) → GDrive(限 15MB) 0ms 拦截，选「保留原视频外链」仅迁其余条目成功；旧源 401/404 时本地有缓存照常迁出、真不可达明确列出供用户确认 | `VF-04`, `VF-08` | `U`, `C` |
| `VAT-12` | 60 步确定性随机状态机（混合多账号切换 + 切存储 + 迁移中断 + 冲突 + 备份恢复）全程零异常、零数据丢失、零跨账号串读 | `VF-24` | `C` |
| `VAT-13` | 全仓源码单文件 `<= 300` 行、`apps/social-hub/src` 零直接 `@parity/product-sdk*` 导入、`zh-CN` / `en` 词典键 100% 对齐、`npm run verify:local` 全绿 | 全域架构红线 | `U` |
| `VAT-14` | `FlightRecorder` 脱敏扫描：运行全套测试后，诊断快照与控制台日志零明文 Token / Secret / Bearer / PairingCode | 安全红线 | `U`, `H` |
| `VAT-15` | 升级版 `npm run qa:patrol` 在本机真实 Polkadot Desktop 跑通全部 4 页签 + 新增自定义域/迁移预检/验签徽章检查，`0` 异常、`0` console.error、`0` 网络错误、`0px` 溢出 | 全域真机回归 | `H` |
| `VAT-16` | *(Phase 2D)* DotVerse 接入真实 `ps-node`：节点离线 4.5s 明确提示不卡死；在线完成挑战登录（令牌仅存内存）、发长文/大视频与公开验签阅读 | `VF-19` | `U`, `H` |
| `VAT-17` | *(Phase 2D)* `ps-node` 委托到期时读者端带警告可读、作者端禁止写入并引导续期；`ps-node ↔ R2` 双向迁移预检准确提示鉴权降级 | `VF-26` | `U`, `C` |
| `VAT-18` | 每次发布到 `dotversehub30.dot` 递增 `appVersion`，核验 Bulletin Block、Asset Hub `contenthash`、P2P retrieval 与真机新 JS bundle 哈希一致 | 单域名发布纪律 | `H` |

---

## 3. 分阶段原子实施任务书（`T-01` ~ `T-10`）

每个任务完成后必须**单独跑门禁 + 原子 Git Commit + 更新 [IMPLEMENTATION_LOG.md](./IMPLEMENTATION_LOG.md)**，严禁跨任务混改：

### Phase 2A：动态外域权限 + 大视频流式哈希与断点续传（目标：`v1.9.0`）
* **`T-01`（外域护栏与动态权限）：** 实现 `dynamic-url-guard.ts` + `host-remote-permission.ts` + 发现广场非白名单域占位卡 + `V-01`/`V-02`/`V-07` 真机验证 → 通过 `VAT-01`, `VAT-02`, `VAT-03`。
* **`T-02`（1 MiB 流式增量哈希）：** 实现 `streamSha256Blob` 替换视频/大附件上传前整文件内存读取，支持进度回调与 `AbortSignal` → 通过 `VAT-04`。
* **`T-03`（R2 S3 断点续传与取消清理）：** 实现 `UploadCheckpointStore`、分片重试恢复、取消调用 `AbortMultipartUpload`、`VideoPostForm` 暂停/继续/取消按钮 + `V-03`/`V-04`/`V-06` 真机验证 → 通过 `VAT-05`。

### Phase 2B：协议级 JCS 规范化真验签 + 跨设备冲突保护 + 独立校验器（目标：`v1.10.0`）
* **`T-04`（JCS 规范化与固定测试向量）：** 在 `packages/shared-types` 实现 `canonical-json.ts`、`stateDigest`、`SpaceManifestV1` 可选 v2 字段及 8 组固定测试向量 → 通过 `VAT-06`（向量部分）。
* **`T-05`（双算法真验签与平滑升级）：** 实现 `manifest-crypto.ts`（`ed25519` / `sr25519` 真验签 + `legacy-v1` 兼容）与 `V-05` 耗时/体积实测，并在 UI 区分 v2 实心验签徽章与旧版兼容提示 → 通过 `VAT-06`, `VAT-07`。
* **`T-06`（跨设备版本冲突检测 + 离线备份校验 CLI）：** 实现 `manifest-conflict.ts`（拉取合并/强制覆盖决策）与 `scripts/verify-backup.mjs` → 通过 `VAT-08`。

### Phase 2C：5×5 跨存储迁移预检与产品化混沌门禁（目标：`v1.11.0`）
* **`T-07`（迁移预检引擎与弹窗 UI）：** 实现 `migration-planner.ts`、`MigrationPreflightModal.tsx`（显示媒体总数、跳过数、外链保留、超限/不可达阻塞器与策略选择）与迁移每篇断点落盘 → 通过 `VAT-09`, `VAT-10`, `VAT-11`。
* **`T-08`（60 步多存储/多账号状态机混沌测试 + `qa:patrol` 升级）：** 编写 `v2-migration-matrix-chaos.test.ts` 并升级 `scripts/desktop-qa-patrol.mjs`，跑通全部 `VAT-12`~`VAT-15` 与 `VAT-18`。

### Phase 2D（按需启动）：可选高级存储驱动 `ps-node`（目标：`v2.0.0`）
* **`T-09`（`ps-node` OpenAPI 客户端与标准驱动封装）：** 先完成 `V-08` 真节点联调，再实现 `ps-node-client.ts` 与 `ps-node-driver.ts`（含 `StorageDriverCapabilities`、内存 Bearer 会话、委托过期降级与 `ps-node ↔ R2` 迁移支持）→ 通过 `VAT-16`, `VAT-17`。
* **`T-10`（高级自托管节点折叠入口 UI + 全链路验收上线）：** 实现 `PsNodeSetupFields.tsx`（折叠在「存储主权 → 高级自托管节点」，绝不打扰 95% 普通用户主路径），完成真机验收并发布 `v2.0.0` → 通过 `VAT-15`~`VAT-18`。
