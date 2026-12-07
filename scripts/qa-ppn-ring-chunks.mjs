import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createClient, Enum } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';

const rpc = 'ws://127.0.0.1:10010';
const source = 'https://raw.githubusercontent.com/paritytech/individuality-community/v0.3.6/scripts/initial-setup/07-add-zk-chunks.sh';
const write = process.argv.includes('--write-local');
const exec = promisify(execFile);
const client = createClient(getWsProvider(rpc));
try {
  assert.equal(await client._request('chain_getBlockHash', [0]), '0x6d02ca9b3480dbda2836957139c7c716d98a72ed9209e87e9f260a127aa476a5');
  const api = client.getUnsafeApi();
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert(response.ok);
  // Extract and submit only the public parameters, not the upstream shell code.
  const pages = [...(await response.text()).matchAll(/^R2e9_PAGE(\d+)=(0x[0-9a-f]+)$/gm)];
  assert.deepEqual(pages.map(([, page, bytes]) => [page, bytes.length]), [['0', 48966], ['1', 48966], ['2', 388]]);
  for (const [, page, encoded] of pages) {
    const index = Number(page);
    const present = async () => (await api.query.ChunksManager.Chunks.getValue(Enum('R2e9'), index)) !== undefined;
    if (await present()) { console.log(`R2e9 page ${page} present`); continue; }
    if (!write) { console.log(`R2e9 page ${page} missing`); continue; }
    try {
      const { stdout } = await exec('npx', ['--yes', '--package', 'polkadot-cli@1.25.0', '--', 'dot',
        'tx.ChunksManager.add_chunks', 'R2e9', page, encoded, '--general', '--chain', 'paseo-people', '--rpc', rpc],
      { timeout: 110000, maxBuffer: 4 * 1024 * 1024 });
      console.log(stdout.split('\n').filter((line) => /Finalized in block/.test(line)).join('\n'));
    } catch (error) {
      if (!(await present())) throw Error(`Could not submit R2e9 page ${page}: ${error.stdout?.slice(-600) ?? ''} ${error.stderr?.slice(-400) ?? ''}`);
    }
    assert(await present(), `R2e9 page ${page} missing at finality`);
    console.log(`R2e9 page ${page} verified at finality`);
  }
} finally {
  client.destroy();
}
