# V2.0 统一协议、规范化验签与多设备身份兼容设计

> **对应任务：** Phase 2B（`T-04` ~ `T-06`）
> **上游借鉴：** `personal-space` 的 RFC 8785 受限 JCS 规范化、`state_digest` 防删改、离线恢复密钥与独立导出校验器设计
> **兼容承诺：** 100% 向下兼容 `v1.8.0` 及之前已发布的存量 `SpaceManifestV1` 与 `.json` 离线备份，**零存量用户数据损坏**。

---

## 1. 为什么需要协议加固（解决的真实隐患）

`v1.8.0` 当前清单签名存在三个生产级隐患：
1. **序列化不确定性：** 直接对 `JSON.stringify(unsignedManifest)` 签名，不同 JS 引擎或字段增减/键序变化会导致验签失败。
2. **弱回退与缺目录完整性摘要：** Host 无 `deriveEntropy` 时会回退为 `sha256("host-seal:...")` 非密码学哈希；且清单未对 `items` 集合生成顺序无关的 `stateDigest`，恶意网关/被篡改的中间缓存可能静默丢弃或替换某条记录而不易被离线校验器快速比对。
3. **缺少单调版本号与跨设备并发保护：** 仅靠 `updatedAt` 毫秒时间戳无法防止时钟回拨或设备 A/B 并发写入时的静默互相覆盖（Lost Update）。

---

## 2. 受限 JSON 规范化（DotVerse JCS Subset）

所有待签名对象统一通过纯函数 `canonicalizeJson(value)`（置于 `packages/shared-types/src/canonical-json.ts`，零外部依赖）：

1. **允许类型：** `boolean`、安全整数（`Number.isSafeInteger`）、不含孤立代理项（lone surrogate）的 UTF-8 `string`、`Array`、普通 `Object`（剔除值为 `undefined` 的可选属性）。
2. **禁止值：** `NaN`、`Infinity`、非整数浮点数、`BigInt`、孤立 Unicode 代理项、`function`/`symbol`——遇到一律返回 `Err('INVALID_SCHEMA')`，绝不静默丢弃。
3. **键序：** 所有对象按 UTF-16 码元升序（`Array.prototype.sort()` 标准字典序，与 RFC 8785 / `personal-space` 对齐）递归序列化，无多余空白。
4. **域分隔签名输入：**
   ```text
   M(type, payloadWithoutSig) = "dotverse:v2:" + type + "\n" + canonicalizeJson(payloadWithoutSig)
   ```
   * `type` 枚举锁定：`space.manifest`、`space.backup`、`space.rotation`（不同用途绝不串签，防跨协议重放）。

---

## 3. `SpaceManifestV1` 向下兼容扩展字段

在保持 `schemaVersion: 1` 不变的前提下，为 `SpaceManifestV1` 新增以下**可选扩展字段**：

```ts
export type ManifestSignatureSpec =
  | 'dotverse-jcs-ed25519-v2'
  | 'dotverse-jcs-sr25519-v2'
  | 'legacy-v1';

export interface SpaceManifestV1 {
  // ... 既有 v1.8.0 全部必填字段保持 100% 不变 ...
  readonly signature: string;

  // === V2.0 向后兼容协议增强字段（全部可选） ===
  /** 单调递增清单版本号（首次迁移设为 1，此后每次写入严格 +1），用于防回滚与跨设备冲突检测 */
  readonly manifestSeq?: number;
  /** 全部 items 的顺序无关完整性摘要：sha256("dotverse:v2:state\n" + sorted("<id> <contentHash> <visibility>\n")) */
  readonly stateDigest?: string;
  /** 签名算法规范；缺失时按 'legacy-v1' 兼容只读展示 */
  readonly signatureSpec?: ManifestSignatureSpec;
  /** 签发该清单的公钥（ed25519:<64hex> 或 sr25519:<64hex>），用于无需 Host 环境即可离线验签 */
  readonly signerPublicKey?: string;
  /** 可选离线第二恢复公钥（ed25519:<64hex>），用于主钱包/Product 域名变更时的身份继承声明 */
  readonly recoveryPublicKey?: string;
}
```

