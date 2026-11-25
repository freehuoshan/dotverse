# V2.0 全存储能力矩阵、动态外域权限与跨存储迁移总设计

> **对应任务：** Phase 2A（`T-01`~`T-03`）、Phase 2C（`T-07`~`T-08`）、Phase 2D（`T-09`~`T-10`）
> **核心原则：** 用户在任何两种存储之间切换或迁移时，**系统必须在开始前算清兼容性、过程中可断点续传、失败时零数据损坏、完成后清晰交代旧存储残余状态**。

---

## 1. 全存储驱动能力矩阵（5+1 驱动统一契约）

所有存储后端均统一实现 `ExternalContentStorageDriver`（加可选能力声明 `capabilities: StorageDriverCapabilities`），前端 UI **严禁硬编码驱动分支**，而是读取 `driver.capabilities` 动态渲染提示与预检：

| 驱动 ID | 形态与目标人群 | 单文件上限 | 媒体直传 | 分片续传 | 远端删除清理 | 原地覆写编辑 | 离线可读性 | 认证与权限模式 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `trial` | **L1 零配置体验**（8KB 链上文本镜像） | **8 KB（硬封顶）** | ❌ 硬禁止 | ❌ | ❌ | 覆盖新 URI | 24/7（链上） | 无凭据，0 配置 |
| `r2` | **L2 主力全能存储**（1-Token 自动配 / S3 SigV4 / Worker / **自定义域名**） | **5 GiB**（S3 分片）/ 100 MB（旧 Worker） | ✅ 全格式 | ✅ S3 Multipart + Checkpoint | ✅ 真实 `DELETE` | ✅ 同桶同 key | 24/7 全球 CDN | 静态白名单（`*.r2.dev`）或动态授权（自定义域） |
| `ipfs` | **L2 去中心化长文/图文**（Pinata 单框 JWT） | 100 MB（Pinata 免费档建议 `<= 50 MB`） | ✅ 图片/小视频 | ❌（单次 FormData） | ✅ `unpin` | ❌（新 CID + unpin 旧 CID） | 24/7 IPFS 网关 | 静态白名单（`pinata.cloud`） |
| `gdrive` | **L2 免绑卡 15GB 免费**（Apps Script 桥接） | **15 MB（硬预检拦截）** | ✅ `<= 15 MB` | ❌ | ✅ 移入回收站（严格 `DotVerse/` 隔离） | ✅ 同脚本 `setContent` | 24/7 Google | 静态白名单（`script.google.com`） |
| `arweave` | **L2 永久归档**（Irys / Arweave 网关） | 按钱包余额 | ✅ | ❌ | ❌（永久不可删） | ❌（新 TxId） | 24/7 永存 | 静态白名单（`arweave.net`） |
| `ps-node` *(Phase 2D)* | **L3 极客/大V/NAS 自托管**（复用 `personal-space` Rust 单二进制） | **2 GiB+**（受节点 `limits.max_file_size`） | ✅ 全格式 + Range | ✅ 原生偏移续传 + `Idempotency-Key` | ✅ 撤回/GC 宽限清扫 | ✅ 修订版本 + ETag | ⚠️ 仅节点在线时 | **动态外域授权 + 手机挑战登录内存 Bearer** |

### 驱动能力声明接口（防止 UI 碎片化）
```ts
export interface StorageDriverCapabilities {
  readonly supportsMediaUpload: boolean;
  readonly maxSingleBlobBytes: number;
  readonly supportsResumableMultipart: boolean;
  readonly supportsRemoteDelete: boolean;
  readonly supportsInPlaceOverwrite: boolean;
  readonly requiresDynamicHostPermission: boolean;
  readonly supportsPaidSubscriptions?: boolean; // 为 ps-node / V3 预留
}
```

---

## 2. 动态外域权限申请状态机（`requestPermission(Remote)`）

