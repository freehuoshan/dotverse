# DotVerse V2.0 详细设计入口与防漂移宪章（Progressive Sovereignty）

> **状态：** `ADR-006` ~ `ADR-010` 已于 **2026-11-25 经用户评审确认接受**，现按 [VERIFICATION_AND_TASKS.md](./VERIFICATION_AND_TASKS.md) 分阶段实施（Phase 2A → 2B → 2C → 2D），每轮实测证据登记于 [IMPLEMENTATION_LOG.md](./IMPLEMENTATION_LOG.md)。
> **制定日期：** 2026-11-25
> **基线版本：** DotVerse `v1.8.0`（`dotversehub30.dot`，CID `bafybeicpapaseph36fvp46wyeg2fjfc2mv2zob62ibgf6bxb3g366unboi`，25/25 功能全量闭环，68/68 测试全绿）
> **架构定位：** 以 **DotVerse 为主干、产品层与 Polkadot 网络层**，建立「渐进式主权阶梯（L1 8KB 体验 → L2 1-Token R2/Pinata/GDrive/自定义域 → L3 可选 `ps-node` 自托管 Rust 节点）」，并精准吸收 `personal-space` 的协议严谨性、动态外域权限与大文件续传可靠性。

---

## 1. 文档体系与单一真源关系（Single Source of Truth）

任何新会话或不同 Agent 参与 V2 实施前，**必须先读完本目录文档并遵守以下权威层级**（冲突时按本表裁决，禁止口头猜测或私自发明新字段）：

| 文档 | 核心职责 | 权威范围 |
| :--- | :--- | :--- |
| [README.md](./README.md)（本文件） | V2 目标、非目标、证据分级、待评审 ADR 决策 | 方向与范围裁决 |
| [PROTOCOL_AND_IDENTITY.md](./PROTOCOL_AND_IDENTITY.md) | JCS 规范化、`SpaceManifest` v2 兼容验签、`stateDigest`、多设备冲突检测、离线校验工具 | 字节级签名与兼容规则 |
| [STORAGE_MATRIX_AND_MIGRATION.md](./STORAGE_MATRIX_AND_MIGRATION.md) | 5+1 存储能力矩阵、动态外域权限状态机、**5×5 跨存储迁移规则**、1 MiB 流式哈希与断点续传 | 存储驱动与迁移契约 |
| [FAILURE_AND_EDGE_CASES.md](./FAILURE_AND_EDGE_CASES.md) | **26 项真实用户故障与边缘场景评审（`VF-01` ~ `VF-26`）** 与残留风险诚实披露 | 故障行为与防退化红线 |
| [ARCHITECTURE_BOUNDARIES.md](./ARCHITECTURE_BOUNDARIES.md) | Monorepo 精确模块落位、允许改动的目录白名单、接口收口与 300 行红线防碎片化护栏 | 代码结构与依赖约束 |
| [VERIFICATION_AND_TASKS.md](./VERIFICATION_AND_TASKS.md) | 宿主待实测项（`V-01`~`V-08`）、验收测试（`VAT-01`~`VAT-18`）与分 4 阶段实施任务（`T-01`~`T-10`） | 排期、验收与完成门槛 |
| [IMPLEMENTATION_LOG.md](./IMPLEMENTATION_LOG.md) | 逐轮实现记录、真机实测证据、Git Commit 追溯与已知局限台账 | 实测真相（绝不以计划冒充证据） |

> **与根文档的继承关系：** 本目录完全继承并受限于 [AGENTS.md](../../AGENTS.md) 的**五大硬红线与三大产品禁令**（唯一规范域名 `dotversehub30.dot`、零链上大文件、Statement Store `<= 512B`、`apps/*` 零直接 `@parity/product-sdk*` 导入、单文件 `<= 300` 行）。

---

## 2. 证据分级纪律（Anti-Hallucination & Honest Evidence）

本目录与后续实施记录严格区分四类陈述，**严禁将“设计草案”或“本地单测”冒充为“真机宿主已验证”**：

1. **已锁定红线 / 用户已决定：** 来自 [AGENTS.md](../../AGENTS.md) 与用户已拍板的 `ADR-001`~`ADR-005`（以及评审后的 `ADR-006`~`ADR-010`）。
2. **实测事实：** 必须标注日期、宿主版本（如 `Polkadot Desktop Dev 0.1.4-rc.3` / `Android` / `Web`）、输入规模与局限（记录在 `IMPLEMENTATION_LOG.md`）。
3. **设计草案：** 尚未拍板的工程参数与方案，必须标明代价与替代方案。
4. **待实测前提（`V-01`~`V-08`）：** 依赖 Polkadot 宿主或外部服务行为、尚未在 DotVerse 真机中验证的前提，实施相关任务前必须先跑探针实测，不成立则按预案降级。

---

## 3. 待用户评审的关键架构决策（ADR-006 ~ ADR-010）

在开始 `T-01` 编码前，请确认以下 5 项决策（已给出推荐默认值及对应代价）：

