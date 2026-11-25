import type { AppError, ErrorCode } from '@research/shared-types';
import type { TranslationKey } from './locales/zh-CN/index.js';
import type { TranslateParams } from './types.js';

export type TranslateFn = (key: TranslationKey, params?: TranslateParams) => string;

interface PatternRule {
  readonly regex: RegExp;
  readonly map: (m: RegExpExecArray, t: TranslateFn) => string;
}

const ERROR_PATTERNS: readonly PatternRule[] = [
  { regex: /必须以 \.dot 结尾/, map: (_m, t) => t('err.dotMustEndWithDot') },
  { regex: /只能包含单个小写字母\/数字标签[^"]*?"([^"]+)"/, map: (m, t) => t('err.dotSingleLabel', { dotName: m[1] ?? '' }) },
  { regex: /末尾数字只能为 0 位或恰好 2 位（例如 ([^）]+)）/, map: (m, t) => t('err.dotTrailingDigits', { example: m[1] ?? 'alicespace30.dot' }) },
  { regex: /禁止连字符紧邻末尾数字/, map: (_m, t) => t('err.dotHyphenDigit') },
  { regex: /基础长度 <= 5 字符的短域名（如 "([^"]+)\.dot"）.*（如 "([^"]+)"）/, map: (m, t) => t('err.dotReservedShort', { label: m[1] ?? '', example: m[2] ?? 'alicespace30.dot' }) },
  { regex: /6~8 字符域名（"([^"]+)\.dot"）.*（如 "([^"]+)"）/, map: (m, t) => t('err.dotNeedsPop', { label: m[1] ?? '', example: m[2] ?? 'alicespace30.dot' }) },
  { regex: /子域名 "([^"]+)" 已被其他链上账户占用/, map: (m, t) => t('err.subnameTaken', { dotName: m[1] ?? '' }) },
  { regex: /域名 ([^\s]+) 已被其他账户 \(([^)]+)\) 注册/, map: (m, t) => t('err.dotTaken', { dotName: m[1] ?? '', owner: m[2] ?? '' }) },
  { regex: /noAllowance[\s\S]*?(?:原始错误：(.*))?$/i, map: (m, t) => t('err.noAllowance', { detail: (m[1] ?? m[0]).trim() }) },
  { regex: /Sign in 登录波卡钱包|请先连接 Polkadot 钱包|No active account session|Transaction signer is not ready|SignerAccount not initialized/i, map: (_m, t) => t('err.connectWalletFirst') },
  { regex: /Host container \(TrUAPI\) is not detected/i, map: (_m, t) => t('err.hostNotDetected') },
  { regex: /User rejected|cancelled|canceled/i, map: (_m, t) => t('err.userRejected') },
  { regex: /Proof of Personhood required/i, map: (_m, t) => t('err.popRequired') },
  { regex: /Statement exceeds 512|512 bytes/i, map: (_m, t) => t('err.statementTooLarge') },
  { regex: /图片、视频与附件严禁写入区块链/, map: (_m, t) => t('err.mediaOnChainBanned') },
  { regex: /免费体验模式单条上限 (\d+) 字节（当前 (\d+) 字节）/, map: (m, t) => t('err.trialLimitExceeded', { max: m[1] ?? '8192', actual: m[2] ?? '' }) },
  { regex: /文件大小 ([0-9.]+) MB 超过 Google Drive 脚本直传上限/, map: (m, t) => t('err.gdriveDirectLimit', { mb: m[1] ?? '' }) },
  { regex: /Google Drive Apps Script 返回 HTTP (\d+)/, map: (m, t) => t('err.gdriveHttpError', { status: m[1] ?? '' }) },
  { regex: /Google Drive Apps Script 未返回有效 JSON/, map: (_m, t) => t('err.gdriveInvalidJson') },
  { regex: /Google Drive 脚本拒绝请求：(.*)$/, map: (m, t) => t('err.gdriveRejected', { detail: m[1] ?? 'Unknown' }) },
  { regex: /Google Drive Apps Script 请求超时/, map: (_m, t) => t('err.gdriveTimeout') },
  { regex: /Google Drive Apps Script 网络异常:\s*(.*)$/, map: (m, t) => t('err.gdriveNetwork', { url: m[1] ?? '' }) },
  { regex: /当前 R2 Worker 版本不支持 >100MB 分片上传/, map: (_m, t) => t('err.r2OldWorker') },
  { regex: /R2 分片初始化失败 \(HTTP (\d+)\)/, map: (m, t) => t('err.r2InitHttp', { status: m[1] ?? '' }) },
  { regex: /R2 Worker 未返回有效的 uploadId/, map: (_m, t) => t('err.r2NoUploadId') },
  { regex: /R2 分片初始化网络异常/, map: (_m, t) => t('err.r2InitNet') },
  { regex: /R2 第 (\d+)\/(\d+) 片上传失败 \(HTTP (\d+)\)/, map: (m, t) => t('err.r2PartHttp', { part: m[1] ?? '', total: m[2] ?? '', status: m[3] ?? '' }) },
  { regex: /R2 第 (\d+) 片未返回 etag/, map: (m, t) => t('err.r2PartNoEtag', { part: m[1] ?? '' }) },
  { regex: /R2 第 (\d+)\/(\d+) 片上传网络中断/, map: (m, t) => t('err.r2PartNet', { part: m[1] ?? '', total: m[2] ?? '' }) },
  { regex: /R2 合并分片失败 \(HTTP (\d+)\)/, map: (m, t) => t('err.r2CompleteHttp', { status: m[1] ?? '' }) },
  { regex: /R2 合并分片网络异常/, map: (_m, t) => t('err.r2CompleteNet') },
  { regex: /Failed HTTP upload to (https:\/\/[^\s]+\.workers\.dev[^\s]*)/, map: (m, t) => t('err.r2WorkerNet', { url: m[1] ?? '' }) },
  { regex: /R2 S3 认证被拒 \(HTTP (\d+)\)/, map: (m, t) => t('err.r2S3Auth', { status: m[1] ?? '' }) },
  { regex: /R2 存储桶不存在 \(HTTP 404\)/, map: (_m, t) => t('err.r2S3NotFound') },
  { regex: /R2 S3 直连网络或 CORS 异常 \(([^)]+)\)/, map: (m, t) => t('err.r2S3CorsNet', { url: m[1] ?? '' }) },
  { regex: /R2 桶 CORS 缺少 ExposeHeaders/, map: (_m, t) => t('err.r2S3MissingEtagCors') },
  { regex: /R2 写入成功但公开域名读取返回 HTTP (\d+)/, map: (m, t) => t('err.r2PublicReadHttp', { status: m[1] ?? '' }) },
  { regex: /R2 写入成功但无法通过公开域名读取/, map: (_m, t) => t('err.r2PublicReadNet') },
  { regex: /Pinata 认证失败 \(HTTP (\d+)\)/, map: (m, t) => t('err.pinataAuth', { status: m[1] ?? '' }) },
  { regex: /Cloudflare API Token 无效或已过期/, map: (_m, t) => t('err.r2AutoInvalidToken') },
  { regex: /Token 缺少 Account Settings: Read 权限/, map: (_m, t) => t('err.r2AutoMissingAccountRead') },
  { regex: /自动创建 R2 存储桶失败：(.*)$/, map: (m, t) => t('err.r2AutoBucketFailed', { detail: m[1] ?? '' }) },
  { regex: /Cloudflare API 响应超时/, map: (_m, t) => t('err.r2AutoTimeout') },
  { regex: /Pinata .*上传失败 \(HTTP (\d+)\)/, map: (m, t) => t('err.pinataHttp', { status: m[1] ?? '' }) },
  { regex: /Pinata IPFS 上传网络异常|IPFS 媒体上传网络失败/, map: (_m, t) => t('err.pinataNet') },
  { regex: /自有存储文件上传失败 \(HTTP (\d+)\)/, map: (m, t) => t('err.byosUploadHttp', { status: m[1] ?? '' }) },
  { regex: /自有存储文件上传异常/, map: (_m, t) => t('err.byosUploadNet') },
  { regex: /当前运行环境不支持外部 HTTP/, map: (_m, t) => t('err.httpUnsupported') },
  { regex: /请先在「我的空间」(?:激活你的 \.dot 个人空间|绑定域名并激活空间)/, map: (_m, t) => t('err.activateSpaceFirst') },
  { regex: /请先连接账户以派生端到端加密密钥/, map: (_m, t) => t('err.connectForCrypto') },
  { regex: /未选择任何 Markdown 笔记文件/, map: (_m, t) => t('err.noMarkdownSelected') },
  { regex: /未在链上找到空间「([^」]+)」的公开记录/, map: (m, t) => t('err.spaceNotFound', { dotName: m[1] ?? '' }) },
  { regex: /内容指纹校验未通过 \(([^)]+)\)/, map: (m, t) => t('err.contentHashMismatch', { id: m[1] ?? '' }) },
  { regex: /不能上传 0 字节的空文件/, map: (_m, t) => t('err.emptyFile') },
  { regex: /备份文件格式无效/, map: (_m, t) => t('err.invalidBackupFormat') },
  { regex: /尚未初始化个人空间，无法配置重定向目标/, map: (_m, t) => t('err.redirectNeedsSpace') },
  { regex: /重定向目标必须是有效的 \.dot 域名/, map: (_m, t) => t('err.redirectInvalidDot') },
  { regex: /尚未初始化个人空间，无法执行存储迁移/, map: (_m, t) => t('err.migrateNeedsSpace') },
  { regex: /迁移失败：无法从旧存储读取「([^」]+)」\(([^)]+)\)/, map: (m, t) => t('err.migrateReadFailed', { title: m[1] ?? '', uri: m[2] ?? '' }) },
  { regex: /迁移中止：「([^」]+)」旧存储内容 SHA-256 校验失败/, map: (m, t) => t('err.migrateHashFailed', { title: m[1] ?? '' }) },
];

