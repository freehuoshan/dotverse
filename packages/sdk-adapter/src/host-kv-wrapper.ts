import { appErr, ok, type AppError, type Result } from '@research/shared-types';
import { getTruApi, isInsideContainerSync, navigateTo as hostNavigateTo } from '@parity/product-sdk-host';
import {
  createLocalKvStore,
  type LocalKvStore,
} from '@parity/product-sdk-local-storage';
import type { LocalKvStoreAdapter } from './types.js';

/**
 * Normalizes a Host product domain into the canonical root `.dot` product ID used for
 * product account derivation and `createTransaction` signing. Polkadot Desktop `0.1.5+`
 * reports `app.<domain>` in `getProductContext()`, strips `app.` when deriving the account
 * subtree, yet forwards `signer.dotNsIdentifier` raw to mobile signers — normalizing here
 * prevents signing with an unfunded `app.<domain>` account (`Invalid.Payment`).
 */
export function toCanonicalProductId(domain: string): string {
  const lower = domain.trim().toLowerCase().replace(/^app\./, '');
  return lower.includes('.') ? lower : `${lower}.dot`;
}

/**
 * Resolves the active `.dot` product domain when running inside Polkadot Desktop
 * or `dev-dot.li` iframe sandbox (`polkadot:` hostname, `truApi.system.getProductContext()`,
 * and `ancestorOrigins`).
 */
export async function detectHostProductDomain(): Promise<string | null> {
  if (typeof window !== 'undefined' && window.location?.protocol === 'polkadot:') {
    const host = window.location.hostname.trim().toLowerCase();
    if (host.endsWith('.dot')) return host;
  }
  if (isInsideContainerSync()) {
    try {
      const truApi = await getTruApi();
      if (truApi) {
        const pid = await truApi.system.getProductContext().match(
          (res) => String(res.productId),
          () => null
        );
        if (pid && pid.length > 0) {
          const lower = pid.trim().toLowerCase();
          return lower.includes('.') ? lower : `${lower}.dot`;
        }
      }
    } catch {
      // Fall through to ancestorOrigins / referrer
    }
  }
  if (typeof window !== 'undefined') {
    const ancestor = window.location?.ancestorOrigins?.[0];
    const ref = typeof document !== 'undefined' ? document.referrer : '';
    for (const candidate of [ancestor, ref]) {
      if (!candidate) continue;
      try {
        const u = new URL(candidate);
        if (u.hostname.endsWith('.dev-dot.li')) {
          const label = u.hostname
            .replace(/\.app\.dev-dot\.li$/i, '')
            .replace(/\.dev-dot\.li$/i, '');
          if (label) return `${label.toLowerCase()}.dot`;
        }
      } catch {
        // Ignore invalid URLs
      }
    }
  }
  return null;
}

export async function navigateViaHost(
  url: string,
  isInsideHost: boolean
): Promise<Result<void, AppError>> {
  const trimmed = url.trim();
  if (!trimmed) {
    return appErr('INVALID_SCHEMA', 'Navigation URL cannot be empty');
  }
  if (isInsideHost) {
    const res = await hostNavigateTo(trimmed);
    if (res.ok) return ok(undefined);
    return appErr('HOST_UNAVAILABLE', `Host navigation failed: ${res.error.message}`, res.error);
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
    return ok(undefined);
  }
  return ok(undefined);
}

export function buildHostKvWrapper(
  isInsideHost: () => boolean,
  fallbackKv: LocalKvStoreAdapter
): LocalKvStoreAdapter {
  let hostKvStore: LocalKvStore | null = null;
  let hostKvDisabled = false;

  const ensureHostKv = async (): Promise<LocalKvStore | null> => {
    if (hostKvDisabled) return null;
    if (hostKvStore) return hostKvStore;
    if (!isInsideHost()) return null;
    try {
      hostKvStore = await createLocalKvStore({ prefix: 'dotverse' });
      return hostKvStore;
    } catch {
      hostKvDisabled = true;
      return null;
    }
  };

  const disableAndFallback = (): void => {
    hostKvDisabled = true;
    hostKvStore = null;
  };

  return {
    get: async (key) => {
      const kv = await ensureHostKv();
      if (kv) {
        try {
          const val = await kv.get(key);
          if (val !== null) return ok(val);
        } catch {
          disableAndFallback();
        }
      }
      return fallbackKv.get(key);
    },
    set: async (key, value) => {
      await fallbackKv.set(key, value);
      const kv = await ensureHostKv();
      if (kv) {
        try {
          await kv.set(key, value);
        } catch {
          disableAndFallback();
        }
      }
      return ok(undefined);
    },
    remove: async (key) => {
      await fallbackKv.remove(key);
      const kv = await ensureHostKv();
      if (kv) {
        try {
          await kv.remove(key);
        } catch {
          disableAndFallback();
        }
      }
      return ok(undefined);
    },
    getJSON: async <T>(key: string) => {
      const kv = await ensureHostKv();
      if (kv) {
        try {
          const val = await kv.getJSON<T>(key);
          if (val !== null) return ok(val);
        } catch {
          disableAndFallback();
        }
      }
      return fallbackKv.getJSON<T>(key);
    },
    setJSON: async <T>(key: string, value: T) => {
      await fallbackKv.setJSON(key, value);
      const kv = await ensureHostKv();
      if (kv) {
        try {
          await kv.setJSON(key, value);
        } catch {
          disableAndFallback();
        }
      }
      return ok(undefined);
    },
  };
}
