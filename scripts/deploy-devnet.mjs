#!/usr/bin/env node
/** Offline release preflight for the single DotVerse Devnet application. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { merkleizeWithStableOrder, preflightProductConfig } from '@parity/polkadot-app-deploy';

const domain = 'dotversehub30.dot';
const appDir = 'apps/social-hub';
const relativeConfig = `${appDir}/polkadot-app-deploy.config.ts`;
const relativeDist = `${appDir}/dist`;
const root = resolve(import.meta.dirname, '..');
const bulletinChunkLimit = 2 * 1024 * 1024;

async function main() {
  const loaded = await preflightProductConfig({ path: resolve(root, relativeConfig) });
  const config = loaded?.config;
  const executable = config?.executables.find(({ kind }) => kind === 'app');
  const worker = config?.executables.find(({ kind }) => kind === 'worker');
  if (config?.domain !== domain || config.executables.length !== 2 || executable?.path !== './dist' || worker?.path !== './dist-worker') {
    throw new Error(`Expected the ${domain} app and its Pocket worker in ${appDir}`);
  }

  const dist = resolve(root, relativeDist);
  const html = await readFile(resolve(dist, 'index.html'), 'utf8');
  const entry = html.match(/\bsrc="\/(assets\/index-[\w-]+\.js)"/)?.[1];
  if (!entry) throw new Error('Built index.html does not reference a Vite JavaScript entry');
  await readFile(resolve(dist, entry));

  console.log(`${domain} v${executable.appVersion.join('.')} — ${entry}`);
  for (const artifact of [executable, worker]) {
    const { cid, carBytes, chunks } = await merkleizeWithStableOrder(resolve(root, appDir, artifact.path), undefined, { useKubo: false });
    const largestChunk = Math.max(...chunks.map((chunk) => chunk.byteLength));
    if (!chunks.length || largestChunk >= bulletinChunkLimit) {
      throw new Error(`Expected non-empty ${artifact.kind} chunks under 2 MiB; largest was ${largestChunk} bytes`);
    }
    console.log(`Local ${artifact.kind}: ${cid} (${carBytes.byteLength} CAR bytes), ${chunks.length} chunks, largest ${largestChunk} bytes`);
  }
  console.log(`Release from the repo root: npx --no-install pad ./${relativeDist} ${domain} --env devnet --environment-file scripts/pad-devnet.environments.json --no-transfer-to-signedin-user --js-merkle`);
}

main().catch((error) => {
  console.error(`Devnet preflight failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
