# 系统架构与技术设计文档（ARCHITECTURE）

> 本文档定义 **DotVerse**（基于 **Polkadot Products Devnet** 的个人数据主权知识空间与真人同频社群平台）的系统设计哲学、单域名四层存储与状态架构，以及端到端核心业务流程。

---

## 1. 设计哲学与第一性原理（First Principles & Design Philosophy）

针对 AI 时代**公域内容噪声化、AI 水军泛滥、平台锁定创作者资产**的结构性痛点，本系统以两条第一性原理为最高准绳：

1. **第一性原理 · 用户 100% 拥有数据与存储主权（BYOS + 一键无锁搬家）：**
   * **数据归用户：** 文章、书单、读书笔记、图片、视频均采用 **Local-First（`acct:<ss58>:*` 本机隔离存储）+ 用户自由配置外部存储（BYOS：Cloudflare R2 / Pinata IPFS / Arweave）**。
   * **完全透明与随时迁移：** 用户在首屏即可看清内容所在网关与每篇文章的真实 `contentUri`，随时可一键导出 `.json` 全量离线备份，或点击「一键搬家」将全部数据迁移至另一家存储商（`migrateSpaceStorage`）并仅更新 1 条链上轻指针。平台不扣留任何资产、不对大文件上链收费。
2. **第一性原理 · 平台克制定位（建站助手 + 真人高信噪比发现轻索引）：**
   * 唯一规范主域 **`dotversehub30.dot`** 不充当中心化托管服务器，也不做公域热闹广场；它只帮助用户快速拥有 `.dot` 独立书房并发布标准化的 **`SpaceManifestV1`（`space-manifest.json`）**，再利用 **Asset Hub 轻索引** 与 **People Chain 真人证明（Proof of Personhood）** 过滤 AI 垃圾，让同频真人在高信任小圈子中相遇。
3. **单域名零续费扩散（Single-Domain Architecture）：**
   * 全网收敛为单一规范应用包 `apps/social-hub`（`dotversehub30.dot`）：主站发现/创作、`?space=` / `#<name>.dot` 只读阅读室（`StandaloneSpaceView`）以及用户自主注册的独立顶级 `.dot` 域名统一共享同一份前端静态包与实时的 `contenthash` + `executable.appVersion`（已彻底移除旧双域名与 `apps/space-template`），用户侧 **0 Bulletin 续费负担**。

---

## 2. 单域名四层存储与状态架构（Four-Layer Storage & State Architecture）

系统将数据按“主权归属、生命周期、体积、实时性与沙盒安全边界”严格拆分到四个层次：

```mermaid
flowchart TD
    User["用户与个人 AI 代理 (Polkadot Desktop / dev-dot.li Host)"]

    subgraph L1["Layer 1: 单域名应用分发层 (Bulletin Chain + DotNS)"]
        Hub["唯一规范主域 dotversehub30.dot\n(主站 + StandaloneSpaceView 只读模式)"]
        TopDot["用户独立顶级 *.dot\n(零续费复用 app.dotversehub30.dot 最新 CID 与 appVersion)"]
    end

    subgraph L2["Layer 2: 永久身份与 <200B 轻索引指针层 (Asset Hub + People Chain)"]
        People["People Chain (Para 1004): 真人证明 PoP 与隐私防关联别名"]
        DotNS["DotNS 合约族 (Asset Hub): .dot / *.dotversehub30.dot contenthash"]
        Registry["SpaceRegistry 合约 (0xd0c6b347...): <200B manifestUri 指针 / Bloom 指纹 / 社群"]
    end

    subgraph L3["Layer 3: 用户主权数据与 BYOS 存储层 (Local-First + 11 条白名单外部存储)"]
        LocalKV["AccountScopedLocalRepo (acct:<ss58>:*): 草稿 / 离线全量副本 / 本地 BYOS 凭据"]
        BYOS["用户自有外部存储 (BYOS HTTP PUT/POST/GET + 4.5s 超时保护)\nCloudflare R2 | Pinata IPFS | Arweave/Irys"]
        TrialMirror["无 BYOS 临时纯文本体验镜像 (Asset Hub <= 8KB 硬上限；硬禁止媒体上链)"]
    end

    subgraph L4["Layer 4: 实时临时社交层 (Statement Store / Celerity)"]
        Channel["ChannelStore: 在线与在读状态 presence/<ss58>"]
        Gossip["StatementStore Pub/Sub (<= 512B): 空间更新广播与圈内实时群聊"]
    end

    User --> Hub
    User --> TopDot
    Hub -->|"sdk-adapter (TrUAPI 协商)"| People
    Hub -->|"sdk-adapter (TrUAPI 协商)"| DotNS
    Hub -->|"sdk-adapter (TrUAPI 协商)"| Registry
    Hub --> LocalKV
    Hub -->|"ExternalRequest 11条白名单"| BYOS
    Hub -.->|"仅未配BYOS且<=8KB纯文本时"| TrialMirror
    Hub -->|"<= 512B 守卫"| Channel
    Hub -->|"<= 512B 守卫"| Gossip
```

