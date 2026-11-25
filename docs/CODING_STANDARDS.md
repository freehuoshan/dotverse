# 项目结构与编码规范（CODING_STANDARDS）

> 本文档锁定整个 Monorepo 的单域名目录拓扑、包间依赖边界、TypeScript 严格约束、沙盒安全门禁与 300 行单文件红线，确保多 Agent 协作时代码保持高度整洁与零漂移。

---

## 1. Monorepo 目录结构规范（单域名 Workspace）

```text
/Users/jon/gitResp/research/
├── AGENTS.md                        # 项目总宪章、第一性原理、现状快照与防漂移协议
├── docs/
│   ├── FEATURE_TRACKER.md           # 全量 25 项功能状态矩阵与实测验收流水（单一进度真源）
│   ├── PROGRESS.md                  # 线上部署凭证、ADR 决策与交接说明
│   ├── ARCHITECTURE.md              # 第一性原理、单域名四层架构与 5 条核心业务时序
│   ├── DATA_SCHEMAS.md              # 锁定 TS 数据结构、512B/8KB 守卫、BYOS 配置与合约接口
│   ├── CODING_STANDARDS.md          # 本文件：单域名目录拓扑、依赖边界与编码规范
│   └── ROADMAP.md                   # 已完成基线与 M1/M2/M3 核心里程碑及验证命令
├── pnpm-workspace.yaml
├── package.json                     # npm workspaces 根脚本 (build / typecheck / test)
├── tsconfig.base.json               # 全局严格 TS 配置
├── contracts/
│   └── space-registry/              # PolkaVM / Solidity 轻索引合约 (0xd0c6b347...) 与 cdm.json
│       ├── cdm.json
│       ├── contracts/
│       └── test/
├── packages/
│   ├── shared-types/                # 零内部依赖：TS Schema、512B/8KB 守卫、11 条白名单校验、Result<T,E>
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   ├── sdk-adapter/                 # @parity/product-sdk* 唯一封装 + TrUAPI 三代签名协商 + MockHostAdapter
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   └── storage-drivers/             # Local-First 账户隔离引擎、BYOS HTTP 直传、一键迁移与 X25519 E2EE
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
└── apps/
    └── social-hub/                  # 唯一前端应用包 (dotversehub30.dot)：
        ├── package.json             # 主站 (发现/我的空间/创作/社群) + StandaloneSpaceView 只读模式
        ├── vite.config.ts
        ├── polkadot-app-deploy.config.ts
        ├── product.manifest.json    # ChainSubmit 与 11 条 BYOS ExternalRequest 静态声明
        └── src/
```

> **单域名收敛说明：** 原冗余包 `apps/space-template/` 已于 `v0.7.0` 彻底移除，独立空间查看已内置于 `apps/social-hub` 的 `StandaloneSpaceView.tsx` + `space-mode.ts` 中，严禁重建第二套前端包。

---

## 2. 严格单向依赖边界（Dependency Graph）

包间依赖必须严格遵守以下有向无环图（DAG）：

```text
packages/shared-types        (零内部依赖，纯 TypeScript 类型与运行时校验)
        ▲
        │
packages/sdk-adapter         (仅依赖 shared-types 与 @parity/product-sdk*)
        ▲
        │
packages/storage-drivers     (仅依赖 shared-types 与 sdk-adapter)
        ▲
        │
apps/social-hub              (唯一前端应用包，依赖 shared-types、sdk-adapter、storage-drivers)
```

### 禁止事项（Boundary Prohibitions）
1. **`apps/social-hub` 禁止直接导入 `@parity/product-sdk*`：** 所有链、存储、身份与 Statement Store 能力必须从 `@research/sdk-adapter` 或 `@research/storage-drivers` 导入。
2. **`packages/shared-types` 禁止包含环境副作用：** 不得出现 `window`、`fetch`、`localStorage` 或任何 Host/Node 专有 API。
3. **跨包导入必须通过公共入口：** 只允许导入包名（如 `@research/shared-types`），严禁通过相对路径跨包穿刺（禁止 `../../storage-drivers/src/...`）。

---

## 3. TypeScript 与安全门禁硬性约束

