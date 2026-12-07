# DotVerse 本地 PPN 复跑与交接手册

**接手先跑第 1 节的只读检查。** 若本地链和原有合约仍在，直接复跑测试；无需重建链、重发 Bulletin、重生成签名栈或打开公共 Devnet。历史验收和报告见 [THREE_PLATFORM_QA.md](./THREE_PLATFORM_QA.md)，项目状态见 [PROGRESS.md](./PROGRESS.md)。

## 1. 恢复会话：先确认现场

在 Linux 的 DotVerse 仓库根目录执行：

```bash
tmux ls
adb devices -l
adb forward --list
adb reverse --list
node scripts/qa-ppn-health.mjs
curl -fsS http://127.0.0.1:8092/readyz | jq -r '.status'
```

当前接续状态（2026-12-02）：PPN `0.19.1` 仍在 `dotverse-ppn-native`，五条链的最终高度都前进，身份服务返回 `ready`。`dotverse-device-host`（15179）、`dotverse-native-stack`（15180）和 Linux 原生宿主（19422）仍可用。Mac 测试 Chrome 的 `19224` 可达，Mac 原生 QA 转发 `19423` 和 Android Chrome 转发 `19223` 不可达；Android USB 在线，但 ADB 转发表已空。下次重新确认，不把这些端口视作永久在线。

| 层级 | 最近证据 | 下一步 |
| :--- | :--- | :--- |
| 仓库门禁 | `npm run verify:local`：100/100 | 任意业务代码改动后复跑 |
| 浏览器 WASM Host | Linux / macOS / Android 各 12/12；每端 2 项真实本地链社群读写，另 10 项用夹具 | 常规回归用这条路径；不等 Android 原生构建 |
| 本地 PPN 原生 Desktop | Linux / macOS 各 5/5；Mac 测试账号建群 → Linux 回读；Linux 拒绝 `ChainSubmit` → 未写链 | 这是双桌面巡检和局部真链证据，手机钱包、BYOS、P2P 等仍未全量验收 |
| 本地 PPN 原生 Android | 未接通；现装 build 69 无 `polkadotapp://stack` Activity | 继续第 6 节的独立 debug 构建 |