const FALLBACK_KEY_BY_CODE: Readonly<Record<ErrorCode, TranslationKey>> = {
  HOST_UNAVAILABLE: 'err.fallback.HOST_UNAVAILABLE',
  SIGNATURE_REJECTED: 'err.fallback.SIGNATURE_REJECTED',
  POP_REQUIRED: 'err.fallback.POP_REQUIRED',
  DECRYPTION_FAILED: 'err.fallback.DECRYPTION_FAILED',
  PAYLOAD_TOO_LARGE: 'err.fallback.PAYLOAD_TOO_LARGE',
  UNAUTHORIZED_GATEWAY: 'err.fallback.UNAUTHORIZED_GATEWAY',
  PERMISSION_DENIED_BY_USER: 'err.fallback.PERMISSION_DENIED_BY_USER',
  STORAGE_UPLOAD_FAILED: 'err.fallback.STORAGE_UPLOAD_FAILED',
  STORAGE_FETCH_FAILED: 'err.fallback.STORAGE_FETCH_FAILED',
  CONTRACT_CALL_FAILED: 'err.fallback.CONTRACT_CALL_FAILED',
  INVALID_SCHEMA: 'err.fallback.INVALID_SCHEMA',
  VERSION_CONFLICT: 'err.fallback.VERSION_CONFLICT',
  MIGRATION_BLOCKED: 'err.fallback.MIGRATION_BLOCKED',
};

