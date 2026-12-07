import {
  appErr,
  ok,
  validateDynamicExternalUrl,
  validateExternalGatewayUrl,
  type AppError,
  type Result,
} from '@research/shared-types';
import {
  R2_MULTIPART_CHUNK_BYTES,
  type BlobUploadProgressCallback,
} from './r2-multipart-upload.js';
import {
  R2_S3_MAX_ATTEMPTS,
  buildR2S3ObjectUrl,
  isRetriableR2Status,
  mapR2S3HttpError,
  r2RetryDelayMs,
  r2S3NetworkError,
  signR2S3Request,
  type R2S3Credentials,
} from './r2-s3-sigv4.js';
import {
  getBlobSourceSize,
  readBlobSourceSlice,
  type BlobSource,
  type UploadCheckpointStore,
  type UploadedPartRecord,
} from './resumable-upload.js';

function escapeXml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function abortR2S3MultipartUpload(params: {
  readonly creds: R2S3Credentials;
  readonly objectKey: string;
  readonly uploadId: string;
}): Promise<boolean> {
  try {
    const objectUrl = buildR2S3ObjectUrl(params.creds.bucketS3Endpoint, params.objectKey);
    const abortUrl = `${objectUrl}?uploadId=${encodeURIComponent(params.uploadId)}`;
    const headers = await signR2S3Request({
      method: 'DELETE',
      url: abortUrl,
      accessKeyId: params.creds.accessKeyId,
      secretAccessKey: params.creds.secretAccessKey,
    });
    const resp = await globalThis.fetch(abortUrl, { method: 'DELETE', headers });
    return resp.ok || resp.status === 404;
  } catch {
    return false;
  }
}

export interface R2S3MultipartUploadParams {
  readonly creds: R2S3Credentials;
  readonly objectKey: string;
  readonly mimeType: string;
  readonly bytes?: Uint8Array;
  readonly source?: BlobSource;
  readonly publicUri: string;
  readonly fileHashHex?: string;
  readonly chunkSizeBytes?: number;
  readonly checkpointStore?: UploadCheckpointStore;
  readonly checkpointKey?: string;
  readonly signal?: AbortSignal;
  readonly onProgress?: BlobUploadProgressCallback;
}

/**
 * V2.0 Resumable Streaming R2 S3 Multipart Upload (ADR-007 / VF-10 ~ VF-14 / VAT-05).
 * Reads slices on demand, skips already-uploaded parts from UploadCheckpointStore,
 * retries transient 502/503/504 errors up to 3x, preserves checkpoint on pause, and
 * calls AbortMultipartUpload on explicit cancel (`signal.reason === 'cancel'`).
 */
