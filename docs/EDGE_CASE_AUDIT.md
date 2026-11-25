# DotVerse 产品化边缘场景审计与修复台账（EDGE_CASE_AUDIT）

> **目的：** 记录从 Demo 迈向生产级产品的全功能系统性边缘场景审计、故障注入探测、修复方案与永久回归测试映射。每次修复均对应独立原子 Git Commit，便于全程追溯。
> **基线 Tag：** `v1.7.2-baseline` → **已上线加固版本：** `v1.8.0`（`dotversehub30.dot` CID `bafybeicpapaseph36fvp46wyeg2fjfc2mv2zob62ibgf6bxb3g366unboi`，Bulletin Block `1797846`，Asset Hub Block `16198541`；Round 1 + Round 2 全功能 19/19 边缘场景闭环，68/68 测试全绿，真机 Desktop 巡检 0 异常/0 控制台错误/0 网络错误）

---

## 1. Round 1：存储主权、数据一致性与观测基础设施（EC-01 ~ EC-11，11/11 已闭环）

| ID | 优先级 | 模块 | 边缘场景描述与真实破坏后果 | 修复状态 | 回归测试与验证 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `EC-01` | 🔴 P0 | 存储迁移 (`byos-migration.ts`, `byos-media-migration.ts`) | **一键迁移遗漏二进制媒体文件：** 迁移原仅重传 `.json`，不搬运图片/封面/视频（`videoUri`/`posterUri`/`mediaItems`/`attachments`/Markdown `<img>`）与 `mediaPreviewUri`；`folder` 硬编码且重试无断点跳过。 | ✅ 已根治 | 新增全媒体去重搬运、保留 YouTube/B站外部链接、按类型归档目录、已迁移条目自动断点跳过（`edge-cases-chaos.test.ts`） |
| `EC-02` | 🔴 P0 | 跨存储编辑 (`local-first-engine.ts`, `storage-audit.ts`, `gdrive-http-transport.ts`) | **切新存储未迁移后直接编辑旧内容：** 旧存储 `existingUri` 误传给新 Google Drive Apps Script 报错；且本地文章在远端上传前被提前覆写导致状态撕裂。 | ✅ 已根治 | 增加 `canOverwriteUriInPlace` 严格前缀校验（同脚本/同桶才原地覆写），改为远端上传与清单成功后才落盘本地缓存（`edge-cases-chaos.test.ts`） |
| `EC-03` | 🔴 P0 | 跨存储删除与孤儿/误删 (`local-first-engine.ts`, `remote-cleanup.ts`, `StorageSovereigntyCard.tsx`) | **切新存储未迁移后删除旧内容 & 删除非原子性：** 1) 原实现在 `signAndUploadManifest` 前就删远端和本地，新存储失败即永久丢数据；2) 共享封面/视频未被跨 `post`/`video` 检查保护；3) 切存储未迁移时 UI 无警告。 | ✅ 已根治 | 删除改为只读规划 → 先上传新清单 → 成功后才删本地与当前存储远端；共享媒体跨全类型保护；跨存储旧文件明确返回 `legacySkippedCount` 与中文/英文提示，侧栏显示 `[data-testid="legacy-storage-warning"]`（`edge-cases-chaos.test.ts` + `edge-cases-ui-controller.test.ts`） |
| `EC-04` | 🔴 P0 | 本地/远端原子性 (`local-first-engine.ts`) | **`signAndUploadManifest` 先写本地再传远端：** 远端失败时本地 `manifest` 已被脏写出现幽灵条目。 | ✅ 已根治 | 调整为先 `driver.putJson('space-manifest.json')`，确认成功后再 `repo.setManifest(signed)`（`edge-cases-chaos.test.ts`） |
| `EC-05` | 🔴 P0 | 离线备份导入/导出 (`local-kv-store.ts`) | **畸形备份清空本地数据 & 遗漏短帖/视频：** `importBackup([])` / `{}` 直接把本地 `articles`/`bookNotes` 覆写为空数组；且未持久化导出 `post`/`video`/`book_list`/`media_post`。 | ✅ 已根治 | 严格拒绝数组与无有效字段对象、绝不清空未提供字段；新增 `extraDocs` 本地持久化并纳入全量 `.json` 备份与恢复（`edge-cases-chaos.test.ts`） |
| `EC-06` | 🔴 P0 | 并发竞态 (`local-first-engine.ts`, `m3-content-ops.ts`) | **并发操作覆盖丢失条目（Lost Update）：** 并发发布/删除/同步社群时相互覆盖旧 `manifest`。 | ✅ 已根治 | 在 `LocalFirstSyncEngine` 引入 FIFO 异步互斥队列 `runSerialized()`，并发 5 路写入零丢失（`edge-cases-chaos.test.ts`） |
| `EC-07` | 🟠 P1 | 发现广场防崩溃 (`discovery-matcher.ts`) | **恶意/损坏远端清单导致发现广场崩溃：** 未经 `validateSpaceManifestV1` 校验直接读 `manifest.profile.interests` 抛未捕获 `TypeError`。 | ✅ 已根治 | 所有远端清单必须通过 `validateSpaceManifestV1` 校验，异常清单安全跳过并记录至 `FlightRecorder`（`edge-cases-ui-controller.test.ts`） |
| `EC-08` | 🟠 P1 | 输入边界与上传超时 (`whitelisted-drivers.ts`, `byos-http-transport.ts`, `m3-space-ops.ts`, `space-storage-ops.ts`, `m3-content-ops.ts`) | **边界值与挂起风险：** 0 字节文件未拦；同毫秒连续发帖 ID 碰撞；Pinata/R2 单文件上传缺超时；批量导入中途失败遗留本地孤儿文章。 | ✅ 已根治 | 禁止 0 字节 `putBlob`；引入单调递增 ID 彻底防碰撞；Pinata/R2 单文件上传加 45s `AbortSignal.timeout`；批量导入全部上传并签发清单后再提交本地（`edge-cases-chaos.test.ts` + `edge-cases-ui-controller.test.ts`） |
| `EC-09` | 🟠 P1 | 可观测性与黑匣子 (`flight-recorder.ts`, `diagnostics.ts`, `hub-controller.ts`) | **缺少自动脱敏诊断日志：** 线上或真机出现异常时无法一键还原动作轨迹与上下文。 | ✅ 已根治 | 新增纯函数环形缓冲区 `FlightRecorder` + 自动脱敏 Token/JWT/Secret/查询参数，挂载 `window.__DOTVERSE_DIAG__` 并埋点 `SocialHubController`（`shared-types.test.ts` + `edge-cases-ui-controller.test.ts`） |
| `EC-10` | 🟡 P2 | 真机自治巡检 (`scripts/desktop-qa-patrol.mjs`) | **缺乏自动化 Desktop CDP 巡检：** 需要可一键连接 `Polkadot Desktop` 自动巡检并输出事故报告。 | ✅ 已落地并实跑 | 新增 `npm run qa:patrol`（`scripts/desktop-qa-patrol.mjs`），已实测连入本机 `polkadot://app.dotversehub30.dot/` 并在首次巡检中直接抓出 `EC-11`！ |
| `EC-11` | 🟠 P1 | 发现广场死链反复重试 (`discovery-matcher.ts`, `whitelisted-drivers.ts`) | **自治巡检实机抓出的生产缺陷：** 首次运行 `npm run qa:patrol` 发现每次切换「发现」页签都会反复向已失效的旧测试网关 `pub-my-space.r2.dev` 发起 `HTTP 401` 请求。 | ✅ 已根治 | 在 `discovery-matcher.ts` 新增 120s 负向缓存 `failedManifestCache`，并在 `whitelisted-drivers.ts` 跳过历史 E2E 占位域 `pub-my-space.r2.dev/`（`edge-cases-ui-controller.test.ts`） |