export function localizeError(error: AppError | string, t: TranslateFn): string {
  if (typeof error !== 'string' && error.i18nKey) {
    return t(error.i18nKey as TranslationKey, error.i18nParams);
  }
  const msg = typeof error === 'string' ? error : error.message;
  for (const rule of ERROR_PATTERNS) {
    const match = rule.regex.exec(msg);
    if (match) return rule.map(match, t);
  }
  if (typeof error !== 'string') {
    if (error.code === 'POP_REQUIRED') return t('err.popRequired');
    if (error.code === 'DECRYPTION_FAILED') return t('err.decryptionFailed');
    if (error.code === 'UNAUTHORIZED_GATEWAY') return t('err.unauthorizedGateway');
    return t(FALLBACK_KEY_BY_CODE[error.code], { detail: msg });
  }
  return msg;
}

const PROGRESS_PATTERNS: readonly PatternRule[] = [
  { regex: /1\/3 正在提交 ([^\s]+) 的 DotNS 预注册承诺/, map: (m, t) => t('prog.dotnsCommit', { dotName: m[1] ?? '' }) },
  { regex: /2\/3 Commit 已上链，等待 (\d+) 秒成熟窗口后正式铸造 ([^.\s]+)\.dot/, map: (m, t) => t('prog.dotnsWait', { seconds: m[1] ?? '', label: m[2] ?? '' }) },
  { regex: /3\/3 正在原子写入共享单域模板 CID/, map: (_m, t) => t('prog.dotnsBind') },
  { regex: /正在初始化 Cloudflare R2 分片上传通道/, map: (_m, t) => t('prog.r2Init') },
  { regex: /正在分片上传至 Cloudflare R2（第 (\d+)\/(\d+) 片 · (\d+)%）/, map: (m, t) => t('prog.r2Part', { part: m[1] ?? '', total: m[2] ?? '', pct: m[3] ?? '' }) },
  { regex: /正在合并 R2 视频分片/, map: (_m, t) => t('prog.r2Complete') },
  { regex: /Cloudflare R2 分片上传完成/, map: (_m, t) => t('prog.r2Done') },
  { regex: /正在直传文件至自有存储/, map: (_m, t) => t('prog.directUpload') },
  { regex: /^上传完成！$/, map: (_m, t) => t('prog.uploadDone') },
  { regex: /正在迁移内容 \((\d+)\/(\d+)\)：(.*)$/, map: (m, t) => t('prog.migrateItem', { current: m[1] ?? '', total: m[2] ?? '', title: m[3] ?? '' }) },
  { regex: /正在向新存储写入新版 space-manifest\.json/, map: (_m, t) => t('prog.migrateManifest') },
  { regex: /正在将新存储的 space-manifest\.json 指针更新至 Asset Hub/, map: (_m, t) => t('prog.migrateChain') },
  { regex: /1\/4 正在验证 Cloudflare Token 与账号/, map: (_m, t) => t('prog.r2Discover') },
  { regex: /2\/4 正在自动创建或复用 R2 存储桶/, map: (_m, t) => t('prog.r2Bucket') },
  { regex: /3\/4 正在开启 \*\.r2\.dev 公开域名并写入 CORS/, map: (_m, t) => t('prog.r2Configure') },
  { regex: /正在通过无状态配置通道自动创建 R2 桶/, map: (_m, t) => t('prog.r2Provision') },
  { regex: /正在本机派生 R2 S3 密钥/, map: (_m, t) => t('prog.r2DeriveKey') },
  { regex: /正在验证新 R2 桶的写入/, map: (_m, t) => t('prog.r2Verify') },
];

