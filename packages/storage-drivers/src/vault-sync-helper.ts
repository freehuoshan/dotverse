import type { EncryptedByosVaultV1, UserByosStorageSettingsV1 } from '@research/shared-types';
import type { PolkadotProductAdapter } from '@research/sdk-adapter';
import type { AccountScopedLocalRepo } from './local-kv-store.js';

/**
 * Encrypts active BYOS settings into an `EncryptedByosVaultV1` using strict Host RFC-0007
 * `deriveEntropy` (returns undefined whenever opt-out, trial mode, or no real Host entropy).
 */
export async function resolveManifestByosVault(
  adapter: PolkadotProductAdapter,
  repo: AccountScopedLocalRepo,
  byosOverride?: UserByosStorageSettingsV1
): Promise<EncryptedByosVaultV1 | undefined> {
  if (!adapter.encryptByosSettingsVault) return undefined;
  let byos: UserByosStorageSettingsV1 | null = byosOverride ?? null;
  if (!byos) {
    const byosRes = await repo.loadByosSettings();
    byos = byosRes.ok ? byosRes.value : null;
  }
  if (!byos || byos.mode !== 'byos' || byos.syncVaultAcrossDevices === false) return undefined;
  const enc = await adapter.encryptByosSettingsVault(byos);
  return enc.ok ? enc.value : undefined;
}