### 各层职责与硬约束

#### Layer 1：单域名应用分发层（`Bulletin Chain` + `DotNS`）
* **载体：** Bulletin Chain（System Parachain `1010`）+ `DotNS`（Asset Hub）。
* **单一规范包：** 仅构建发布 `apps/social-hub`（`dotversehub30.dot`，当前 `v0.7.0` Root CID `bafybeialxvjz6fzymroq6sjgsyby5ftf5a76f6ifuzw6urtpnuyxpyy2um`）；**Bulletin Chain 严禁存入任何用户文章、图片或视频**。
* **只读独立空间模式：** `space-mode.ts` 识别 `?space=`、`#<name>.dot` 或用户独立顶级 `.dot` 域名时，自动以零钱包弹窗切入纯净的 `<StandaloneSpaceView />` 阅读室；新绑定独立 `.dot` 时 `host-standalone-dot.ts` 动态从链上 `app.dotversehub30.dot` 复制最新的 `contenthash` 与 `executable.appVersion`，保证 Desktop 端无旧缓存问题。

#### Layer 2：永久身份与 `<200B` 轻索引指针层（`Asset Hub` + `People Chain`）
* **People Chain（Para 1004）：** 提供去中心化真人证明（Proof of Personhood / Individuality）与防跨应用关联别名，过滤公域 AI 水军（M2 阶段将接入 `@parity/product-sdk-individuality` 真实链上读取）。
* **Polkadot Hub / Asset Hub（Para 1000）：**
  * **DotNS 合约族：** `DotnsProtocolRegistry`、`DotnsRegistry`、`DotnsRegistrarController`、`DotnsContentResolver`，通过 `namehash` 递归支持 `*.dotversehub30.dot` 子域名与独立顶级 `.dot` 域名。
  * **SpaceRegistry 合约（`pallet-revive`，`0xd0c6b3478fa939def7607ac1f4a26d5896ba8f35`）：** 严格作为轻量级目录索引——仅保存 `<200B` 的 `manifestUri`、兴趣 `interestsBloom` 与社群门槛（`CircleRecord`）。
  * **零大文件红线：** 当用户开启 BYOS 时**零链上内容 Blob 写入**；未开启 BYOS 时体验回退 `putContentBlob` 硬封顶 **`ONCHAIN_TRIAL_BLOB_MAX_BYTES = 8192`（8 KB）** 纯文本，且 `putBlob` 媒体上链操作在驱动层被无条件硬拦截。

#### Layer 3：用户主权数据与 BYOS 存储层（`Local-First` + 白名单外部存储）
* **账户隔离本机副本（`AccountScopedLocalRepo`）：** 所有本机键值按 `acct:<ss58>:<key>`（如 `acct:<ss58>:manifest`、`byos-settings`、`draft:article`、`articles`、`book-notes`）严格隔离，切换账户互不污染；新设备连接钱包且本机为空时，`syncAccountSpaceContext()` 自动根据 Asset Hub 轻指针回填该账户已有空间。
* **用户自有白名单外部存储（BYOS）：** 通过 `byos-http-transport.ts` 支持浏览器直传 Cloudflare R2（`PUT`）、Pinata IPFS（`pinJSONToIPFS` / `pinFileToIPFS`）与 Arweave / Irys，凭据仅保存于本机 `LocalKvStore`，绝不上链。
* **11 条 `ExternalRequest` 白名单与超时保护：** 所有链外请求必须严格匹配 `packages/shared-types/src/guards.ts` 与 `apps/social-hub/product.manifest.json` 静态声明的 11 条网关模式：
  * Arweave / Irys：`https://arweave.net/*`、`https://*.arweave.net/*`、`https://uploader.irys.xyz/*`
  * IPFS：`https://*.ipfs.w3s.link/*`、`https://*.mypinata.cloud/*`、`https://gateway.pinata.cloud/*`、`https://api.pinata.cloud/*`、`https://uploads.pinata.cloud/*`
  * Cloudflare R2：`https://*.r2.dev/*`、`https://*.r2.cloudflarestorage.com/*`、`https://*.workers.dev/*`
  * 所有外部 HTTP `GET` 请求强制携带 `4.5s AbortSignal.timeout`，防止失效第三方网关阻塞发现广场或读取体验。

#### Layer 4：实时临时社交层（`Statement Store`）
* 基于 `@parity/product-sdk-statement-store`，所有负载在发送前必须经 `assertStatementSize()` 校验 **`byteLength <= 512`**：
  * `ChannelStore<PresenceStateV1>`：`presence/<ss58>` 覆盖写入当前在线与「正在读」书目；
  * `StatementStoreClient.publish()`：发布 `discovery-feed`（`SpaceUpdateSignalV1`）与 `circle:<circleId>`（`CircleChatStatementV1`）。