**2026-12-05 更新：** 独立 Android QA 包已接通，三端原生只读和双向聊天通过，Android 在读状态与 512B 边界通过。两台桌面配对和手机批准、拒绝均通过，独立回读本地 Asset Hub 最终块 `42460`。Linux 首次超时后，重载隔离宿主并在前台确认账户恢复后复跑成功。当前实测见 [PROGRESS.md §36](./PROGRESS.md#36-2026-12-05-android-跨端收件与-macos-远程钱包f-02f-07f-20)，上表是 12-02 快照。

## 2. PPN 启动、重连与端口

本机 `~/.ppn` 软链到 `/tmp/opencode/dotverse-ppn`；链状态在 `data/`，二进制和链规范在 `bin/`。会话关掉后先复用 `tmux`；只有已确认原进程停了才重新启动。保留 `data/`，不要使用 `--clean`、`--ephemeral`、`--regenerate` 或删除工作目录来处理启动超时。

```bash
# 从仓库根目录执行。仅在当前 PPN 未运行时启动：
tmux new-session -d -s dotverse-ppn-native \
  'GITHUB_TOKEN="$(gh auth token)" npx --yes --package polkadot-cli@1.25.0 --package @parity/ppn@0.19.1 ppn start --no-pin-products --node-verifier none'

# 查看日志；前台附加时用 Ctrl-b d 离开，避免 Ctrl-C 停链
tmux attach -t dotverse-ppn-native

# 看到网络启动后，再从另一终端确认最终高度和 DUB
node scripts/qa-ppn-health.mjs
curl -fsS http://127.0.0.1:8092/readyz | jq -r '.status'
```

- 这个重启命令保留原状态，实际一次约 288 秒。Zombienet 指标检查曾导致超时停机，所以用了 `--node-verifier none`；**必须另跑五链最终高度探针**。偶尔端口先开、链仍未最终确认，需要等启动日志后重试。
- 新机器优先按 [Parity `previewnet-engine`](https://github.com/paritytech/previewnet-engine) 使用 Node 24+ 与 Ubuntu 24.04 或上游容器。旧 Ubuntu 22.04 (`glibc 2.35`) 的已验证兼容办法：该机的 `bin/zombie-cli` 是包装脚本，通过 PPN 目录下的 `glibc239/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2` 和对应库加载 `bin/zombie-cli.real` (`0.4.15`)，没替换系统 libc。该 npm 启动器有子进程未沿用 `PPN_HOME` 的历史问题，所以本机复用 `~/.ppn` 入口。备份或迁移时要保留实际目标目录，不只保存软链。
- 启动脚本的 `✓ dot CLI present` 只检查命令名。本次当前 shell 的 `/usr/bin/dot` 是 Graphviz。首次 bootstrap 或调试 `dot` 子任务时把上游 `polkadot-cli` 的 `dot` 放到 PATH 前面并检查 `dot --version`；重连现存实例无需为此重装。`gh auth token` 只在启动命令中注入环境，不写进仓库或报告。
- 本机也用 `dotverse-ppn-resume.service` 作为启动器，`RuntimeMaxSec=90min`。先查 `systemctl --user is-active dotverse-ppn-resume` 和 `journalctl --user -u dotverse-ppn-resume`；日志说达到运行上限时，仍从同一份 `~/.ppn/data` 恢复，**不要同时运行本节的 tmux 和 systemd 两种启动器**。启动日志为 `/tmp/opencode/dotverse-native-config/ppn-dec05.log`。

| 服务 | Linux 本机端口 |
| :--- | :--- |
| Relay / People / Asset Hub / Bulletin / Web3 Storage RPC | `10000 / 10010 / 10020 / 10030 / 10040` |
| PPN Dashboard、签名源描述符、链规范 | `8090`；描述符 `/.well-known/trinity-stack.json` |
| DUB 身份服务、Asset Hub EVM RPC、IPFS 网关 | `8092 / 8545 / 8080` |
| Vite 测试页面、共享 WASM 测试宿主、原生签名栈服务 | `5178 / 15179 / 15180` |

保持 PPN 在受信任的本地环境；设备通过 SSH/ADB 转发访问回环地址。测试链域名 `dotversehub30.testnet`、`app.dotversehub30.testnet` 与公共 Devnet `dotversehub30.dot` 是不同记录。

## 3. 日常自动化与本地合约

依赖缺失才安装（根目录和 `scratch/host-e2e` 各有锁文件）。Playwright 会启动根目录 `127.0.0.1:5178` 的 Vite，不要再手工起一个。

```bash
npm ci
npm ci --prefix scratch/host-e2e
npm run verify:local
DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e

# 需要带上 PPN 的两项集成用例时：
DOTVERSE_PPN_REGISTRY=0xdc64a140aa3e981100a9beca4e685f962f0cf6c9 \
  DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e
```

**复用现有 `SpaceRegistry`：** `0xdc64a140aa3e981100a9beca4e685f962f0cf6c9`，部署于本地 Asset Hub 块 `19885`，有 `PPN QA circle` 种子。只有换网或确认合约丢失，才在五链健康后运行 `node scripts/qa-ppn-space-registry.mjs --write-local`。它会部署新合约并验证指针创建/更新、分页、公开加入、PoP/重复/满员拒绝；从输出取新地址供 `DOTVERSE_PPN_REGISTRY`，并在原生隔离构建中同步替换。旧地址 `0x5fbdb2315678afecb367f032d93f642f64180aa3` 是更早的历史夹具。未设置环境变量时，PPN 用例跳过。

**实际链上覆盖：** `ppn-circles-host.spec.mjs` 根据本机 Trinity 描述符核对资产链、People、Bulletin 的链名与 genesis，然后以 WASM Host 读取社群、签名建群、等待最终确认并独立回读。其他 Host 用例覆盖授权拒绝、同步冲突、切换空间、草稿、三种创作、Markdown、备份、512B 与目录重连，但其业务链状态、存储或权限应答由夹具提供。

## 4. 三设备浏览器运行方式

只跑 Linux 不需要共享宿主。Mac 和 Android 的 Playwright 使用工程自己的测试 Chrome 实例，通过 CDP 驱动，不与原生 Polkadot 的调试端口混用。

```bash
# 在仓库根目录启动远端浏览器会访问的共享宿主（目前已有该 tmux 会话）：
tmux new-session -d -s dotverse-device-host -c "$PWD/scratch/host-e2e" \
  "node --input-type=module -e 'import {createTestHostServer} from \"@parity/truapi-host/testing/server\"; console.log((await createTestHostServer({port:15179})).url)'"
curl -fsS http://127.0.0.1:15179/ -o /dev/null
```

- **Mac：** 以独立 `--user-data-dir` 启动 Chrome（历史使用 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless --no-first-run --remote-debugging-port=19224`，另传独立 profile）。使用已授权的 SSH 登录，`-L 127.0.0.1:19224:127.0.0.1:19224`；通过 `-R` 把 Mac 回环的 `5178`、`15179`、`10010`、`10020`、`10030` 分别转发到 Linux 回环同号端口，`18080` 转到 Linux `8080`。本机用专用 key `~/.ssh/id_ed25519_mac_lan`；用 `-o ExitOnForwardFailure=yes`，已有监听先确认归属，别开重复转发。
- **Android：** 当前手机是 Redmi K30 5G（ADB serial `41f95a31`），Chrome Beta 包名 `com.chrome.beta`。确认设备在线，重连后恢复如下映射。若有多个设备，所有 `adb` 命令加 `-s`。

```bash
for p in 5178 15179 10010 10020 10030; do adb reverse tcp:$p tcp:$p; done
adb reverse tcp:18080 tcp:8080
adb forward tcp:19223 localabstract:chrome_devtools_remote
adb shell am start -a android.intent.action.VIEW -d http://127.0.0.1:18080/ -p com.chrome.beta
```

从 Linux 请求 `http://127.0.0.1:19224/json/version`、`http://127.0.0.1:19223/json/version` 验证 Chrome。以下命令**顺序**跑，避免抢占 Vite 的 `5178`：

```bash
export DOTVERSE_PPN_REGISTRY=0xdc64a140aa3e981100a9beca4e685f962f0cf6c9
DOTVERSE_CHROMIUM_PATH=/usr/bin/google-chrome npm test --prefix scratch/host-e2e
DOTVERSE_DEVICE_CDP_PORT=19224 npm test --prefix scratch/host-e2e
DOTVERSE_DEVICE_CDP_PORT=19223 npm test --prefix scratch/host-e2e
unset DOTVERSE_PPN_REGISTRY
```

报告分别是 `reports/host-e2e-results.json`、`reports/host-e2e-results-19224.json`、`reports/host-e2e-results-19223.json`，重跑会覆盖，本地忽略文件应另行保留。三端只巡检已发布资产时可用 `node scratch/host-e2e/ppn-device-smoke.mjs <CID> <入口JS文件名> linux:8080 macos:18080:19224 android:18080:19223`；它只检查包加载、四页签、布局、语言与主题。

## 5. 本地发布与原生桌面复跑

### 已有产物和重发条件

| 构建 | CID / 入口 | 用途 |
| :--- | :--- | :--- |
| v2.1.8，仓库构建 | `bafybeihqamcilifgnfmmntmltlwgpmwxbuuwklcuxsrxsrnepzhb3meysm` / `index-b3PFC_nK.js` | 已跑过三设备浏览器取包；原生 PPN 的社群读链失败，因为它还请求公共 Devnet genesis |
| v2.1.9，仅本地 QA | `bafybeicfyytk4hp4m63bk4i655wy5yman6bjksbwu4phvyply6hdlc7enm` / `index-DoDl8w5N.js` | 上一版本地包；双桌面巡检通过 |
| v2.1.10，仅本地 QA | `bafybeidsor77bt4vaj5sz4cj2aoalctncuwrga4k6uatsf6pt3p7cen6oi` / `index-B1VKqXKf.js` | 当前本地主域及 `app.`；增加真实 `.testnet` 子域绑定 |
| Pocket QA worker 0.1.0 | `bafybeiaiexbf7iy54f53okwf3kdcuz4dys7ifgvl3h5q5ifeygbmlghnmy` / `worker.js` | `worker.dotversehub30.testnet`，原生卡片添加、渲染、移除已验 |

用仓库锁定版 `npx --no-install dotns`（1.1.1）回读，系统全局 0.8.0 会选错合约或 Bulletin 签名路径。五链健康后、在对应构建目录执行。以下只读函数显式把环境和 RPC 限定到本机；CLI 的预设 genesis 是公开 Previewnet，只有确认本地节点后才为这条命令开启覆盖。`//Alice` 仅为 PPN 公共测试身份。

```bash
ppn_dotns() {
  DOTNS_SKIP_CHAIN_CHECK=1 DOTNS_KEY_URI=//Alice npx --no-install dotns "$@" \
    --env previewnet --rpc ws://127.0.0.1:10020 --json
}
ppn_dotns content view dotversehub30.testnet
ppn_dotns content view app.dotversehub30.testnet
ppn_dotns text view app.dotversehub30.testnet executable
```

只有需要发布新本地 QA 构建时才执行下面的本地写入。先完成对应构建并确认已经注册的本地两个名字；`CID` 取上传输出的 `.cid`，`EXECUTABLE_JSON` 取已回读的 `executable` 更新版本号，保持其他字段。

```bash
ppn_dotns bulletin upload ./apps/social-hub/dist --bulletin-rpc ws://127.0.0.1:10030 \
  --force-chunked --no-history
ppn_dotns content set dotversehub30.testnet "${CID:?先核对本地新 CID}"
ppn_dotns content set app.dotversehub30.testnet "$CID"
ppn_dotns text set app.dotversehub30.testnet executable "${EXECUTABLE_JSON:?先确认本地应用版本}"
```

再执行三条回读，并用 `http://127.0.0.1:8080/ipfs/<CID>/` 检查入口与实际 JS。CLI 有时会顺便检查公开网关并提示未解析；本地包以本地 RPC、IPFS 和设备实际加载的 JS 为准。若是全新 PPN，先用 `dotns register domain --help`、`dotns register subname --help` 及本地 RPC 建好 `.testnet` 两条记录；子域 `--owner` 实测要用映射后的 H160。不要在复跑时重新注册或改公网记录。

真实子域回读：`node scripts/qa-ppn-subnames.mjs --read-local androidqa` 同时读取 DotNS owner、resolver、内容哈希及 `SpaceRegistry` 目录。`--deploy-local` 生成用于隔离 QA 的 registrar；部署地址记入隔离构建并由本地父域持有人 `delegate set` 才可运行。已登记的子域可直接用回读模式核验。Pocket 复跑先查根域 `manifest` 与 `worker.` 的 `executable`，并确认三处 resolver 已指向内容解析器（`--wire-pocket-local` 仅写指定本地链）。安卓冷启后在已授权 QA 包打开 `polkadotapp://pocket/add?product=dotversehub30.testnet&card=dotverse-space-card`，批准后看到 `Live DotVerse Pocket worker`；长按卡片并确认移除。需要重新构建 worker 时执行 `node scripts/qa-ppn-pocket-build.mjs`。

个性化候选产物：`/tmp/opencode/dotverse-native-product/apps/social-hub/dist`（`index-CDKJjxnK.js`）和 `/tmp/opencode/dotverse-pocket-integrated`。`npm run build:pocket` 为规范仓库生成相同结构的 worker（布局和 SDK 版本相同，域不同）。恢复五链最终高度后，将候选 App 与 worker 分别上传至既有 `app.` / `worker.` 记录并更新各自的 `appVersion`，然后从 Android 产品内「生成 Pocket 知识名片卡 → 添加到 Pocket」复测。在查看或重建隔离 App 前，先按第 5 节生成本地 Asset Hub 描述符和地址，再把 `scratch/qa-ppn-subnames/native-product.patch` 应用到隔离产品目录（`git apply --unidiff-zero`）；不要应用到主工作树。

### 恢复既有原生宿主

- Linux 隔离宿主的构建目录 `/tmp/opencode/dotverse-desktop-upstream`，`tmux` 会话 `dotverse-native-linux` 和 profile `/tmp/opencode/dotverse-ppn-linux-profile`；Mac 隔离 Electron 应用和 profile 在 `/tmp/dotverse-native-ppn.W6Dfe6`，原生 CDP `19423` 经 SSH 转回 Linux `19423`。两个桌面端都是 Electron `45.5.0`、上游 `polkadot-desktop-community@3f9498e`。Mac 除链 RPC，还需转发 `8090/8092/15180` 和 Smoldot 的 `30333`～`30337` 到 Linux 同端口。
- 宿主已内置与 `previewnet.link` 匹配的签名包。`/tmp/opencode/dotverse-native-config` 有 `previewnet.json`/`.link` 和 `desktop-build.tgz`；只需恢复转发或宿主时保留原签名。`qa-ppn-native-config.mjs --serve` **每次生成新公钥**，如果重新生成，已有客户端的信任指纹不会自动更新；需重新用官方 `trinity-stack@0.4.0` 验签打包。
- 需要重建时按 [隔离构建改动清单](./THREE_PLATFORM_QA.md#2026-12-01双桌面原生-ppn-与-android-阻塞) 操作。宿主通过 `VITE_ENVIRONMENTS` / `VITE_DOTVERSE_PPN_CONFIG` 接本地栈，并在宿主 CSP 放行精确回环端口；产品独立副本 `/tmp/opencode/dotverse-native-product` 需同时换生成的 `ppn_asset_hub` 描述符和本地 DotNS / `SpaceRegistry` 地址。只替换其中一侧不能通过社群读链，别反复重发原 `v2.1.8` 构建。临时目录不属于仓库，如迁移机器先保存其中产物或按记录重建。

如果仅 `15180` 服务停了，且签名包仍与宿主同一套 PPN，可原样服务先前的公开签名包，再核对 `previewnet.link` 指纹；无需重新签名：

```bash
tmux new-session -d -s dotverse-native-stack -c /tmp/opencode/dotverse-native-config \
  "node -e 'const b=require(\"node:fs\").readFileSync(\"previewnet.json\"); require(\"node:http\").createServer((q,r)=>q.method===\"GET\"&&q.url===\"/descriptor.json\"?r.writeHead(200,{\"content-type\":\"application/json\"}).end(b):r.writeHead(404).end()).listen(15180,\"127.0.0.1\")'"
```

原生宿主打开 `polkadot://dotversehub30.testnet/` 在前台后跑只读巡检：

```bash
CDP_PORT=19422 QA_TARGET=polkadot://dotversehub30.testnet npm run qa:patrol
CDP_PORT=19423 QA_TARGET=polkadot://dotversehub30.testnet npm run qa:patrol
```

通过标准：`index-DoDl8w5N.js`、`adapterMode: host`、有真实社群、严格巡检 5/5。现有证据为 `reports/desktop-qa-patrol-1796131334338.json`、`reports/desktop-qa-patrol-1796131334405.json`；链上 `QA Native Mac` 的 ID 为 `0x4e76c495a0e4d3b5028eb28c762a8361b25f427604afe131af82254d5c939ed2`，PPN Asset Hub 最终确认块 `21178` 独立验证。若需最终证据，优先用 PAPI `ReviveApi.call` 明确绑定 `getFinalizedBlock()` 的哈希；曾有 EVM RPC 用 `blockTag: 'finalized'` 的首次回读没读到该记录。`9222`、`19222`、`9223` 是公共 Devnet 的旧原生巡检端口，不是本地 PPN 验收口径。

PPN 重启可能改变 Relay 的轻链规范摘要，即使 genesis 和合约数据完全相同。若隔离 Desktop 打开测试域名报找不到产品，先确认本地 IPFS 和远端的 SSH 转发，再为**隔离 QA profile**选用本地 RPC；已验证设置 `polkadot_pb:network-connection_value` 为 `{"preference":"rpc","overrides":{}}` 后重载宿主，Linux 和 macOS 无需重发 DotVerse 包即可重新读到 Android 创建的社群。Android 若需恢复 CDP，取 `adb -s 41f95a31 shell pidof dev.dotverse.ppn.debug` 后用 `adb forward tcp:19424 localabstract:webview_devtools_remote_<PID>`，打开 `polkadotapp://app.dotversehub30.testnet/` 进入原生 WebView。

已有三个原生产品页面与本地 PPN 时，运行 `node scratch/host-e2e/ppn-native-reader.mjs` 复跑 Android 发布的测试文章；也可只指定在线端，例如 `node scratch/host-e2e/ppn-native-reader.mjs 19422 19424`。脚本核对本地链、实际 JS、清单验签和展开的 Markdown 正文；被测页面将导航至 `?space=androidqa.dotversehub30.dot`。在发现页验非 PoP 的这份本地样本时，需关闭默认的「仅真人」过滤，不需要改链上认证或重发文章。

2026-12-04 Mac 局域网地址变更后，旧 `19423` 仍显示监听但请求超时。优先查询 `jons-mac-mini.local`，沿用原已知 SSH 主机密钥核实设备；只移除已确认失效的 QA SSH 转发，再接回 `19423` 及 PPN 回环端口。恢复后无需重新发布或重建 APK，`ppn-native-reader.mjs` 三端同轮通过。

**原生聊天与在读复跑：** 五链健康后，让三个独立 QA 产品页打开测试域名。若桌面目录超时，先重载隔离宿主；Linux 在其他工作区时需把 QA 窗口切到前台，目录暂停后台读取。脚本仅对指定本地构建生成短期测试消息，先确认 People genesis 和独立 RPC 订阅已就绪，再检查两台接收端的 UI：

```bash
node scratch/host-e2e/ppn-native-statement.mjs --send-local chat 19424
node scratch/host-e2e/ppn-native-statement.mjs --send-local presence 19424
node scratch/host-e2e/ppn-native-statement.mjs --send-local chat-limit 19424
# 已配对、已分配产品配额的桌面可把 sender 改为 19422 或 19423。
```

`storedMs` 为独立 People 订阅确认；`visibleMs` 为各端的 UI 检测时间。发送端本地回显不能证明已投递。手机新配对在 People 上需要可用 LitePeople 环根和 pipeline 1；配对后先逐台在手机确认 Statement Store 产品配额，再重新发送。两个分配提示重叠时可能导致 `ResourceAllocationRequestContext is not set`，本轮重开原 QA 包后逐个批准即可继续。Mac 请求签名时先核对桌面审阅为 `Asset Hub Local`，点 `Continue` 后才会在 QA 手机看到 `Revive.call`。

## 6. Android 接续：已排除的路径与验收标准

1. **别再尝试让当前 APK 导入签名栈。** build 69 实测 `No activities found`；Parity [#2254](https://github.com/paritytech/trinity-user-agents/issues/2254) 仍在跟踪非发布版导入，[#1968](https://github.com/paritytech/trinity-user-agents/pull/1968) 只做打包内置，[#1904](https://github.com/paritytech/trinity-user-agents/issues/1904) 跟踪钱包、聊天、身份等仍走的应用配置。`adb reverse` 只提供传输，`Open dev server` 只换页面，公共 nightly 不会因此换到本地链。
2. **下一项开发就是独立 debug 构建。** 上游在 `/tmp/opencode/dotverse-trinity-upstream`，前次尝试的提交是 `b9960fa`。本机 JDK 21 已装在 `/tmp/opencode/dotverse-native-config/zulu21.50.19-ca-jdk21.0.11-linux_x64`，SDK 在 `$HOME/Android/Sdk`；切换 JDK 21 后 `:app:assembleVanillaDebug` 的 Gradle convention 已编译，停在 `Missing secret 'APPLICATION_ID'`。独立包名与自有开发签名可参照 [PCF 部署指南](https://github.com/Polkadot-Community-Foundation/polkadot-android-community/blob/main/docs/DEPLOYMENT.md)；沿用 Firebase 需测试项目的 `google-services.json`，纯本地方案需实现 debug-only 应用配置入口及测试身份恢复。现有桌面配置 JSON 是参考，不可直接当作完整 Android 配置。
3. **接入成功的门禁：** 包可旁装，核对 Asset Hub、People、Bulletin genesis，确认身份读写走本地 DUB、设备确实加载本地 DotVerse 包并恢复本地测试身份。随后用手机原生钱包分别批准与拒绝，独立读链确认，再按 [三端覆盖矩阵](./THREE_PLATFORM_QA.md#功能覆盖和待补矩阵) 补建站、跨端同步、PoP/P2P、BYOS/密文和 Pocket。浏览器 12/12、原生桌面 5/5 和内置测试账号都不能替代这项门禁。

记录测试时保留实际构建入口、链 genesis、报告路径与写入回执。测试账号只用本地临时身份；交接文档不保存令牌、账号私钥、签名栈私钥或自有存储凭据。

## 7. Android 调试包构建与安装

已在隔离的 `/tmp/opencode/dotverse-trinity-upstream`（`b9960fa`）应用 `scratch/android-ppn/b9960fa.patch`，无需再次修改这些源码。迁移到同一版本的干净副本时，在 DotVerse 根目录使用 `git -C /tmp/opencode/dotverse-trinity-upstream apply --unidiff-zero "$PWD/scratch/android-ppn/b9960fa.patch"`。已有运行进程先看 `tmux ls` 和 `/tmp/opencode/dotverse-native-config/android-online.log`。编译会下载 Android 依赖并构建宿主 ARM64 Rust/UniFFI；首次较慢，`DOTVERSE_ANDROID_VERBOSE=1` 可以定位当前任务，`DOTVERSE_ANDROID_OFFLINE=1` 仅在已预热依赖时使用。

**2026-12-05 使用修复签名扩展选择与 PGAS 资产配置的 APK，优先复用手机测试身份。** `dev.dotverse.ppn.debug` APK 已安装并登录 `dotverseqa.01`；手机直发批准/拒绝和 macOS 远程请求证据见 [PROGRESS.md](./PROGRESS.md) 第 33、36 节。不要重新注册或清应用数据。当前 APK SHA-256 为 `9ee58d5ab716106eb375b6d2eb869735cab40ee712f057e4f5eade2197dc9c5f`，构建日志 `/tmp/opencode/dotverse-native-config/android-signing.log`。

**2026-12-06 当前 APK：** SHA-256 `f86434a6268fe5f50434b75cab30f7976b6c41e5a6d5df6de5336261ccb87c4b`；加装 `scratch/android-ppn/allocation-single-prompt.patch`（用 `git apply` 与原 `b9960fa.patch` 分别应用），日志 `android-allocation.log`。复跑前先用 `qa-ppn-health.mjs` 检查真正的最终高度；若 Relay 卡在 `19454`，且 `grandpa_roundState` 有 prevotes 无 precommits，先排查候选数据可用性。`DUB ready` 和 Statement Store 能收件都不能替代最终确认检查。

`qa-ppn-android-assets.mjs` 要求本地 Asset Hub 已存在 PGAS，读取 runtime asset ID，并以钱包目录索引 `4` 打包；它也会从 V16 元数据确定 `AsPgas` / `AsResources` 的 pipeline。若换成尚未初始化的隔离 PPN，只有确认本地 Asset Hub genesis 与签名描述符一致且 `Assets.Asset(Pgas.PgasAssetId)` 不存在时，才执行以下初始化。当前资产已在最终块 `41866` 回读，无需重复写入：

```bash
npx --yes --package polkadot-cli@1.25.0 -- dot tx.Pgas.create_pgas_asset \
  --general --chain paseo-asset-hub --rpc ws://127.0.0.1:10020
```

PGAS 的证明还要求 Asset Hub 接收到 People 环根。只在新建隔离 PPN 中，核对 People genesis、确认订阅尚未启动且 `MembersNotifier.SubscriptionWhitelist(1500)` 与本地 Asset Hub 的实际 para ID、目标 pallet、集合配置匹配后，执行 `dot tx.MembersNotifier.subscribe_whitelisted 1500 --general --chain paseo-people --rpc ws://127.0.0.1:10010`。当前订阅已最终确认（People `42069`），Asset Hub 最终块 `42025` 独立验证 `MembersSubscriber.Subscription=Active` 且 LitePeople ring 0 根存在，无需重复。批准远程交易时的 Smart contract allowance 可在此基础上落链。

```bash
node scripts/qa-ppn-android-assets.mjs /tmp/opencode/dotverse-native-config/android-stack-current \
  /tmp/opencode/dotverse-native-config/android-assets --rpc-only-refresh
DOTVERSE_ANDROID_VERBOSE=1 bash scripts/qa-ppn-android-build.sh \
  /tmp/opencode/dotverse-trinity-upstream /tmp/opencode/dotverse-native-config/android-assets
```

如果日志长时间停在 `buildHostCdylib`，先查服务 cgroup 的 `memory.events` 和 `memory.pressure`；不要只看进程仍在就判断有进度。2026-12-02 在 PPN 停机、主机可用内存约 13 GiB 时，将同一运行中服务用 `systemctl --user set-property --runtime dotverse-android-resume.service MemoryMax=11G MemoryHigh=9G` 调整到 9／11 GiB，解除内存回收瓶颈。宿主动态库随即完成并进入 Kotlin 绑定生成。此额度只用于本机顺序构建，不作为低内存机器的通用配置。

构建完成再用以下命令验证开发签名、包名、ABI 和捆绑配置，恢复 USB 回环后安装并启动。脚本只接受 `dev.dotverse.ppn.debug`：

```bash
bash scripts/qa-ppn-android-install.sh 41f95a31 \
  /tmp/opencode/dotverse-trinity-upstream/hosts/android/app/build/outputs/apk/vanilla/debug/app-vanilla-debug.apk \
  /tmp/opencode/dotverse-native-config/android-assets
```

**内存压力下恢复构建：** 2026-12-02 09:39:54，`systemd-oomd` 终止 GNOME Terminal 进程组，连带终止 `tmux` 中的构建与 PPN。原数据及中间产物仍在；先单独完成编译，再恢复五链。已启动用户服务 `dotverse-android-resume.service`，查询 `systemctl --user status dotverse-android-resume` 或续编日志 `/tmp/opencode/dotverse-native-config/android-resume.log`。如需再起，先确认无同名运行进程，从仓库根目录执行：

```bash
systemd-run --user --unit=dotverse-android-resume --collect \
  -p "WorkingDirectory=$PWD" -p MemoryHigh=5G -p MemoryMax=7G -p MemorySwapMax=512M -p CPUQuota=300% \
  -p StandardOutput=append:/tmp/opencode/dotverse-native-config/android-resume.log -p StandardError=inherit \
  --setenv="PATH=$PATH" --setenv="HTTPS_PROXY=${HTTPS_PROXY:-}" \
  /usr/bin/bash "$PWD/scripts/qa-ppn-android-build.sh" \
  /tmp/opencode/dotverse-trinity-upstream /tmp/opencode/dotverse-native-config/android-assets
```