### 3.1 `stateDigest` 计算规则（防静默删改单篇文章）
对 `manifest.items` 中每一条记录拼接：
```text
<item.id> <item.contentHash> <item.visibility>\n
```
按标准字典序排序后拼接在 `"dotverse:v2:state\n"` 后，计算 SHA-256 输出 `sha256:<64位小写hex>`。
* 哪怕列表展示顺序重新排列，只要内容集合一致，摘要不变；
* 只要任意一篇文章被删、被增、哈希被改、或 `private` 被偷偷改成 `public`，`stateDigest` 立即失配！

### 3.2 客户端与独立校验器验签规则（严格分级）

| 清单形态 | 校验步骤 | 验签结果与 UI 展示 |
| :--- | :--- | :--- |
| **`signatureSpec === 'dotverse-jcs-ed25519-v2'`** | 1) 校验 `stateDigest` 与 `items` 逐一重算完全一致；2) 校验 `signerPublicKey` 格式为 `ed25519:<64hex>`；3) 构造 `M("space.manifest", rest)` 并用纯 `ed25519` 验签（拒绝非规范签名）。 | 通过 → `verified-v2`（绿色实心徽章）；任一步失败 → `tampered`（红色告警并拒绝信任！） |
| **`signatureSpec === 'dotverse-jcs-sr25519-v2'`** | 同上，且对 `<Bytes>` + `M(...)` + `</Bytes>` 做 `sr25519` 验签（对齐 Polkadot Host `signRaw` 包装规则）。 | 通过 → `verified-v2`；失败 → `tampered` |
| **无 `signatureSpec`（历史 `v1.8.0` 存量清单）** | 沿用现有 `verifySpaceManifestSignature` 校验结构与非空签名长度。 | 通过 → `legacy-v1`（柔和提示“旧版兼容格式，下次保存将自动升级至 v2 规范签名”） |

### 3.3 防回滚单调性校验（读者端 + 作者端）
* 本地 KV 按 `dotName` 记住已见过的最高合法版本号：`knownSeq[dotName] = { seq, stateDigest, seenAt }`。
* 读者/作者再次读取同一 `.dot` 空间时：
  * 若 `remote.manifestSeq < knownSeq.seq` → 标记 `rollback-detected`（**发出醒目警告，不静默覆盖本地高版本清单**，见 `VF-21`）。
  * 若作者端本机要保存新修改，先探测远端 `remote.manifestSeq > local.manifestSeq` → 触发**跨设备冲突对话框**（详见 `ADR-009` 与 `VF-22`）。

---

## 4. 独立离线导出校验工具（`scripts/verify-backup.mjs`）

借鉴 `personal-space` 的 `tools/verify-export.ts`，为 DotVerse 提供可脱离 Polkadot App、在任何 Node 环境下离线运行的校验器：

```bash
node scripts/verify-backup.mjs ./dotverse-backup-2026-11-25.json
```

**校验项清单：**
1. 验证备份 JSON 结构（`manifest`、`articles`、`bookNotes`、`extraDocs`），拒绝畸形数组或空壳；
2. 若存在 `manifest.signatureSpec` 为 v2，则**完整执行 JCS 规范化 + `stateDigest` 重算 + `ed25519`/`sr25519` 真密码学验签**；
3. 逐篇重算本地保存的正文文档 SHA-256，并与 `manifest.items[i].contentHash` 逐一比对（对 `public` 明文直接比对；对 `circle`/`private` 加密信封比对密文信封哈希或标明“密文条目，需私钥解密后核验正文”）；
4. 输出结构化退出码：`0`（完整可信）、`1`（篡改/哈希不符/条目缺失并精确打印损坏 ID）。

---

## 5. 固定测试向量（Cross-Agent Regression Anchor）

在 `packages/shared-types/test/fixtures/v2-protocol-vectors.json` 中固化至少 **8 组字节级测试向量**：
1. 中文 + Emoji + 嵌套对象 JCS 规范化输入/预期输出；
2. 非法值反例（`NaN`、浮点 `1.5`、孤立代理项 `\uD800`）必须拒绝；
3. 标准 `ed25519` 合法清单验签通过；
4. 篡改标题 1 字节 / 删掉 1 个条目 / 偷改 `visibility` 均被 `stateDigest` 与验签双重拒绝；
5. 标准 `sr25519`（含 `<Bytes>...</Bytes>` 包装）合法与非法向量；
6. 历史 `v1.8.0` 无 `signatureSpec` 清单返回 `legacy-v1` 不报错。
