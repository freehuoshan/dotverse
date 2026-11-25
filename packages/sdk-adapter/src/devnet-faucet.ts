import { Enum } from 'polkadot-api';
import { getTxCreator } from 'polkadot-api/tx-creator';
import { ss58Encode } from '@parity/product-sdk-address';
import { submitAndWatch } from '@parity/product-sdk-tx';
import { sr25519CreateDerive } from '@polkadot-labs/hdkd';
import { entropyToMiniSecret, mnemonicToEntropy } from '@polkadot-labs/hdkd-helpers';
import type { AssetHubTypedApi } from './host-revive-client.js';

const DEVNET_FAUCET_PHRASE =
  'bottom drive obey lake curtain smoke basket hold race lonely fit walk';
const ONE_PAS = 10_000_000_000n;
const MIN_FREE_FLOOR = 5n * ONE_PAS;
const TOP_UP_AMOUNT = 35n * ONE_PAS;

/**
 * Ensures any Host-derived Product Account or DotVerse Devnet test account holds
 * at least 5 PAS on Paseo Devnet Asset Hub before contract calls or DotNS registrations.
 */
export async function ensureDevnetAccountFunded(
  api: AssetHubTypedApi,
  recipientSs58: string
): Promise<void> {
  try {
    const acc = await Promise.race([
      api.query.System.Account.getValue(recipientSs58, { at: 'best' }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!acc || acc.data.free >= MIN_FREE_FLOOR) return;

    const miniSecret = entropyToMiniSecret(mnemonicToEntropy(DEVNET_FAUCET_PHRASE));
    const kp = sr25519CreateDerive(miniSecret)('');
    const faucetSs58 = ss58Encode(kp.publicKey, 42);
    if (faucetSs58 === recipientSs58) return;

    const faucetAcc = await api.query.System.Account.getValue(faucetSs58, { at: 'best' });
    if (faucetAcc.data.free < TOP_UP_AMOUNT * 2n) return;

    const faucetSigner = getTxCreator(kp.publicKey, 'Sr25519', kp.sign);
    const tx = api.tx.Balances.transfer_keep_alive({
      dest: Enum('Id', recipientSs58),
      value: TOP_UP_AMOUNT,
    });
    await submitAndWatch(tx, faucetSigner, {
      waitFor: 'best-block',
      timeoutMs: 30_000,
    });
  } catch {
    // Best-effort testnet auto-faucet
  }
}