`tsconfig.base.json` 严格开启以下核心编译检查：
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "isolatedModules": true,
    "skipLibCheck": true
  }
}
```

### 核心编码与安全红线
1. **零 `any` 原则：** 禁用显式 `any`。解析外部 JSON、链上未知返回值或 `.json` 备份导入数据时，一律使用 `unknown` 并通过 `packages/shared-types` 的校验器收敛类型。
2. **统一 `Result<T, AppError>` 返回模型：**
   * `packages/sdk-adapter` 与 `packages/storage-drivers` 的所有异步业务方法统一返回 `Promise<Result<T, AppError>>`，禁止在业务逻辑中直接 `throw` 或静默吞错。
3. **11 条 `ExternalRequest` 沙盒白名单与超时保护：**
   * `packages/storage-drivers` 在执行任何外部 HTTP `PUT`/`POST`/`GET` 前，必须先通过 `validateExternalGatewayUrl()`，其允许列表 `ALLOWED_EXTERNAL_GATEWAY_PATTERNS` 必须与 `apps/social-hub/product.manifest.json` 100% 一致（覆盖 `arweave.net`、`*.arweave.net`、`uploader.irys.xyz`、`*.ipfs.w3s.link`、`*.mypinata.cloud`、`gateway.pinata.cloud`、`api.pinata.cloud`、`uploads.pinata.cloud`、`*.r2.dev`、`*.r2.cloudflarestorage.com`、`*.workers.dev`）。
   * 外部网关 `GET` 请求必须带 `4.5s AbortSignal.timeout`，防止失效网关拖慢发现广场。
4. **零链上大文件与账户隔离存储：**
   * 禁止二进制媒体/图片/视频上链（`putBlob` 无 BYOS 时直接返回错误），无 BYOS 时的体验纯文本回退 `putContentBlob` 硬封顶 `ONCHAIN_TRIAL_BLOB_MAX_BYTES = 8192`（8 KB）。
   * `LocalKvStore` 中所有用户空间、草稿、文章、笔记及 BYOS 凭据键必须经 `AccountScopedLocalRepo` 按 `acct:<ss58>:*` 隔离，绝不跨账户串读或把 `authorizationToken` 写入链上。
5. **纯函数与不可变更新：** 优先使用 `readonly` 字段，更新 `SpaceManifestV1` 时返回新对象而不原地变更旧引用。

---

## 4. 命名规范与单文件 300 行上限

| 类别 | 命名规范 | 说明 |
| :--- | :--- | :--- |
| 普通 TS 模块/工具文件 | `kebab-case.ts` | 例如 `byos-migration.ts`、`local-kv-store.ts`、`space-storage-ops.ts` |
| React 组件文件 | `PascalCase.tsx` | 例如 `StorageSovereigntyCard.tsx`、`PublishedItemsCard.tsx` |
| 类型与接口 | `PascalCase` | 版本化后缀（如 `SpaceManifestV1`、`UserByosStorageSettingsV1`） |
| 常量与枚举键值 | `UPPER_SNAKE_CASE` | 例如 `STATEMENT_MAX_BYTES = 512`、`ONCHAIN_TRIAL_BLOB_MAX_BYTES = 8192` |
| 测试文件 | `*.test.ts` / `*.test.tsx` | 置于各包 `test/` 目录下 |

### 单文件行数上限（Context-Friendly File Size）
* **硬性上限：单个源码文件不得超过 300 行（含空行与注释）。**
* 任何接近 260 行的模块必须按单一职责拆分为独立 helper/组件（例如将存储操作抽至 `space-storage-ops.ts`、已发布清单抽至 `PublishedItemsCard.tsx`），确保任何 Agent 读取文件时无需多次截断。

---

## 5. 测试与提交前验证门禁（Testing & Verification Gates）

1. **基础包单测 + 全 UI 流程单测先行：** 每个底层包（`shared-types` / `sdk-adapter` / `storage-drivers` / `space-registry`）及 `apps/social-hub` 均有 `vitest` 用例。
2. **本地全量门禁命令：** 每次代码或配置改动后，必须在根目录运行并通过：
   ```bash
   npm run build && npm run typecheck && npm run test
   ```
3. **真实 Rust-WASM Host 全交互 E2E：** 涉及前端交互、存储上传/迁移、签名前端流或 Host 导航的改动，必须在 `scratch/host-e2e` 中跑通真实三代 Host（`0.21` / `0.29` Desktop / `0.31` `dev-dot.li` + `m1-byos-sovereignty-host`）全量点击断言后，方可发布至 `dotversehub30.dot`。