---

## 2. Round 2：全功能域系统性巡检与加固（EC-12 ~ EC-19，8/8 已闭环）

| ID | 优先级 | 模块 | 边缘场景描述与真实破坏后果 | 修复状态 | 回归测试与验证 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `EC-12` | 🔴 P0 | 域名升级与重定向 (`hub-controller.ts`, `m3-content-ops.ts`) | **升级独立 `.dot` 失败时旧子域被永久写脏 `redirectTo`，或自指向死循环（`a.dot -> a.dot`）：** 原流程在链上升级前就给旧子域盖了 `redirectTo` 戳，用户取消签名后旧空间出现指向不存在域名的假重定向横幅。 | ✅ 已根治 | 调整为链上 `upgradeToStandaloneDot` 成功后才对旧子域加盖 `redirectTo` 并在失败时保持原清单不变；`stampRedirectTargetOnManifest` 强制校验 `.dot` 域名格式并拒绝自重定向（`round2-edge-cases.test.ts` + `round2-all-features-edge.test.ts`） |
| `EC-13` | 🔴 P0 | 视频/媒体/Markdown XSS 防护 (`VideoPlayerBox.tsx`, `VideoPostForm.tsx`, `MarkdownRenderer.tsx`) | **`javascript:` / `data:` 恶意链接注入：** 视频直链、封面 URI 或外部链接若未强制校验 `https:` 协议，可能注入到 `<a href>` / `<video src>` / `<img src>`。 | ✅ 已根治 | 新增 `sanitizeSafeHttpsUrl()` 严格放行 `https://`，`VideoPostForm` 提交前拦截非 HTTPS 链接，`VideoPlayerBox` & `MarkdownRenderer` 全链路中和 `javascript:` / `data:`（`round2-all-features-edge.test.ts`） |
| `EC-14` | 🔴 P0 | 社群 E2EE 端到端加密容错 (`circle-crypto.ts`) | **单名成员公钥损坏导致全群发文失败 & 地址编码差异无法解密：** 群成员列表中若混入 1 条畸形公钥或重复条目，原实现直接让整次加密崩溃；且不同 SS58/H160 编码会导致找不到 `keyBox`。 | ✅ 已根治 | `encryptForCircle` 自动去重成员并跳过非法 hex 公钥（要求至少 1 个有效密钥盒）；`decryptFromCircle` 新增按派生 `X25519` 公钥回退匹配 `keyBox`（`round2-edge-cases.test.ts`） |
| `EC-15` | 🟠 P1 | 社群实时聊天与防重复提交 (`CirclesPanel.tsx`, `hub-controller.ts`) | **切换社群串台、512B 字节数低估、空消息与双击重复上链：** 1) 切圈子未清空上一圈子的聊天记录；2) 字节计数只算原始文本未算 JSON 包装（导致中文约 155 字显示未超限却被 512B 守卫拒发）；3) 建群/入群/发消息缺 `isBusy` 锁易双击发双笔交易；4) 同毫秒消息 `id` 碰撞。 | ✅ 已根治 | 切换 `selectedCircleId` 时重置消息并按 `payload.id` 去重；改用 `getUtf8ByteLength` 计算真实 Statement Store 载荷字节并在超 512B 或空文本时禁用发送；全部变更按钮加 `isBusy` `try/finally` 防重入；`sendCircleMessage` 加单调序号防 ID 碰撞（`round2-all-features-edge.test.ts`） |
| `EC-16` | 🟠 P1 | 创作台草稿多账号隔离与上传异常解锁 (`StudioEditorPanel.tsx`, `ShortPostForm.tsx`) | **切账号草稿串号 & 读取本地文件异常永久卡死按钮：** 1) 切换账户时草稿加载 `useEffect` 未监听 `activeManifest?.ownerAddress`，编辑器保留前一个账户内容；2) `file.arrayBuffer()` / `file.text()` 抛错时 `isBusy` 与 `input.value` 未重置。 | ✅ 已根治 | `StudioEditorPanel` 草稿监听纳入 `activeManifest?.ownerAddress`；`handleUploadMedia` / `handleBatchMarkdownFiles` / `ShortPostForm.handleUploadFiles` 全部补齐 `try / catch / finally` 必复位（`round2-edge-cases.test.ts`） |
| `EC-17` | 🟠 P1 | 只读独立 `.dot` 空间缓存过期与私密标识 (`space-mode.ts`, `StandaloneSpaceView.tsx`) | **原地编辑后只读空间读到旧缓存 & `private` 内容缺锁徽章：** `verifyAndReadSpaceContent` 未传 `entry.contentHash` 导致原地覆写 R2/GDrive 后命中过期本地缓存；`StandaloneSpaceView` 仅对 `circle` 渲染锁图标遗漏 `private`。 | ✅ 已根治 | `verifyAndReadSpaceContent` 透传 `entry.contentHash` 强制绕过过期缓存；`StandaloneSpaceView` 统一为 `circle` 与 `private` 展示锁徽章与密文验签入口（`round2-all-features-edge.test.ts`） |
| `EC-18` | 🟡 P2 | Pocket 知识名片卡极值输入防超限 (`host-pocket-card.ts`) | **超长中英文/Emoji 昵称或海量兴趣标签触发 `androidLimits` 警告：** 未截断 `dotName`/`displayName`/`interests` 长度上限。 | ✅ 已根治 | 分别截断至 `42` / `36` / `64` 字符，经 300 字超长中英混排+Emoji 压测仍保持 `valid: true, errorCount: 0, warningCount: 0`（`round2-all-features-edge.test.ts`） |
| `EC-19` | 🟡 P2 | 全功能深度交互真机巡检 (`scripts/desktop-qa-patrol.mjs`) | **首版巡检仅切换 4 页签：** 需升级为覆盖发现筛选、存储抽屉、创作三形态+预览+可见性、社群切换+中文 UTF-8 字节计数、双主题与中英双语往返的非破坏式深度巡检。 | ✅ 已落地并实跑 | 升级 `npm run qa:patrol` 并在本机真实 Polkadot Desktop (`polkadot://app.dotversehub30.dot/`) 全量跑通（5 项深度交互全 `OK`、4 页签 `0px` 溢出、`0` JS 异常、`0` console.error） |

