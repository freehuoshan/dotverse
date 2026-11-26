import {
  appErr,
  ok,
  validateDynamicExternalUrl,
  type AppError,
  type Result,
} from '@research/shared-types';
import { isInsideContainerSync, requestPermission } from '@parity/product-sdk-host';

export type RemoteOriginGrantStatus =
  | 'static-whitelisted'
  | 'granted'
  | 'host-unavailable'
  | 'non-host-env';

export interface RemoteOriginGrantReceipt {
  readonly origin: string;
  readonly hostname: string;
  readonly status: RemoteOriginGrantStatus;
}

const sessionGrantedHosts = new Set<string>();
const PERMISSION_TIMEOUT_MS = 60_000;

export function clearGrantedRemoteOriginsCache(): void {
  sessionGrantedHosts.clear();
}

export function isRemoteOriginSessionGranted(rawUrl: string): boolean {
  const checked = validateDynamicExternalUrl(rawUrl);
  if (!checked.ok) return false;
  return checked.value.isStaticWhitelisted || sessionGrantedHosts.has(checked.value.hostname);
}

/**
 * V2.0 Dynamic Remote Origin Permission Gate (ADR-006 / VF-15 ~ VF-18 / VAT-02).
 *
 * 1. Validates URL against SSRF / non-HTTPS / port / credential guard first.
 * 2. Static 14-pattern whitelisted domains pass with ZERO popups.
 * 3. Non-whitelisted custom HTTPS domains request runtime permission from Polkadot Host
 *    via `requestPermission({ tag: 'Remote', value: { domains: [hostname] } })`.
 * 4. Explicit user denial returns `PERMISSION_DENIED_BY_USER`; older hosts lacking the API
 *    gracefully return `status: 'host-unavailable'` so callers can try fetch & guide user.
 */
export async function ensureRemoteOriginPermission(
  rawUrl: string,
  options?: {
    readonly isInsideHost?: boolean;
    readonly allowInsecureHttp?: boolean;
    readonly requestPermissionImpl?: (
      hostname: string
    ) => Promise<boolean | 'unavailable' | 'timeout'>;
  }
): Promise<Result<RemoteOriginGrantReceipt, AppError>> {
  const checked = validateDynamicExternalUrl(rawUrl, {
    ...(options?.allowInsecureHttp ? { allowInsecureHttp: true } : {}),
  });
  if (!checked.ok) return checked;

  const { origin, hostname, isStaticWhitelisted } = checked.value;
  if (isStaticWhitelisted) {
    return ok({ origin, hostname, status: 'static-whitelisted' });
  }
  if (sessionGrantedHosts.has(hostname)) {
    return ok({ origin, hostname, status: 'granted' });
  }

  const inHost = options?.isInsideHost ?? isInsideContainerSync();
  if (!inHost && !options?.requestPermissionImpl) {
    sessionGrantedHosts.add(hostname);
    return ok({ origin, hostname, status: 'non-host-env' });
  }

  let outcome: boolean | 'unavailable' | 'timeout' = 'unavailable';
  if (options?.requestPermissionImpl) {
    try {
      outcome = await options.requestPermissionImpl(hostname);
    } catch {
      outcome = 'unavailable';
    }
  } else {
    try {
      const result = await Promise.race([
        requestPermission({ tag: 'Remote', value: { domains: [hostname] } }),
        new Promise<'timeout'>((resolve) =>
          setTimeout(() => resolve('timeout'), PERMISSION_TIMEOUT_MS)
        ),
      ]);
      if (result === 'timeout') {
        outcome = 'timeout';
      } else if (result.ok) {
        outcome = result.value;
      } else if (result.error?.name === 'HostTimeoutError') {
        // Real Android/Host native permission sheet still awaiting user decision:
        // NEVER treat a HostTimeoutError as 'host-unavailable' or bypass to fetch().
        outcome = 'timeout';
      } else {
        outcome = 'unavailable';
      }
    } catch {
      outcome = 'unavailable';
    }
  }

  if (outcome === 'timeout') {
    return appErr(
      'PERMISSION_DENIED_BY_USER',
      `请求外部域名 ${hostname} 授权超时，请重试`,
      undefined,
      'err.remotePermTimeout',
      { host: hostname }
    );
  }

  if (outcome === true) {
    sessionGrantedHosts.add(hostname);
    return ok({ origin, hostname, status: 'granted' });
  }
  if (outcome === false) {
    return appErr(
      'PERMISSION_DENIED_BY_USER',
      `您已拒绝访问外部域名 ${hostname}，无法加载该空间内容`,
      undefined,
      'err.remotePermDenied',
      { host: hostname }
    );
  }
  sessionGrantedHosts.add(hostname);
  return ok({ origin, hostname, status: 'host-unavailable' });
}
