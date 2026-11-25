import {
  appErr,
  ok,
  validateExternalGatewayUrl,
  type AppError,
  type Result,
} from '@research/shared-types';
import {
  R2_MULTIPART_CHUNK_BYTES,
  type BlobUploadProgressCallback,
} from './r2-multipart-upload.js';
import {
  buildR2S3ObjectUrl,
  mapR2S3HttpError,
  r2S3NetworkError,
  signR2S3Request,
  type R2S3Credentials,
} from './r2-s3-sigv4.js';

function escapeXml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function uploadBlobMultipartToR2S3(params: {
  readonly creds: R2S3Credentials;
  readonly objectKey: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly publicUri: string;
  readonly chunkSizeBytes?: number;
  readonly onProgress?: BlobUploadProgressCallback;
}): Promise<Result<string, AppError>> {
  const objectUrl = buildR2S3ObjectUrl(params.creds.bucketS3Endpoint, params.objectKey);
  const validTarget = validateExternalGatewayUrl(objectUrl);
  if (!validTarget.ok) return validTarget;
  const validPub = validateExternalGatewayUrl(params.publicUri);
  if (!validPub.ok) return validPub;

  const chunkSize = Math.max(1024, params.chunkSizeBytes ?? R2_MULTIPART_CHUNK_BYTES);
  const abortQuietly = async (uploadId: string) => {
    try {
      const abortUrl = `${objectUrl}?uploadId=${encodeURIComponent(uploadId)}`;
      const headers = await signR2S3Request({
        method: 'DELETE',
        url: abortUrl,
        accessKeyId: params.creds.accessKeyId,
        secretAccessKey: params.creds.secretAccessKey,
      });
      await globalThis.fetch(abortUrl, { method: 'DELETE', headers });
    } catch { /* best-effort cleanup */ }
  };

  params.onProgress?.(2, '正在初始化 Cloudflare R2 分片上传通道...');
  let uploadId = '';
  try {
    const createUrl = `${objectUrl}?uploads=`;
    const headers = await signR2S3Request({
      method: 'POST',
      url: createUrl,
      accessKeyId: params.creds.accessKeyId,
      secretAccessKey: params.creds.secretAccessKey,
      extraHeaders: { 'Content-Type': params.mimeType || 'application/octet-stream' },
    });
    const resp = await globalThis.fetch(createUrl, { method: 'POST', headers });
    if (!resp.ok) return mapR2S3HttpError(resp.status);
    const xml = await resp.text();
    const match = /<UploadId>([^<]+)<\/UploadId>/.exec(xml);
    if (!match?.[1]) return appErr('STORAGE_UPLOAD_FAILED', 'R2 S3 未返回有效的 UploadId');
    uploadId = match[1];
  } catch (cause) {
    return r2S3NetworkError(objectUrl, cause);
  }

  const totalParts = Math.ceil(params.bytes.byteLength / chunkSize);
  const parts: Array<{ partNumber: number; etag: string }> = [];

  for (let idx = 0; idx < totalParts; idx += 1) {
    const partNumber = idx + 1;
    const start = idx * chunkSize;
    const end = Math.min(start + chunkSize, params.bytes.byteLength);
    const slice = params.bytes.slice(start, end);
    const pct = Math.max(5, Math.round((idx / totalParts) * 90));
    params.onProgress?.(pct, `正在分片上传至 Cloudflare R2（第 ${partNumber}/${totalParts} 片 · ${pct}%）...`);

    const partUrl = `${objectUrl}?partNumber=${partNumber}&uploadId=${encodeURIComponent(uploadId)}`;
    try {
      const headers = await signR2S3Request({
        method: 'PUT',
        url: partUrl,
        accessKeyId: params.creds.accessKeyId,
        secretAccessKey: params.creds.secretAccessKey,
        extraHeaders: { 'Content-Type': 'application/octet-stream' },
      });
      const resp = await globalThis.fetch(partUrl, { method: 'PUT', headers, body: slice });
      if (!resp.ok) {
        await abortQuietly(uploadId);
        return appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber}/${totalParts} 片上传失败 (HTTP ${resp.status})`);
      }
      const etag = resp.headers.get('etag') ?? '';
      if (!etag) {
        await abortQuietly(uploadId);
        return appErr(
          'STORAGE_UPLOAD_FAILED',
          'R2 桶 CORS 缺少 ExposeHeaders: ["ETag"]，无法读取分片校验码，请复制向导中的最新 CORS 配置保存后重试'
        );
      }
      parts.push({ partNumber, etag });
    } catch (cause) {
      await abortQuietly(uploadId);
      return appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber}/${totalParts} 片上传网络中断`, cause);
    }
  }

  params.onProgress?.(95, '正在合并 R2 视频分片...');
  const completeUrl = `${objectUrl}?uploadId=${encodeURIComponent(uploadId)}`;
  const completeXml =
    '<CompleteMultipartUpload>' +
    parts
      .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`)
      .join('') +
    '</CompleteMultipartUpload>';
  try {
    const headers = await signR2S3Request({
      method: 'POST',
      url: completeUrl,
      accessKeyId: params.creds.accessKeyId,
      secretAccessKey: params.creds.secretAccessKey,
      extraHeaders: { 'Content-Type': 'application/xml' },
    });
    const resp = await globalThis.fetch(completeUrl, { method: 'POST', headers, body: completeXml });
    if (!resp.ok) {
      await abortQuietly(uploadId);
      return appErr('STORAGE_UPLOAD_FAILED', `R2 合并分片失败 (HTTP ${resp.status})`);
    }
    params.onProgress?.(100, 'Cloudflare R2 分片上传完成！');
    return ok(params.publicUri);
  } catch (cause) {
    await abortQuietly(uploadId);
    return appErr('STORAGE_UPLOAD_FAILED', 'R2 合并分片网络异常', cause);
  }
}