---

## 3. 确定性状态机探索（Model-Based Fuzzing）
* 在 `packages/storage-drivers/test/edge-cases-chaos.test.ts` 中运行 40 步确定性随机种子（`seed=20261125`）状态机探索，随机交织：发布文章、二次编辑、删除条目、**不迁移直接切换存储**（R2-A / R2-B / Pinata）、离线全量备份导出与恢复。每一步强断言本地模型与 `SpaceManifestV1` 100% 一致，零异常、零数据丢失。
* 在 `packages/storage-drivers/test/round2-edge-cases.test.ts` 中验证多账户切换（A → B → A）下 `manifest` / `draft` / `pendingChainSync` 完全隔离且链上同步失败不丢失待同步计数。

---

## 4. Git 追溯记录（Atomic Commits）
1. `v1.7.2-baseline` — 初始全量基线归档
2. `feat(diagnostics)` — 脱敏 `FlightRecorder` 与 `docs/EDGE_CASE_AUDIT.md`
3. `fix(storage)` — Round 1 `EC-01` ~ `EC-06`, `EC-08` 全媒体可续迁迁移、崩溃安全删除、共享媒体保护、原子清单、并发锁、备份防清空与混沌状态机测试
4. `fix(social-hub)` — Round 1 `EC-03`, `EC-07`, `EC-08` 远端清单防崩溃、同毫秒唯一 ID、旧存储未迁移警告横幅
5. `feat(qa)` — Round 1 `EC-10`, `EC-11` 自治 Desktop CDP 巡检脚本 `npm run qa:patrol`、发现广场负向 TTL 缓存
6. `refactor(storage)` — 严格遵守 300 行文件体积红线（`byos-http-transport.ts`）
7. `fix(domain,security,crypto,ui)` — Round 2 `EC-12` ~ `EC-18` 全功能域（域名升级/XSS/E2EE 加密/社群聊天/创作台草稿与异常解锁/只读空间缓存与锁徽章/Pocket 卡极值）加固与回归测试
8. `feat(qa)` — Round 2 `EC-19` 深度交互版 `desktop-qa-patrol.mjs` 与全量文档归档（`v1.8.0-hardened`）
