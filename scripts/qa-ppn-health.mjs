#!/usr/bin/env node
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const chains = [
  ['Relay', 'Paseo Local', 10000],
  ['Asset Hub', 'Asset Hub Local', 10020],
  ['People', 'Individuality Local', 10010],
  ['Bulletin', 'Bulletin Local', 10030],
  ['Web3 Storage', 'Web3 Storage Local', 10040],
];

async function rpc(port, method, params = []) {
  const res = await fetch(`http://127.0.0.1:${port}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(4000),
  });
  assert(res.ok, `HTTP ${res.status} on port ${port}`);
  const body = await res.json();
  assert(!body.error && body.result != null, `${method}: ${body.error?.message ?? 'missing result'}`);
  return body.result;
}

async function finalizedHeight(port) {
  const hash = await rpc(port, 'chain_getFinalizedHead');
  return BigInt((await rpc(port, 'chain_getHeader', [hash])).number);
}

async function probe([role, expectedName, port]) {
  const deadline = Date.now() + 90_000;
  let initial;
  let last = 'waiting for a finalized block';
  do {
    let name;
    let height;
    try {
      [name, height] = await Promise.all([rpc(port, 'system_chain'), finalizedHeight(port)]);
    } catch (error) {
      last = error.message;
      await delay(2000);
      continue;
    }
    assert.equal(name, expectedName, `${role}: wrong chain on port ${port}`);
    initial ??= height;
    if (height > initial) return { role, chain: name, port, from: String(initial), to: String(height) };
    last = `finalized height stayed at ${height}`;
    await delay(2000);
  } while (Date.now() < deadline);
  throw new Error(`${role} (${port}): ${last}`);
}

const results = await Promise.allSettled(chains.map(probe));
for (const result of results) {
  if (result.status === 'fulfilled') console.log(JSON.stringify(result.value));
  else { console.error(result.reason.message); process.exitCode = 1; }
}