借鉴 `personal-space` [host.ts](file:///Users/jon/.gemini/antigravity-cli/brain/974a946c-dc1e-4276-ad4e-c7348f5143e0/scratch/personal-space/apps/product/src/host.ts#L44-L53)，在 `packages/sdk-adapter` 新增 `ensureRemoteOriginPermission(originUrl: string)`：

### 2.1 URL 安全护栏（动态授权绝不等于放开危险地址！）
任何外部 URL 无论是否通过 `requestPermission`，都必须先通过 `validateDynamicExternalUrl(rawUrl, { allowInsecureHttp })` 硬校验：
1. 协议必须为 `https:`（仅本地开发测试且显式开启开关才允许 `http:`）；
2. **严禁**端口号（标准 HTTPS 443）、用户名/密码（`user:pass@host`）、非法主机名；
3. **严禁 SSRF 私网地址：** 硬阻断 `localhost`、`*.local`、`127.*`、`10.*`、`172.16-31.*`、`192.168.*`、`169.254.*`、`[::1]`、`0.0.0.0`；
4. **严禁** `javascript:`、`data:`、`blob:`、`file:`。

### 2.2 权限协商流程
```text
输入 URL ──▶ [1] 安全护栏校验（不通过直接 Err('UNAUTHORIZED_GATEWAY')）
              │
              ▼
            [2] 是否命中 14 条静态白名单？
              ├── 是 ──▶ 直接放行（0 弹窗，保持 v1.8.0 极速体验）
              └── 否 ──▶ [3] 本次会话已授权该 hostname？
                           ├── 是 ──▶ 直接放行
                           └── 否 ──▶ [4] 是否在 Polkadot Host 容器内？
                                        ├── 否（普通浏览器/Mock）──▶ 直接尝试 fetch（由浏览器 CORS 决定）
                                        └── 是 ──▶ 调用 requestPermission({ tag: 'Remote', value: { domains: [hostname] } })（60s 超时）
                                                     ├── true ──▶ 记入内存已授权表，放行
                                                     ├── false ──▶ 返回 Err('PERMISSION_DENIED_BY_USER')，UI 显示「重新授权域名」按钮
                                                     └── unavailable（老宿主无此 API）──▶ 记录 FlightRecorder，降级尝试 fetch 并提示用户
```

---

## 3. 5×5 全组合跨存储迁移规范（核心防踩坑设计！）

### 3.1 迁移前置预检（Pre-Flight Audit — **执行前必须跑，零半途崩坏**）
在点击「一键迁移到新存储」真正上传任何字节之前，新增纯函数 `planSpaceStorageMigration(manifest, localDocs, sourceReader, targetDriver)`，输出一份**可读迁移计划（`MigrationPlanV1`）**：

1. **逐项盘点清单：**
   * `alreadyOnTargetCount`：已在目标存储前缀下的条目（**断点续迁直接跳过**，不重复消耗流量/费用）；
   * `toMigrateJsonCount` & `toMigrateMediaList`（去重后的全部图片/封面/视频/附件及其字节大小）；
   * `externalLinksPreserved`：YouTube / Bilibili / 手动粘贴的 `drive.google.com/file/d/` 外链（**原样保留，绝不误下载重传**）；
   * `encryptedEnvelopesCount`：`circle` / `private` 密文信封（**以密文信封原样迁移，绝不解密转明文，也无需重新向所有圈子成员索要公钥**！）。
2. **硬阻塞检测（`blockers[]` — 存在阻塞项时禁止直接开跑，给出精准解决方案）：**
   * **目标容量/单文件超限：** 例如从 **R2（含 45 MB 视频）迁往 Google Drive（硬限 15 MB）** → 预检立即拦截，列出超限视频文件名与大小，提供 2 选 1：① 取消迁移换用 R2 / `ps-node`；② 勾选「跳过超限大视频（保留原 R2 链接继续可读，仅迁移其余内容）」。
   * **目标不支持媒体：** 例如尝试从 BYOS 迁回 `trial`（8KB）→ **硬禁止**（违反红线 1）。
   * **目标连通性未通过：** 迁移开始前必须先执行一次 `targetDriver.testConnection()` 探针（含写+公开读+清理验证，防止迁移完才发现目标桶未开公开读或 CORS 错配导致全站变 403！）。
   * **源存储不可达检测：** 对无法从本地缓存恢复正文且源存储返回 401/404/超时的条目，标红为 `unreachableSources[]`，由用户确认是「先修复旧源凭证」还是「跳过不可达条目继续迁移其余可恢复内容」（绝不悄悄丢弃条目）。

### 3.2 5×5 跨存储迁移行为对照表

| 源存储 ↘ \ 目标存储 ↗ | **R2（含自定义域）** | **Pinata IPFS** | **Google Drive** | **Arweave** | **`ps-node` (Phase 2D)** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Trial (8KB)** | 全量 JSON 迁入 R2 + 签发新清单 | 全量 JSON pin 至 IPFS | 全量 JSON 写入 `DotVerse/` | 全量 JSON 写入 Arweave | 登录会话后导入为已发布作品 |
| **R2-A → R2-B / 自定义域** | **全媒体 + JSON 搬运**（>20MB 走 S3 分片续传），旧桶文件保留不误删 | 全媒体 pin（>50MB 预警）+ JSON pin | **预检拦截 >15MB 视频**，允许选择保留原 R2 外链或放弃 | 全媒体 + JSON（提示不可删、按量计费） | 走 `ps-node` 分块续传（支持 2 GiB）+ 发布 |
| **Pinata IPFS** | 拉取网关 JSON + 媒体写入 R2（4.5s 超时重试 2 次） | 同驱动换网关/新 JWT（按新网关前缀重写 URI） | **预检拦截 >15MB 媒体** | 全量转存永久归档 | 拉取网关文件流写入 `ps-node` CAS |
| **Google Drive** | 拉取 `doGet` JSON + `lh3` 媒体写入 R2；**手动贴的 `drive.google.com/file/d/` 外链原样保留** | 拉取并 pin 至 IPFS；外链原样保留 | 换新 Apps Script URL（不传旧 script `existingUri`，全部新建） | 全量转存 | 拉取并写入 `ps-node` |
| **Arweave** | 拉取永久 JSON + 媒体写入 R2（加速读取，Arweave 原件永存） | 拉取并 pin | **预检拦截 >15MB** | 同驱动换网关 | 拉取并导入 `ps-node` |
| **`ps-node` *(2D)*** | 从 `ps-node` 公开/私有接口拉取全量修订与原件写入 R2（**提示：付费订阅动态鉴权将降级为公开或静态 E2EE**） | 同左（>50MB 预警） | **预检拦截 >15MB** + 鉴权降级提示 | 同左 | **节点 A → 节点 B 迁移**（保留原件哈希与 `spaceId`） |

### 3.3 迁移过程中的崩溃安全与事务边界（4 阶段不变量）
1. **阶段 1（零破坏搬运）：** 逐篇先传媒体（更新去重映射表 `oldUri -> newUri`）→ 改写正文 JSON 内全部媒体 URI（`attachments` / `mediaItems` / `videoUri` / `posterUri` / Markdown `![alt](uri)` / `mediaPreviewUri`）→ 上传新 JSON 至目标存储 → **每成功 1 篇立即持久化迁移进度检查点（不改旧清单，也不删旧存储）**。
2. **阶段 2（原子清单提交）：** 全部目标条目迁移成功后，一次性计算新 `manifestSeq = prev + 1`、`stateDigest` 并签发新 `SpaceManifest` 上传至目标存储，确认上传成功后再原子更新本机 `acct:<ss58>:manifest`。
3. **阶段 3（待同步上链提示）：** 记录 `pendingChainSync`（`pendingCount += 1`），提醒用户点击吸顶 `PendingSyncBar` 签名更新链上唯一的 `<200B` `manifestUri` 指针。**在链上指针确认更新之前，严禁自动删除旧存储的任何文件！**（否则发现广场和访客在同步前会全部 404！）
4. **阶段 4（旧存储清理指引）：** 链上同步完成后，清晰告知用户「全部内容已安全迁至新存储，旧存储（`<oldHost>`）的历史副本保留作安全备份，您可随时自行清理旧桶」。

---

## 4. 1 MiB 流式增量哈希与断点续传状态机

针对 `> 4 MiB` 的大视频与大附件，重构 `packages/storage-drivers/src/resumable-upload.ts`：

1. **零卡顿流式哈希 (`streamSha256Blob`)：**
   * 以 `1 MiB`（`1048576` 字节）切片循环读取 `blob.slice(offset, offset + 1MiB).arrayBuffer()`，使用 `@noble/hashes/sha2` 增量更新；
   * 每片之间 `await new Promise(r => setTimeout(r, 0))` 让出浏览器主线程，并实时回报 `phase: 'hashing'` 百分比进度与响应 `AbortSignal`。
2. **断点检查点 (`UploadCheckpointV1`)：**
   * 键：`acct:<ss58>:upload-cp:<sha256(driverPrefix + fileHash + fileSize)>`（按账户 + 目标桶 + 文件内容哈希 + 大小四重隔离，换账号或换同名不同内容文件绝不串台！）。
   * 仅存：`uploadId`、已完成分片数组 `[{ partNumber, etag }]`、`partSize`、`createdAt`（24h 过期自动失效）。
3. **异常恢复策略：**
   * 单片网络超时或代理 `502`/`503`/`504` → 指数退避重试最多 3 次（每次重新查已传分片/偏移，绝不瞎重传已成功分片）；
   * 用户点击「暂停」→ 保留 checkpoint 与远端 Multipart Upload，不调用 abort；
   * 用户点击「取消/放弃」→ 调用 S3 `AbortMultipartUpload`（或 `ps-node` `DELETE /v1/uploads/{id}`）释放云端未合并碎片计费，并删除本地 checkpoint！