---

## 3. 核心端到端工作流（Core End-to-End Workflows）

### Workflow A：零门槛创建空间（免费子域名或直绑独立顶级 `.dot`）

```mermaid
sequenceDiagram
    participant U as 用户 (Polkadot Host)
    participant App as dotversehub30.dot
    participant Chain as Asset Hub (DotNS + SpaceRegistry)
    participant BYOS as 用户存储 (BYOS 或 <=8KB 体验镜像)

    U->>App: 打开 dotversehub30.dot，连接账户（自动检测并回填本机/链上已有空间）
    U->>App: 选择免费 *.dotversehub30.dot 或直绑独立顶级 .dot，配置个人档案
    App->>App: 在 acct:<ss58>:manifest 初始化并签名 SpaceManifestV1
    App->>BYOS: 上传初始 space-manifest.json，获取 manifestUri
    App->>Chain: 发起绑定交易（复制 app.dotversehub30.dot 最新 CID + appVersion 并登记轻指针）
    Chain-->>App: 空间激活完成，发现广场与 ?space= 只读页面立即可访问
```

### Workflow B：Local-First 创作与 BYOS 发布 / 编辑 / 删除

1. **零打断本地编辑：** 用户在「创作」撰写长文与读书笔记时，每 `600ms` 自动保存至 `acct:<ss58>:draft:*`（零链上弹窗）；可直接点击「上传图片/附件」，若已配 BYOS 则经白名单 HTTP 直传自有桶并自动插入 Markdown `![name](uri)`。
2. **发布 / 原地修改：** 点击「发布长文」或「保存修改」时，若可见性为 `circle` 先客户端 `X25519 + AES-256-GCM` 加密，随后上传原文 + `space-manifest.json` 至用户 BYOS，最后仅向 Asset Hub 发起 1 笔更新 `<200B` `manifestUri` 轻指针交易（**开启 BYOS 时零链上内容 Blob 写入**）。
3. **下架与离线主权：** 在「我的空间」可一键删除单篇内容并同步更新清单与链上指针，也可随时下载或导入 `.json` 全量备份（Polkadot Host 沙盒禁用下载时自动提供卡片内联 JSON 预览）。

### Workflow C：子域名无缝升级至独立 `.dot` 域名

1. 用户在「我的空间 → 升级独立 `.dot` 域名」输入或铸造独立顶级域名（满足 DotNS 9 位及以上字母主干规则）。
2. `host-standalone-dot.ts` 通过 Commit → Reveal 及 `Utility.batch_all` 为该独立域名及其 `app.` 子节点原子写入从 `app.dotversehub30.dot` 获取的最新 `contenthash` 与 `executable.appVersion`，同时更新 `SpaceRegistry` 指针指向用户现有 `manifestUri`。原有内容与阅读体验无缝延续，用户侧 0 Bulletin 续费负担。

### Workflow D：高信噪比发现匹配与 PoP 门禁社群

1. **发现广场并发检索：** `discovery-matcher.ts` 读取 `SpaceRegistry` 轻量空间索引，按 `dotName` 去重后 3 并发批量拉取公开 `space-manifest.json`（带内存不可变 URI 缓存与 `4.5s` 外部超时保护），结合 `People Chain PoP` 过滤与标签/关键词匹配展示书房卡片，点击即可弹窗或全屏进入无干扰只读阅读室。
2. **高信任建群与实时交流：** 已认证真人创建 `requirePoP: true` 社群并在 `SpaceRegistry` 登记，群成员通过 `Statement Store` 进行 `<= 512B` 实时讨论并共享圈内加密读书笔记。

### Workflow E：一键存储搬家迁移（Cloudflare R2 ↔ Pinata IPFS ↔ Arweave）

```mermaid
sequenceDiagram
    participant U as 用户
    participant Card as StorageSovereigntyCard
    participant Migrator as migrateSpaceStorage
    participant NewStore as 新存储商 (如 Pinata IPFS)
    participant Hub as Asset Hub (SpaceRegistry)

    U->>Card: 填写新存储商网关/端点/Token 并点击「一键将全部内容迁移到新存储」
    Card->>Card: 校验 11 条 ExternalRequest 白名单并将新凭据仅存本机 acct:<ss58>:byos-settings
    Migrator->>Migrator: 逐篇优先从本机 Local-First 读取（缺失则从旧存储读取）并做 SHA-256 校验
    Migrator->>NewStore: 全部正文 + 新签名 space-manifest.json 上传至新存储商
    Migrator->>Hub: 仅发送 1 笔 updateSpacePointer 更新链上 manifestUri（零内容大文件上链）
    Hub-->>Card: 全部文章与清单 URI 即时切换至新存储地址
```