export async function uploadBlobMultipartToR2S3(
  params: R2S3MultipartUploadParams
): Promise<Result<string, AppError>> {
  const source: BlobSource | undefined = params.source ?? params.bytes;
  if (!source) return appErr('INVALID_SCHEMA', '缺少上传文件数据');
  const totalBytes = getBlobSourceSize(source);

  const objectUrl = buildR2S3ObjectUrl(params.creds.bucketS3Endpoint, params.objectKey);
  const validTarget = validateExternalGatewayUrl(objectUrl);
  if (!validTarget.ok) return validTarget;
  const validPub = validateDynamicExternalUrl(params.publicUri);
  if (!validPub.ok) return validPub;

  const chunkSize = Math.max(1024, params.chunkSizeBytes ?? R2_MULTIPART_CHUNK_BYTES);
  const cpStore = params.checkpointStore;
  const cpKey = params.checkpointKey;
  let uploadId = '';
  let effectiveKey = params.objectKey;
  const completedMap = new Map<number, string>();

  if (cpStore && cpKey) {
    const saved = await cpStore.load(cpKey);
    if (saved && saved.fileSize === totalBytes && saved.partSize === chunkSize) {
      uploadId = saved.uploadId;
      effectiveKey = saved.objectKey;
      for (const p of saved.completedParts) completedMap.set(p.partNumber, p.etag);
    }
  }

  const effectiveObjectUrl = buildR2S3ObjectUrl(params.creds.bucketS3Endpoint, effectiveKey);
  const effectivePublicUri =
    effectiveKey === params.objectKey
      ? params.publicUri
      : `${params.publicUri.slice(0, params.publicUri.length - params.objectKey.length)}${effectiveKey}`;

  const saveCheckpoint = async () => {
    if (!cpStore || !cpKey || !uploadId) return;
    const completedParts: UploadedPartRecord[] = Array.from(completedMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([partNumber, etag]) => ({ partNumber, etag }));
    await cpStore.save(cpKey, {
      schemaVersion: 1,
      uploadId,
      objectKey: effectiveKey,
      fileHash: params.fileHashHex ?? '',
      fileSize: totalBytes,
      partSize: chunkSize,
      completedParts,
      createdAt: Date.now(),
    });
  };

  const handleAbortIfCancelled = async (): Promise<Result<string, AppError> | null> => {
    if (!params.signal?.aborted) return null;
    if (params.signal.reason === 'cancel') {
      if (uploadId) {
        await abortR2S3MultipartUpload({ creds: params.creds, objectKey: effectiveKey, uploadId });
      }
      if (cpStore && cpKey) await cpStore.remove(cpKey);
      return appErr('STORAGE_UPLOAD_FAILED', '已取消上传并清理云端未合并分片', undefined, 'err.uploadCancelled');
    }
    await saveCheckpoint();
    return appErr('STORAGE_UPLOAD_FAILED', '上传已暂停，重新选择同一文件即可从断点续传', undefined, 'err.uploadPaused');
  };

  if (!uploadId) {
    params.onProgress?.(2, '正在初始化 Cloudflare R2 分片上传通道...');
    const createUrl = `${effectiveObjectUrl}?uploads=`;
    let initErr: Result<string, AppError> | null = null;
    for (let attempt = 1; attempt <= R2_S3_MAX_ATTEMPTS; attempt += 1) {
      const preCancel = await handleAbortIfCancelled();
      if (preCancel) return preCancel;
      try {
        const headers = await signR2S3Request({
          method: 'POST', url: createUrl,
          accessKeyId: params.creds.accessKeyId, secretAccessKey: params.creds.secretAccessKey,
          extraHeaders: { 'Content-Type': params.mimeType || 'application/octet-stream' },
        });
        const resp = await globalThis.fetch(createUrl, {
          method: 'POST', headers, ...(params.signal ? { signal: params.signal } : {}),
        });
        if (resp.ok) {
          const match = /<UploadId>([^<]+)<\/UploadId>/.exec(await resp.text());
          if (!match?.[1]) return appErr('STORAGE_UPLOAD_FAILED', 'R2 S3 未返回有效的 UploadId');
          uploadId = match[1];
          await saveCheckpoint();
          initErr = null;
          break;
        }
        initErr = mapR2S3HttpError(resp.status);
        if (!isRetriableR2Status(resp.status) || attempt >= R2_S3_MAX_ATTEMPTS) return initErr;
      } catch (cause) {
        const postCancel = await handleAbortIfCancelled();
        if (postCancel) return postCancel;
        initErr = r2S3NetworkError(effectiveObjectUrl, cause);
        if (attempt >= R2_S3_MAX_ATTEMPTS) return initErr;
      }
      await new Promise((r) => setTimeout(r, r2RetryDelayMs(attempt)));
    }
    if (!uploadId) return initErr ?? r2S3NetworkError(effectiveObjectUrl, new Error('R2 multipart init failed'));
  } else {
    params.onProgress?.(5, `检测到断点，已跳过 ${completedMap.size} 片继续上传...`);
  }

  const totalParts = Math.ceil(totalBytes / chunkSize);
  for (let idx = 0; idx < totalParts; idx += 1) {
    const cancelled = await handleAbortIfCancelled();
    if (cancelled) return cancelled;

    const partNumber = idx + 1;
    if (completedMap.has(partNumber)) continue;

    const start = idx * chunkSize;
    const end = Math.min(start + chunkSize, totalBytes);
    const slice = await readBlobSourceSlice(source, start, end);
    const pct = Math.max(5, Math.round((completedMap.size / totalParts) * 90));
    params.onProgress?.(pct, `正在分片上传至 Cloudflare R2（第 ${partNumber}/${totalParts} 片 · ${pct}%）...`);

    const partUrl = `${effectiveObjectUrl}?partNumber=${partNumber}&uploadId=${encodeURIComponent(uploadId)}`;
    let partEtag = '';
    let lastPartErr: Result<string, AppError> | null = null;

    for (let attempt = 1; attempt <= R2_S3_MAX_ATTEMPTS; attempt += 1) {
      const midCancel = await handleAbortIfCancelled();
      if (midCancel) return midCancel;
      try {
        const headers = await signR2S3Request({
          method: 'PUT', url: partUrl,
          accessKeyId: params.creds.accessKeyId, secretAccessKey: params.creds.secretAccessKey,
          extraHeaders: { 'Content-Type': 'application/octet-stream' },
        });
        const payload = new Uint8Array(slice.byteLength);
        payload.set(slice);
        const resp = await globalThis.fetch(partUrl, {
          method: 'PUT', headers, body: payload,
          ...(params.signal ? { signal: params.signal } : {}),
        });
        if (resp.ok) {
          const etag = resp.headers.get('etag') ?? '';
          if (!etag) {
            await abortR2S3MultipartUpload({ creds: params.creds, objectKey: effectiveKey, uploadId });
            if (cpStore && cpKey) await cpStore.remove(cpKey);
            return appErr(
              'STORAGE_UPLOAD_FAILED',
              'R2 桶 CORS 缺少 ExposeHeaders: ["ETag"]，无法读取分片校验码，请复制向导中的最新 CORS 配置保存后重试'
            );
          }
          partEtag = etag; lastPartErr = null; break;
        }
        lastPartErr = appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber}/${totalParts} 片上传失败 (HTTP ${resp.status})`);
        if (!isRetriableR2Status(resp.status) || attempt >= R2_S3_MAX_ATTEMPTS) break;
      } catch (cause) {
        const postCancel = await handleAbortIfCancelled();
        if (postCancel) return postCancel;
        lastPartErr = appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber}/${totalParts} 片上传网络中断`, cause);
        if (attempt >= R2_S3_MAX_ATTEMPTS) break;
      }
      await new Promise((r) => setTimeout(r, r2RetryDelayMs(attempt)));
    }

    if (!partEtag) {
      await saveCheckpoint();
      return lastPartErr ?? appErr('STORAGE_UPLOAD_FAILED', `R2 第 ${partNumber}/${totalParts} 片上传失败`);
    }
    completedMap.set(partNumber, partEtag);
    await saveCheckpoint();
  }

  const preCompleteCancel = await handleAbortIfCancelled();
  if (preCompleteCancel) return preCompleteCancel;

  params.onProgress?.(95, '正在合并 R2 视频分片...');
  const sortedParts = Array.from(completedMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([partNumber, etag]) => ({ partNumber, etag }));
  const completeUrl = `${effectiveObjectUrl}?uploadId=${encodeURIComponent(uploadId)}`;
  const completeXml =
    '<CompleteMultipartUpload>' +
    sortedParts.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`).join('') +
    '</CompleteMultipartUpload>';

  let lastCompleteErr: Result<string, AppError> | null = null;
  for (let attempt = 1; attempt <= R2_S3_MAX_ATTEMPTS; attempt += 1) {
    try {
      const headers = await signR2S3Request({
        method: 'POST', url: completeUrl,
        accessKeyId: params.creds.accessKeyId, secretAccessKey: params.creds.secretAccessKey,
        extraHeaders: { 'Content-Type': 'application/xml' },
      });
      const resp = await globalThis.fetch(completeUrl, { method: 'POST', headers, body: completeXml });
      if (resp.ok) {
        if (cpStore && cpKey) await cpStore.remove(cpKey);
        params.onProgress?.(100, '大视频分片上传完成！');
        return ok(effectivePublicUri);
      }
      lastCompleteErr = appErr('STORAGE_UPLOAD_FAILED', `R2 合并分片失败 (HTTP ${resp.status})`);
      if (!isRetriableR2Status(resp.status) || attempt >= R2_S3_MAX_ATTEMPTS) {
        if (!isRetriableR2Status(resp.status)) {
          await abortR2S3MultipartUpload({ creds: params.creds, objectKey: effectiveKey, uploadId });
          if (cpStore && cpKey) await cpStore.remove(cpKey);
        } else {
          await saveCheckpoint();
        }
        return lastCompleteErr;
      }
    } catch (cause) {
      lastCompleteErr = appErr('STORAGE_UPLOAD_FAILED', 'R2 合并分片网络异常，可重试完成合并', cause);
      if (attempt >= R2_S3_MAX_ATTEMPTS) { await saveCheckpoint(); return lastCompleteErr; }
    }
    await new Promise((r) => setTimeout(r, r2RetryDelayMs(attempt)));
  }
  await saveCheckpoint();
  return lastCompleteErr ?? appErr('STORAGE_UPLOAD_FAILED', 'R2 合并分片失败');
}