export function localizeProgress(step: string, t: TranslateFn): string {
  for (const rule of PROGRESS_PATTERNS) {
    const match = rule.regex.exec(step);
    if (match) return rule.map(match, t);
  }
  return step;
}

const CLEANUP_PATTERNS: readonly PatternRule[] = [
  { regex: /Arweave 为永久不可变存储/, map: (_m, t) => t('cleanup.arweave') },
  { regex: /Pinata JWT 未开启 unpin 权限 \(HTTP (\d+)\)/, map: (m, t) => t('cleanup.pinataNoPerm', { status: m[1] ?? '' }) },
  { regex: /Pinata unpin 返回 HTTP (\d+)/, map: (m, t) => t('cleanup.pinataHttp', { status: m[1] ?? '' }) },
  { regex: /Pinata unpin 网络异常/, map: (_m, t) => t('cleanup.pinataNet') },
  { regex: /R2 DELETE 返回 HTTP (\d+)/, map: (m, t) => t('cleanup.r2Http', { status: m[1] ?? '' }) },
  { regex: /R2 DELETE 网络异常/, map: (_m, t) => t('cleanup.r2Net') },
  { regex: /非 Google Drive 文件链接/, map: (_m, t) => t('cleanup.skipGdrive') },
  { regex: /该对象不属于当前 R2 网关前缀/, map: (_m, t) => t('cleanup.skipR2') },
  { regex: /非标准 IPFS CID/, map: (_m, t) => t('cleanup.skipCid') },
  { regex: /该内容位于旧存储（共 (\d+) 个对象）/, map: (m, t) => t('cleanup.legacyStorage', { count: m[1] ?? '1' }) },
  { regex: /当前环境不支持远端清理请求/, map: (_m, t) => t('cleanup.unsupported') },
];

export function localizeCleanupNote(note: string, t: TranslateFn): string {
  for (const rule of CLEANUP_PATTERNS) {
    const match = rule.regex.exec(note);
    if (match) return rule.map(match, t);
  }
  return note;
}
