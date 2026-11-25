import { createClient } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';

await cryptoWaitReady();
const kr = new Keyring({ type: 'sr25519' });
const phrase =
  'bottom drive obey lake curtain smoke basket hold race lonely fit walk';
const paths = [
  '',
  '//Alice',
  '//Bob',
  '//Charlie',
  '//Dave',
  '//Eve',
  '//Ferdie',
  '//deploy/0',
  '//deploy/1',
  '//deploy/2',
];
const accounts = paths.map((p) => ({
  label: p || '(root)',
  addr: kr.addFromUri(phrase + p).address,
}));
accounts.push({
  label: 'SignedInUser',
  addr: '5FvErN9YQVAnetebpku8fce1FFMrLBc6r3qiuqpwrtuXF4Qc',
});

for (const [name, url] of [
  ['paseo-next-v2', 'wss://paseo-asset-hub-next-rpc.polkadot.io'],
  ['devnet-turboflakes', 'wss://sys.turboflakes.io/asset-hub-paseo'],
  ['devnet-ibp', 'wss://sys.ibp.network/asset-hub-paseo'],
]) {
  try {
    const client = createClient(getWsProvider(url));
    const unsafe = client.getUnsafeApi();
    console.log(`=== Chain: ${name} (${url}) ===`);
    for (const a of accounts) {
      const info = await unsafe.query.System.Account.getValue(a.addr);
      const free = Number(info.data.free) / 1e10;
      if (free > 0) {
        console.log(`  ${a.label} (${a.addr}): ${free.toFixed(4)} PAS`);
      }
    }
    client.destroy();
  } catch (e) {
    console.log(`Failed ${name}:`, e.message);
  }
}
process.exit(0);