### ADR-006：动态外域权限申请策略（`requestPermission(Remote)`）
* **推荐方案：** 保留现有 14 条静态 `ExternalRequest` 白名单作为「零弹窗快车道」（默认 R2/Pinata/GDrive/Arweave 体验不变）；仅当用户配置**自定义域名（如 `media.alice.com`）或 `ps-node` 节点域名**，或读者访问使用自定义域名的空间时，才在运行时调用 `requestPermission({ tag: "Remote", value: { domains: [hostname] } })`。始终**硬禁止** `http://`（生产构建）、内网/回环 IP（防 SSRF）、非标准端口与含凭据 URL。
* **代价：** 读者首次打开使用非白名单自定义域名的作者空间时，宿主会弹出一次域名访问确认；若读者拒绝，则明确显示“已取消外部域名授权，点击重试”，绝不静默白屏。
* **替代方案：** 维持纯静态白名单（零弹窗，但永远无法支持用户自定义域名或自建 `ps-node`）。

### ADR-007：大文件流式分片哈希与断点续传检查点范围
* **推荐方案：** 所有 `> 4 MiB` 的媒体上传均采用 **1 MiB 切片增量 SHA-256**（切片间 `setTimeout(0)` 让出主线程）；断点检查点（`acct:<ss58>:upload-checkpoints`）仅保存**元数据**（`uploadId` / `partETags` / `fileSize` / `fileHash` / `driverPrefix` / `createdAt`，绝不保存原始文件字节或密钥），过期时间 **24 小时**；用户重选同一文件（`size + sha256` 完全一致）即可跳过已传分片续传；点击「取消/放弃」必须主动调用 `AbortMultipartUpload`（R2）或 `DELETE`（`ps-node`）清理远端未合并分片。
* **代价：** 刷新或重启后，浏览器安全模型要求用户重新选择一次原文件（无法静默重读硬盘），重选后自动从上次已落盘分片继续。

### ADR-008：`SpaceManifest` 协议升级策略（向下兼容 v1.8.0）
* **推荐方案：** **不破坏 `schemaVersion: 1`**，采用向后兼容扩展字段：`manifestSeq`（单调递增版本号，用于跨设备并发冲突与防回滚检测）、`stateDigest`（所有条目的 `id + contentHash + visibility` 排序后 SHA-256 摘要，防止存储商静默删除/替换单篇文章）、`signatureSpec: 'dotverse-jcs-ed25519-v2' | 'dotverse-jcs-sr25519-v2'`、`signerPublicKey`、以及可选的离线 `recoveryPublicKey`。旧 `v1.8.0` 存量清单继续可读，UI 徽章明确区分「✓ 规范化真验签 (v2)」与「旧版兼容签章 (v1)」。
* **代价：** 需要把 RFC 8785 受限 JCS `canonical()` 与验签逻辑写入零副作用的 `packages/shared-types`（或经 `sdk-adapter` 暴露纯密码学原语），并维护固定 JSON 测试向量。

### ADR-009：多设备同时编辑同一空间的冲突处理
* **推荐方案：** 每次写入清单前先尝试读取远端当前清单（带超时保护），比对 `remote.manifestSeq` 与本地 `lastKnownManifestSeq`（以及 `remote.updatedAt`）。若远端更新（说明用户在手机/另一台电脑已发布新内容），**阻断盲目覆盖**，提供清晰双选：**「合并拉取远端最新清单后再保存（推荐）」** 或 **「以本机为准强制覆盖」**。
* **代价：** 弱网下保存前增加一次轻量 `HEAD`/`GET` 检查（超时 3s 降级为仅本地告警，不锁死离线写作）。

### ADR-010：`ps-node`（`personal-space` Rust 节点）的接入时机与形态
* **推荐方案：** 列为 **Phase 2D（可选高级存储驱动 `driverType: 'ps-node'`）**，**绝不重写 Rust 节点代码**，直接复用 `freehuoshan/personal-space` 已定案的 `ps-node` 二进制与 OpenAPI 3.1；DotVerse 在「我的空间 → 存储主权 → 高级自托管节点」折叠入口中提供接入，且**会话 Bearer 令牌仅存内存不落盘**，遵循 `ps-node` 原生安全模型。对外仍自动把公开摘要指针同步至 DotVerse 的 `.dot` 与 `SpaceRegistry` 发现广场。
* **代价：** 接入 `ps-node` 的作者每次重启 DotVerse 后需要手机确认一次挑战登录才能写内容（读者公开浏览零弹窗）；节点离线时明确提示「作者自托管节点当前离线」，不做虚假镜像。

---

## 4. 明确的非目标（V2 Anti-Drift Boundaries）

以下事项**明确不在 V2.0 范围内**，任何 Agent 严禁在实现中顺手夹带：
1. ❌ 不改变唯一规范部署域名 `dotversehub30.dot`，不拆分第二套前端应用。
2. ❌ 不要求普通用户自建 Linux 服务器或注册多个 `.dot` 域名。
3. ❌ 不在 DotVerse 前端引入中心化内容中转/托管副本服务器（作者节点或桶归作者全权负责）。
4. ❌ 不在本期做付费订阅支付闭环（待 Polkadot 支付接口 `CASH` 实测就绪后再立项 V3，V2 仅确保接入 `ps-node` 时架构预留好扩展点）。
5. ❌ 不在 `apps/social-hub` 中直接引入 `@parity/product-sdk*` 或绕过 `packages/storage-drivers` 发裸 `fetch()`。
