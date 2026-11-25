import {
  appErr,
  ok,
  validateExternalGatewayUrl,
  type AppError,
  type Result,
} from '@research/shared-types';
import type { ByosHttpConfig } from './byos-http-transport.js';

export type BlobUploadProgressCallback = (percent: number, label: string) => void;

/** Files > 20MB on Cloudflare R2 automatically switch to 20MB Multipart Upload (bypassing Worker 100MB request cap). */
export const R2_MULTIPART_THRESHOLD_BYTES = 20 * 1024 * 1024;
export const R2_MULTIPART_CHUNK_BYTES = 20 * 1024 * 1024;
const WORKER_SINGLE_PUT_SAFE_BYTES = 95 * 1024 * 1024;

interface UploadedPartReceipt {
  readonly partNumber: number;
  readonly etag: string;
}

export async function uploadBlobMultipartToR2(params: {
  readonly cfg: ByosHttpConfig;
  readonly targetUrl: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly fallbackUri: string;
  readonly chunkSizeBytes?: number;
  readonly onProgress?: BlobUploadProgressCallback;
}): Promise<Result<{ readonly uri: string; readonly usedMultipart: boolean }, AppError>> {
  const { cfg, targetUrl, mimeType, bytes, fallbackUri, onProgress } = params;
  const chunkSize = Math.max(1024, params.chunkSizeBytes ?? R2_MULTIPART_CHUNK_BYTES);
  const authHeaders: Record<string, string> = {};
  if (cfg.authorizationToken) {
    authHeaders['Authorization'] = `Bearer ${cfg.authorizationToken}`;
  }
  const sep = targetUrl.includes('?') ? '&' : '?';

  const abortQuietly = async (uploadId: string) => {
    try {
      await globalThis.fetch(`${targetUrl}${sep}mp=abort&uploadId=${encodeURIComponent(uploadId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
    } catch { /* best-effort cleanup */ }
  };

  onProgress?.(2, '正在初始化 Cloudflare R2 分片上传通道...');
  let uploadId = '';
  try {
    const createResp = await globalThis.fetch(`${targetUrl}${sep}mp=create`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentType: mimeType || 'application/octet-stream' }),
    });
    if (createResp.status === 405 || createResp.status === 404) {
      if (bytes.byteLength <= WORKER_SINGLE_PUT_SAFE_BYTES) {
        return ok({ uri: '', usedMultipart: false });
      }
      return appErr(
        'STORAGE_UPLOAD_FAILED',
        '当前 R2 Worker 版本不支持 >100MB 分片上传，请前往「我的空间 → 存储主权」复制最新 R2 Worker 模板重新部署即可支持 GB 级大视频！'
      );
    }
    if (!createResp.ok) {
      return appErr('STORAGE_UPLOAD_FAILED', `R2 分片初始化失败 (HTTP ${createResp.status})`);
    }
    const created = (await createResp.json()) as { uploadId?: string };
    if (!created.uploadId) {
      return appErr('STORAGE_UPLOAD_FAILED', 'R2 Worker 未返回有效的 uploadId');
    }
    uploadId = created.uploadId;
  } catch (cause) {
    return appErr('STORAGE_UPLOAD_FAILED', 'R2 分片初始化网络异常', cause);
  }

  const totalParts = Math.ceil(bytes.byteLength / chunkSize);
  const parts: UploadedPartReceipt[] = [];

  for (let idx = 0; idx < totalParts; idx += 1) {
    const partNumber = idx + 1;
    const start = idx * chunkSize;
    const end = Math.min(start + chunkSize, bytes.byteLength);
    const slice = bytes.slice(start, end);
    const pctBefore = Math.max(5, Math.round((idx / totalParts) * 90));
    onProgress?.(pctBefore, `正在分片上传至 Cloudflare R2（第 ${partNumber}/${totalParts} 片 · ${pctBefore}%）...`);

    try {
      const partResp = await globalThis.fetch(
        `${targetUrl}${sep}mp=part&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`,
        {
          method: 'PUT',
          headers: { ...authHeaders, 'Content-Type': 'application/octet-stream' },
          body: slice,
        }
      );
      if (!partResp.ok) {
        await abortQuietly(uploadId);
        return appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber}/${totalParts} 片上传失败 (HTTP ${partResp.status})`);
      }
      const partBody = (await partResp.json()) as { etag?: string };
      const etag = partBody.etag ?? partResp.headers.get('etag') ?? '';
      if (!etag) {
        await abortQuietly(uploadId);
        return appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber} 片未返回 etag`);
      }
      parts.push({ partNumber, etag });
    } catch (cause) {
      await abortQuietly(uploadId);
      return appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber}/${totalParts} 片上传网络中断`, cause);
    }
  }

  onProgress?.(95, '正在合并 R2 视频分片...');
  try {
    const completeResp = await globalThis.fetch(
      `${targetUrl}${sep}mp=complete&uploadId=${encodeURIComponent(uploadId)}`,
      {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ parts }),
      }
    );
    if (!completeResp.ok) {
      await abortQuietly(uploadId);
      return appErr('STORAGE_UPLOAD_FAILED', `R2 合并分片失败 (HTTP ${completeResp.status})`);
    }
    const valid = validateExternalGatewayUrl(fallbackUri);
    if (!valid.ok) return valid;
    onProgress?.(100, 'Cloudflare R2 分片上传完成！');
    return ok({ uri: fallbackUri, usedMultipart: true });
  } catch (cause) {
    await abortQuietly(uploadId);
    return appErr('STORAGE_UPLOAD_FAILED', 'R2 合并分片网络异常', cause);
  }
}
