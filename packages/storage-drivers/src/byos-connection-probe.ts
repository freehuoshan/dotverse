import { appErr, ok, type AppError, type Result, type StorageDriverType } from '@research/shared-types';
import type { StoredObjectReceipt } from './whitelisted-drivers.js';

export async function probeByosDriverConnection(params: {
  readonly driverType: StorageDriverType;
  readonly isByosLive: boolean;
  readonly authorizationToken?: string;
  readonly putProbeJson: (pathHint: string, payload: unknown) => Promise<Result<StoredObjectReceipt, AppError>>;
  readonly deleteProbeUri: (uri: string) => Promise<unknown>;
}): Promise<Result<{ readonly latencyMs: number; readonly mode: 'byos-live' | 'trial-mirror' }, AppError>> {
  const t0 = Date.now();
  if (!params.isByosLive) return ok({ latencyMs: Date.now() - t0, mode: 'trial-mirror' });

  if (params.driverType === 'ipfs' && typeof globalThis.fetch === 'function') {
    const authUrl = 'https://api.pinata.cloud/data/testAuthentication';
    const headers: Record<string, string> = {};
    if (params.authorizationToken) headers['Authorization'] = `Bearer ${params.authorizationToken}`;
    try {
      const resp = await globalThis.fetch(authUrl, {
        method: 'GET',
        headers,
        ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? { signal: AbortSignal.timeout(10_000) }
          : {}),
      });
      if (!resp.ok) {
        return appErr('STORAGE_UPLOAD_FAILED', `Pinata 认证失败 (HTTP ${resp.status})，请检查 JWT 是否完整有效`);
      }
      return ok({ latencyMs: Date.now() - t0, mode: 'byos-live' });
    } catch (cause) {
      return appErr('STORAGE_UPLOAD_FAILED', 'Pinata IPFS 上传网络异常', cause);
    }
  }

  const probe = await params.putProbeJson('healthcheck/dotverse-ping.json', { ping: true, ts: t0 });
  if (!probe.ok) return probe;

  if (params.driverType === 'r2' && typeof globalThis.fetch === 'function') {
    try {
      const pubResp = await globalThis.fetch(probe.value.uri, {
        method: 'GET',
        cache: 'no-store',
        ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? { signal: AbortSignal.timeout(8_000) }
          : {}),
      });
      if (!pubResp.ok) {
        await params.deleteProbeUri(probe.value.uri).catch(() => null);
        return appErr(
          'STORAGE_FETCH_FAILED',
          `R2 写入成功但公开域名读取返回 HTTP ${pubResp.status}：请确认 R2 桶已开启 Public Development URL (*.r2.dev)`
        );
      }
    } catch (cause) {
      await params.deleteProbeUri(probe.value.uri).catch(() => null);
      return appErr(
        'STORAGE_FETCH_FAILED',
        'R2 写入成功但无法通过公开域名读取：请核对 *.r2.dev/ 公开访问地址',
        cause
      );
    }
  }

  await params.deleteProbeUri(probe.value.uri).catch(() => null);
  return ok({ latencyMs: Date.now() - t0, mode: 'byos-live' });
}
