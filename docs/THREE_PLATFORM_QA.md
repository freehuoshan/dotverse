# 三端联调与本地回归

从会话中断处接手，先读 [PPN 复跑手册](./PPN_QA_RUNBOOK.md)。本页按时间保留测试证据，下面的旧 CID、合约与调试端口不代表当前目标。

2026-11-30：三端原生宿主复跑线上 `v2.1.7`（`index-D6545wba.js`）；含本轮修复的 `v2.1.8` 构建已部署到隔离的 Parity PPN 本地链。历史验收见 [FEATURE_TRACKER.md](./FEATURE_TRACKER.md)，不能代替本轮复测。

## 本轮证据

| 环境 | 结果 | 证据 |
| :--- | :--- | :--- |
| Linux Polkadot Desktop `0.1.5` | 严格巡检 4/5：4 页签零溢出，UTF-8 计数及超限禁发通过，但社群列表为空。0 新网络错误、0 控制台错误、0 异常。 | `reports/desktop-qa-patrol-1796010089722.json` |
| Android Redmi K30 5G / Polkadot Dev `1.0.0` | 原生 WebView 巡检 5/5；四页签零溢出，社群列表读到 19 条，中文超限禁发通过。0 新网络错误、0 控制台错误、0 异常。 | `reports/desktop-qa-patrol-1796010080112.json` |
| macOS Polkadot Desktop `0.1.5` | 用专用 SSH key 恢复 `19222`。严格巡检 4/5：与 Linux 同样复现社群列表为空，其余通过，0 新网络错误、0 控制台错误、0 异常。 | `reports/desktop-qa-patrol-1796010090518.json` |
| 最新工作区、本地 Chromium | `npm run verify:local` 100/100；`@parity/truapi-host@0.29.0` 9/9（21.0s），含 390×844 移动视口。应用使用模拟链、账户与存储夹具。 | `reports/host-e2e-results.json` |
| Parity Product Preview Network `0.19.1` | Relay、Asset Hub、People、Bulletin、Web3 Storage 五条链最终区块增长；部署并读写 `SpaceRegistry`；本地 Bulletin、DotNS 和 IPFS 分发已跑通。 | 下方 PPN 回执与复跑命令 |

## 功能覆盖和待补矩阵

| 功能范围 | 本轮确认 | 仍需补测 |
| :--- | :--- | :--- |
| `F-01`～`F-06` 架构、Host、链索引、免费/独立域、重定向 | 本地构建、签名适配单测、两空间切换及导航回归；PPN 本地注册主域与应用子域，验证 `SpaceRegistry` 写读和 DotNS 内容记录。 | 三端原生钱包批准/拒绝、创作者从 UI 绑定独立域及旧域跳转。 |
| `F-07`～`F-08` PoP / 别名 | 随本地组件与适配层门禁运行；未重新连接真实 People Chain 验证。 | 三端核对认证状态刷新、未认证门禁和上下文别名。 |
| `F-09`～`F-15` 创作、加密、备份、跨设备同步 | 本地点击长文/短帖/视频、Markdown 导入、预览、备份、同步、两空间切换；草稿恢复及同标题草稿、空短帖、取消/合并/强制覆盖；单测覆盖不同内容结构、加解密和签名。 | 三端轮流创建、编辑、删除、导出/导入；用同一测试账户验算真实签名、密文和链指针；覆盖拒签、离线重连及还原后的状态。 |
| `F-16`～`F-17` BYOS / 媒体 | 本地存储门禁、R2 分片重试/取消、GDrive 超限、迁移及 `ps-node` 会话夹具；真实 Linux 与 Android 存储抽屉开合。 | 用隔离测试桶盖住直传/分片、播放与 Range、迁移、中断续传、远端清理与真设备保险箱恢复；自定义域 `V-06` 和公网 `ps-node`。 |
| `F-18`～`F-21` 发现、社群、P2P、索引 | 外域权限、模拟聊天/在读、512B 边界；PPN 合约创建和回读 PoP 社群；Android 真机 19 个社群，两台 Desktop 目录为空。 | 两台 Desktop 的原生目录 RPC；三端真实加入/门禁、双向聊天、断线重订、跟随与索引导出；`V-07` 真自定义域卡。 |
| `F-22`～`F-25` 共享阅读、界面、单包、Pocket | 三端已有构建四页签及主题/语言往返、新构建的 PPN 单包分发、Pocket 渲染树门禁。 | 最新构建三端原生阅读/分享、真实 Pocket 添加和撤销、最终发布回读。 |

