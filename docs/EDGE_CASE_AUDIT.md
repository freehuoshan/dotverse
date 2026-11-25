# DotVerse 产品化边缘场景审计与修复台账（EDGE_CASE_AUDIT）

> **目的：** 记录从 Demo 迈向生产级产品的系统性边缘场景审计、故障注入探测、修复方案与永久回归测试映射。每次修复均对应独立原子 Git Commit，便于全程追溯。
> **基线 Tag：** `v1.7.2-baseline`

---

## 1. 全量边缘场景隐患清单（Audit Matrix）

| ID | 优先级 | 模块 | 边缘场景描述与真实破坏后果 | 状态 | 回归测试 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `EC-01` | 🔴 P0 | 存储迁移 (`byos-migration.ts`) | **一键迁移遗漏二进制媒体文件：** 迁移仅重传文章/视频 `.json`，不搬运 `videoUri`/`posterUri`/`mediaItems`/`attachments`/Markdown `<img>` 与 `mediaPreviewUri`；旧存储停用后全站图片与视频全部失效。且 `folder` 硬编码导致 `post`/`video`/`book_list` 路径错乱，迁移中途失败后重试无断点跳过。 | 🟡 待修复 | `packages/storage-drivers/test/edge-cases-chaos.test.ts` |
| `EC-02` | 🔴 P0 | 跨存储编辑 (`local-first-engine.ts` / `gdrive-http-transport.ts`) | **切新存储未迁移后直接编辑旧内容：** 1) 将旧存储 `existingUri` 误传给新 Google Drive Apps Script 导致 `id` 不存在报错；2) `publishArticle` 在远端上传成功前就先覆写了本地文章缓存，上传失败后本地与远端状态撕裂。 | 🟡 待修复 | `packages/storage-drivers/test/edge-cases-chaos.test.ts` |
| `EC-03` | 🔴 P0 | 跨存储删除与孤儿/误删 (`local-first-engine.ts` / `remote-cleanup.ts`) | **切新存储未迁移后删除旧内容 & 删除非原子性：** 1) `deleteContentItem` 在 `signAndUploadManifest` 成功**之前**就删掉了远端文件和本地文章，若新存储清单上传失败则造成**永久数据丢失**；2) `stillReferenced` 未扫描其他 `post`/`video`/`media_post` 文档内引用的共享媒体，可能误删共享封面/视频；3) 切存储未迁移时 UI 无旧存储残留提示。 | 🟡 待修复 | `packages/storage-drivers/test/edge-cases-chaos.test.ts` |
| `EC-04` | 🔴 P0 | 本地/远端原子性 (`local-first-engine.ts`) | **`signAndUploadManifest` 先写本地再传远端：** 若远端上传失败（断网、403、体验模式清单超 8KB），本地 `manifest` 已被脏写，刷新后出现幽灵条目或丢失旧状态。 | 🟡 待修复 | `packages/storage-drivers/test/edge-cases-chaos.test.ts` |
| `EC-05` | 🔴 P0 | 离线备份导入/导出 (`local-kv-store.ts`) | **畸形备份清空本地数据 & 遗漏短帖/视频：** 1) `importBackup([])` 或 `importBackup({})` 因 `typeof [] === 'object'` 直接把用户现有本地 `articles`/`bookNotes` 覆盖为 `[]`；2) 未校验备份 `manifest.ownerAddress` 跨账号混入；3) 未持久化/导出 `post`/`video`/`book_list`/`media_post` 本地副本。 | 🟡 待修复 | `packages/storage-drivers/test/edge-cases-chaos.test.ts` |
| `EC-06` | 🔴 P0 | 并发竞态 (`local-first-engine.ts`) | **并发操作覆盖丢失条目（Lost Update）：** 连续快速触发发布/删除/社群成员同步时，多个异步操作并发读取旧 `manifest` 并覆盖写回，导致先完成的条目被静默吞掉。 | 🟡 待修复 | `packages/storage-drivers/test/edge-cases-chaos.test.ts` |
| `EC-07` | 🟠 P1 | 发现广场防崩溃 (`discovery-matcher.ts`) | **恶意/损坏远端清单导致发现广场整页崩溃：** `fetchManifestCached` 未用 `validateSpaceManifestV1` 校验远端 JSON，任意第三方空间指向残缺 JSON 会抛未捕获 `TypeError` 导致发现广场加载失败。 | 🟡 待修复 | `apps/social-hub/test/edge-cases-ui-controller.test.ts` |
| `EC-08` | 🟠 P1 | 输入边界与上传超时 (`whitelisted-drivers.ts` / `byos-http-transport.ts` / `m3-space-ops.ts` / `m3-content-ops.ts`) | **边界值与挂起风险：** 1) 允许 0 字节空附件上传；2) 同毫秒连续发短帖/视频/书单导致 ID (`post_${Date.now()}`) 碰撞互相覆盖；3) Pinata `pinFileToIPFS` 与 R2 单次 `PUT` 缺少 `AbortSignal.timeout`；4) 批量导入 Obsidian 中途某篇失败时前几篇残留在本地文章库中变成孤儿。 | 🟡 待修复 | `packages/storage-drivers/test/edge-cases-chaos.test.ts` |
| `EC-09` | 🟠 P1 | 可观测性与黑匣子 (`flight-recorder.ts` / `diagnostics.ts` / `hub-controller.ts`) | **缺少自动脱敏诊断日志：** 线上或真机出现异常时无法一键还原动作轨迹、脱敏 URL、错误码与上下文状态。 | ✅ 已落地基础设施 | `packages/shared-types/test/shared-types.test.ts` |
| `EC-10` | 🟡 P2 | 真机自治巡检 (`scripts/desktop-qa-patrol.mjs`) | **缺乏自动化 Desktop CDP 巡检：** 需要可一键连接 `Polkadot Desktop` 抓取 console error、pageerror、异常网络请求、`__DOTVERSE_DIAG__` 黑匣子并输出结构化事故报告。 | 🟡 待落地 | `scripts/desktop-qa-patrol.mjs` |
