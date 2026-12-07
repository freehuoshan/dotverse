import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { androidLimits, assertFaceValid } from '@parity/product-sdk-renderer';
import { preview } from '../scratch/qa-ppn-pocket/worker.mjs';

const output = resolve(process.argv[2] ?? '/tmp/opencode/dotverse-pocket-worker');
assert(output.startsWith('/tmp/opencode/') || output === resolve('apps/social-hub/dist-worker'));
const sdkRoot = resolve(process.env.DOTVERSE_PPN_WORKSPACE ?? '.');
assert(sdkRoot === resolve('.') || sdkRoot === '/tmp/opencode/dotverse-native-product');
const faceJson = JSON.stringify(preview);
assertFaceValid(faceJson, { host: androidLimits });
const entry = process.argv.includes('--integrated') ? `${sdkRoot}/packages/sdk-adapter/src/pocket-worker.ts` : 'scratch/qa-ppn-pocket/entry.mjs';
const bundle = await build({ entryPoints: [entry], bundle: true,
  format: 'esm', target: 'es2022', minify: true, charset: 'ascii', write: false });
assert(!/[^\x00-\x7f]/.test(bundle.outputFiles[0].text));
await mkdir(output, { recursive: true });
await Promise.all([writeFile(`${output}/preview.json`, faceJson), writeFile(`${output}/worker.js`, bundle.outputFiles[0].contents)]);
console.log(output);