## 复跑

在仓库根目录安装依赖后运行。Playwright 自行启动 `127.0.0.1:5178` 上的 Vite，日常 UI 修改可直接测试，不需要上传 Bulletin：

```bash
npm run verify:local
DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e
```

### Parity PPN 多链测试

使用 [previewnet-engine](https://github.com/paritytech/previewnet-engine) 的 `@parity/ppn`。先装好 Polkadot CLI 并确认 `dot --version` 不是 Graphviz。本机通过默认工作目录软链与临时 glibc 2.39 loader 运行 `zombie-cli 0.4.15`，解决了 npm 启动器子进程未继承 `PPN_HOME` 与 Ubuntu 22.04 的 glibc 2.35 不兼容问题；没有替换系统 libc。其他机器推荐 Ubuntu 24.04 或官方 `paritytech/previewnet-engine:v0.19.1` 容器。PPN 的开发节点仅放在受信任本地网络，勿向公网发布 RPC。

```bash
GITHUB_TOKEN="$(gh auth token)" npx --yes --package @parity/ppn@0.19.1 ppn start --no-pin-products
```

```bash
node scripts/qa-ppn-health.mjs
node scripts/qa-ppn-space-registry.mjs --write-local
```

- **本机运行**：`tmux` 会话 `dotverse-ppn-native`，数据在 `/tmp/opencode/dotverse-ppn`，Dashboard `http://127.0.0.1:8090`，Trinity 描述符 `/.well-known/trinity-stack.json`。最终高度复核：Relay 93→94、Asset Hub 101→104、People 114→117、Bulletin 50→51、Web3 Storage 43→44。
- **空间索引**：EVM 测试账户在本地块 `17` 部署 `SpaceRegistry` 到 `0x5fbdb2315678afecb367f032d93f642f64180aa3`；通过指针创建、更新、分页读回和 PoP 社群创建/回读。临时合约独立于本地 DotNS，原生应用还未切换到该合约。
- **发布与回读**：将 `apps/social-hub/dist` 写入本地 Bulletin（24 个数据块，CID `bafybeiatgitzqj7jwphoslrgyjp7yvmuy7j5zfugpzqixqqstb2kvj7x74`，交易索引回读 `[50,1]`，`bitswap_v1_get` 可读）；分别注册并关联本地 `dotversehub30.testnet`/`app.dotversehub30.testnet`，独立回读两记录指向同一 CID，应用 `executable.appVersion=[2,1,8]`。本地 IPFS 的 `index.html` 和 `/assets/index-D_fEaQGp.js` HTTP 200，字节与本地构建一致，从 `http://<CID>.ipfs.localhost:8080/` 在 Chromium 加载出 4 页签。
- **命令口径**：`dotns` 传 `--env previewnet --rpc ws://127.0.0.1:10020`；`bulletin upload` 另传 `--bulletin-rpc ws://127.0.0.1:10030`。CLI 预设是公开 Previewnet 的 genesis，先核对本地节点 genesis 与本机 Trinity 描述一致，再仅在该本地命令上设置 `DOTNS_SKIP_CHAIN_CHECK=1`。写入使用 PPN 的公开测试身份 `//Alice`，子域 `--owner` 实测必须传映射 H160。
- **仍未验收**：现有原生客户端尚未切到 PPN；Android 当前安装包无 `polkadotapp://stack` Activity。需要在兼容 Trinity stack 导入的宿主测试构建中接入本地 RPC 和本地 `SpaceRegistry`，才可把原生权限、手机签名与 P2P 算作本地三端 E2E。

### 2026-12-01：TrUAPI → PPN 社群读写

PPN 进程被 Zombienet 的节点指标超时停止后，保留原数据目录启动 `ppn start --no-pin-products --node-verifier none`。原测试合约仍在；`qa-ppn-health.mjs` 再次独立核对 **5/5** 条链的最终高度前进。关闭进程检查不代替此链上健康门禁。

```bash
DOTVERSE_PPN_REGISTRY=0x5fbdb2315678afecb367f032d93f642f64180aa3 \
  DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e
```

- 设定 `DOTVERSE_PPN_REGISTRY` 前，使用 `qa-ppn-space-registry.mjs --write-local` 在自己的 PPN 实例部署并获得带 `PPN QA circle` 种子的合约。集成测试校验 Asset Hub/People/Bulletin 的本地链名和 genesis，再用 Parity `@parity/truapi-host@0.29.0` 将宿主 RPC 路由到 PPN。无该变量时正常套件跳过 PPN 用例。
- `ppn-circles-host.spec.mjs` 点击 DotVerse 社群，检查已部署合约的 PoP 社群和 `ReviveApi_call`；其次给隔离 Host 测试账号发放本地 PAS，点击创建公开社群，断言真实 `createTransaction` 审阅、最终确认和独立 EVM RPC 回读的创建者与宿主账号相符。最近回读 ID `0x3a32283ccccc38a1d13a6b07c3839e1e70d3dec69a9a46184a175f7d14225955`。应用使用测试夹具绑定本地合约，仍未达到原生手机签名、PoP 认证或真实 P2P 聊天验收。
- `npm run verify:local` **100/100**，整套 Host E2E（含两项 PPN 状态用例）**11/11（1.1 分钟）**。本轮是本地测试和只读现网巡检，未发布新的公共 Devnet 构建。
- 同轮原生 `v2.1.7`：Android **5/5**，约 `2.1s` 出现 `19` 个社群；Linux、macOS 均 **4/5**，在社群页分别等待 `36.0s` / `36.7s` 仍为 `0`。独立 Dwellir Devnet RPC 对同一公开 `SpaceRegistry.listCircles(0,50)` 返回 `19`，Turboflakes 探针 `17s` 超时，因此合约数据仍在，Desktop 的链读取路径仍需定位。巡检报告（Android/Linux/macOS）：`1796091119107` / `1796091129503` / `1796091130709`。

原生对照巡检（只读，不发聊天或交易）：

```bash
QA_TARGET=polkadot://app.dotversehub30.dot npm run qa:patrol
CDP_PORT=19222 QA_TARGET=polkadot://app.dotversehub30.dot npm run qa:patrol
CDP_PORT=9223 QA_TARGET=https://dotversehub30.dot/ npm run qa:patrol
```

Android 使用 `polkadotapp://app.dotversehub30.dot/` 打开页面后，以 `adb forward tcp:9223 localabstract:webview_devtools_remote_<PID>` 接原生 WebView。macOS 使用 `ssh -i ~/.ssh/id_ed25519_mac_lan -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes -fN -L 127.0.0.1:19222:127.0.0.1:9222 <macOS登录名>@<Mac地址>`。

### 2026-12-01：最新构建本地发布、三台设备用同一套 PPN

更新了本地的 `dotversehub30.testnet` 和 `app.dotversehub30.testnet`，回读 CID 均为 `bafybeihqamcilifgnfmmntmltlwgpmwxbuuwklcuxsrxsrnepzhb3meysm`，`appVersion=[2,1,8]`。本地网关入口 HTTP 200，`index-b3PFC_nK.js` 逐字节匹配。Linux Chrome 146、macOS Chrome 158、Android Chrome Beta 159 同包通过四页签、零横向溢出、语言与主题往返。两条本地 DotNS 内容交易：`0xda80f7493052522e879b980df0d95148698f9d9d2267326d452e4785e528b2a7`、`0xefc395e3790051b22a7ea9739114642d4836368e67b6348a3262178051b96be2`。

| 验收层 | Linux | macOS | Android |
| :--- | :--- | :--- | :--- |
| PPN IPFS 候选包浏览器巡检 | 通过 | 通过 | 通过 |
| `0.29.0` WASM Host 现有交互套件 | 12/12 | 12/12 | 12/12 |
| 上述套件中，读链和建群签名确实经过同一套 PPN | 2/2 | 2/2 | 2/2 |
| 原生 Polkadot 宿主接入本地 PPN | 未验收 | 未验收 | 未验收 |

本轮回归报告：`reports/host-e2e-results.json`、`reports/host-e2e-results-19224.json`、`reports/host-e2e-results-19223.json`。测试合约为 `0xdc64a140aa3e981100a9beca4e685f962f0cf6c9`；创建社群回读 ID 分别为 `0x1ac4adad1ee02b3b3da9264f8bf5662cdbcc337d08d6b1d5938ab5f9a521759f`、`0xa1e6abb2de4883f3be57537a3b5b82bb1a82aff30da97db172b2e36d7c95a2ca`、`0x967c84d1da506b7a413fdef8f7afc6fd880573a44b0cbb912a002aa1c4814335`。不把其他十项夹具场景的模拟存储、签名或聊天算成 PPN 真链证据。

远端浏览器复跑前：将 Mac 浏览器 CDP 通过 SSH 本地转发、Android Chrome 通过 `adb forward ... localabstract:chrome_devtools_remote` 转发到 Linux。用 SSH 反向回环转发或 `adb reverse` 把远端同号 `5178`（Vite）、`15179`（测试宿主）、`10020`/`10010`/`10030`（PPN）转回 Linux；IPFS 网关可将设备的 `18080` 转发到 Linux `8080`。不要使用用户原生宿主 CDP 端口来运行浏览器夹具。测试宿主固定端口可在 `scratch/host-e2e` 启动：

```bash
node --input-type=module -e 'import {createTestHostServer} from "@parity/truapi-host/testing/server"; console.log((await createTestHostServer({port:15179})).url)'
```

在仓库根目录顺序复跑（各轮共享 Vite 端口）：

```bash
export DOTVERSE_PPN_REGISTRY=0xdc64a140aa3e981100a9beca4e685f962f0cf6c9
DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e
DOTVERSE_DEVICE_CDP_PORT=19224 npm test --prefix scratch/host-e2e
DOTVERSE_DEVICE_CDP_PORT=19223 npm test --prefix scratch/host-e2e
node scratch/host-e2e/ppn-device-smoke.mjs bafybeihqamcilifgnfmmntmltlwgpmwxbuuwklcuxsrxsrnepzhb3meysm index-b3PFC_nK.js linux:8080 macos:18080:19224 android:18080:19223
```

**原生接续条件：** 现装 Android build 69 不接收 `polkadotapp://stack`；检查上游 `trinity-user-agents@def7fdc` 的 `TrUAPIStack.kt` 可见 nightly 也按环境取内置资产，官方 `docs/local-app-builds.md` 把 Android 真机构建放在上游签名 CI。Desktop 上游 `polkadot-desktop-community@3f9498e` 的环境配置同样验证栈是否内置。需要可加载本地签名栈的隔离客户端，并让 DotVerse 使用本地 genesis/`SpaceRegistry`/DotNS；随后用真实测试账户和隔离 BYOS 配置补本页的功能范围矩阵。

### 2026-12-01：双桌面原生 PPN 与 Android 阻塞

1. `node scripts/qa-ppn-native-config.mjs /tmp/opencode/dotverse-native-config --serve` 核对五链 genesis、链规范摘要并生成本地签名栈。通过 `trinity-stack 0.4.0 add previewnet <previewnet.link>` 将该签名栈安装到隔离的上游 Desktop 副本（副本若已有同名栈，先移除）。签名私钥仅在生成进程内，重新生成后需要重新捆绑。
2. `/tmp/opencode/dotverse-desktop-upstream`（`polkadot-desktop-community@3f9498e`）的临时改动：`src/domains/remote-config/gateway.ts` 从 `VITE_DOTVERSE_PPN_CONFIG` 读生成的 `desktop-remote.json`，保留原字段校验；`src/index.html` 的宿主 CSP 仅追加回环 `8090/8092/15180`。以 `desktop-environments.json` 为 `VITE_ENVIRONMENTS` 执行 `npm run build:e2e`。两个系统均用独立 `--user-data-dir`；Mac 经 SSH 回环反向转发链规范服务、RPC 及轻节点 `30333`～`30337`。
3. `/tmp/opencode/dotverse-native-product` 用 `npm exec --no -- papi add ppn_asset_hub -w ws://127.0.0.1:10020` 生成描述符；隔离副本的 `host-revive-client.ts` 使用该描述符，`dotns-utils.ts` 指向本地 DotNS 和 `SpaceRegistry` `0xdc64a140aa3e981100a9beca4e685f962f0cf6c9`。本地 Bulletin/DotNS 包 `[2,1,9]`，CID `bafybeicfyytk4hp4m63bk4i655wy5yman6bjksbwu4phvyply6hdlc7enm`，`index-DoDl8w5N.js` 已与本地网关逐字节对照。构建仍有 `.dot` 业务校验，建站等流程还需专门配置。

| 原生实测 | Linux | macOS | Android |
| :--- | :--- | :--- | :--- |
| 原生宿主从本地 PPN 取包 | 通过 | 通过 | 阻塞，未产出 APK |
| 原生 WebView 严格巡检 | 5/5 | 5/5 | 未运行 |
| 社群与 ChainSubmit | 拒绝后未写链；回读 Mac 创建的群 | 允许后以内置测试账号创建公开群 | 未运行 |

巡检 `CDP_PORT=19422 QA_TARGET=polkadot://dotversehub30.testnet npm run qa:patrol`，macOS 换 `19423`。报告 `reports/desktop-qa-patrol-1796131334338.json`、`reports/desktop-qa-patrol-1796131334405.json`。独立 PPN Asset Hub 最终确认块 `21178` 回读 `QA Native Mac` `0x4e76c495a0e4d3b5028eb28c762a8361b25f427604afe131af82254d5c939ed2`，确认没有 `QA Native Linux`。

Android build 69 实机对本地签名栈链接实测 `No activities found`。上游 `b9960fa` 的 `:app:assembleVanillaDebug` 使用 JDK 21 后 Gradle convention 编译成功，应用配置报 `Missing secret 'APPLICATION_ID'`；本机没有对应 `local.properties` 和 `app/google-services.json`。需要可旁装、内置本地 PPN 栈、支持测试账户登入的 `arm64-v8a` APK。手机钱包与三端真签名、建站同步、BYOS/密文、P2P 和 Pocket 均未全量验收。

### Android 本地 PPN：官方依据与实施路径

| 上游依据 | 对当前验收的影响 |
| :--- | :--- |
| [Parity #2254：测试工具导入签名栈](https://github.com/paritytech/trinity-user-agents/issues/2254)（开放）、[#1565：二维码/链接导入 RFC](https://github.com/paritytech/trinity-user-agents/pull/1565)（未合入） | 已安装的 nightly/debug 不能靠 `adb reverse`、debug menu、E2E hook 或点 `polkadotapp://stack` 切到本地 PPN。#2254 拟为非发布版从 adb 提供签名栈并统一路由，要求 RPC 模式。 |
| [Parity #1968：打包签名栈](https://github.com/paritytech/trinity-user-agents/pull/1968)（已合入）、[#1904：Android 使用栈配置](https://github.com/paritytech/trinity-user-agents/issues/1904)（开放） | APK 打包时可以换入本地 `previewnet.link`/`.json`；同时要让钱包、聊天、产品的 RPC、DUB、DotNS 与 IPFS 也使用本地配置。单换签名栈或单换 Remote Config 都不够。 |
| [官方设备预览构建](https://github.com/paritytech/trinity-user-agents/blob/main/docs/local-app-builds.md)、[官方 workflow](https://github.com/paritytech/trinity-user-agents/blob/main/.github/workflows/android-device-preview.yml) | `ci:android-device` 给上游分支签 `gpDebug` APK，产物保留 5 天；外部 fork 不继承 CI 配置。可通过上游协作请求 APK；用自有 Firebase 和开发签名自构建则可参照 [PCF 部署指南](https://github.com/Polkadot-Community-Foundation/polkadot-android-community/blob/main/docs/DEPLOYMENT.md)。 |
| [原生 Host Playground E2E](https://github.com/paritytech/trinity-user-agents/tree/main/e2e/host-playground#android)、[真机本地前端调试](https://github.com/paritytech/trinity-user-agents/blob/main/docs/dev-server-on-a-phone.md)、[CLI 本地签名主机](https://github.com/paritytech/trinity-user-agents/pull/1944) | 可借用上游测试账户恢复与 UI 驱动，或先用独立 `truapi-host --stack` 验证本地配对、签名和 P2P。`Open dev server` 只换页面来源，CLI 只替代签名主机，两者不计 Android 本地 PPN 全量验收。 |

**建议按 #2254 做独立 debug 构建。** 在隔离的上游副本使用自有本地开发签名和独立包名，使用 `qa-ppn-native-config.mjs` 的签名栈；为非发布版实现限定回环的本地网络配置。如果沿用 Firebase 启动路径，使用独立测试项目及匹配包名的 `google-services.json`；如果采用纯本地配置，需要单独验证启动和测试身份恢复，不能把达到 Gradle 编译等同于登录成功。用 `adb reverse` 将手机 `127.0.0.1` 转回测试机。首轮门禁：比对 Asset Hub/People/Bulletin genesis、从本地 IPFS 取包、恢复本地测试身份，再测手机钱包确认/拒绝和独立链回读。公开 APK 和生产钱包无需参与该步骤。
