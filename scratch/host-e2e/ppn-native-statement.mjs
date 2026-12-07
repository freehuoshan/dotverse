import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { blake2b } from '@noble/hashes/blake2.js';

const chainUrl = 'ws://127.0.0.1:10010';
const genesis = '0x6d02ca9b3480dbda2836957139c7c716d98a72ed9209e87e9f260a127aa476a5';
const circle = 'QA Android Approved';
const circleId = '0xda0c9c605dd1f900b91cbf27e6190d38ec612bccc442609c35b22420f6e25352';
const ports = [19422, 19423, 19424];
const [flag, kind, source = '19424'] = process.argv.slice(2);
const sender = Number(source);
assert(flag === '--send-local' && ['chat', 'chat-limit', 'presence'].includes(kind) && ports.includes(sender),
  'Usage: node scratch/host-e2e/ppn-native-statement.mjs --send-local <chat|chat-limit|presence> [19422|19423|19424]');

const marker = `PPN ${kind} ${randomUUID().slice(0, 12)}`;
const textHex = Buffer.from(marker).toString('hex');
const secondaryTopic = kind === 'presence' ? 'global-presence' : `circle:${circleId}`;
const topics = ['app:dotverse', secondaryTopic].map((topic) =>
  `0x${Buffer.from(blake2b(new TextEncoder().encode(`dotverse:v1:${topic}`), { dkLen: 32 })).toString('hex')}`);

async function open(url) {
  const socket = new WebSocket(url);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('WebSocket open timed out')), 5000);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('WebSocket open failed')); }, { once: true });
    });
    return socket;
  } catch (error) { socket.close(); throw error; }
}

async function attach(port) {
  const android = port === 19424;
  const url = android ? 'https://app.dotversehub30.testnet/' : 'polkadot://dotversehub30.testnet/';
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  assert(response.ok, `CDP HTTP ${response.status} on ${port}`);
  const target = (await response.json()).find((t) => t.url === url && t.type === (android ? 'page' : 'webview'));
  assert(target, `Open the isolated native product on ${port}`);
  const ws = new URL(target.webSocketDebuggerUrl);
  assert.equal(ws.origin, `ws://127.0.0.1:${port}`);
  const socket = await open(ws);
  let id = 0;
  function send(method, params = {}) {
    const current = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { socket.removeEventListener('message', listen); reject(Error(`${method} timed out on ${port}`)); }, 5000);
      function listen({ data }) {
        const response = JSON.parse(data);
        if (response.id !== current) return;
        clearTimeout(timer);
        socket.removeEventListener('message', listen);
        if (response.error) reject(Error(response.error.message));
        else resolve(response.result);
      }
      socket.addEventListener('message', listen);
      socket.send(JSON.stringify({ id: current, method, params }));
    });
  }
  return {
    send, socket,
    async evaluate(expression) {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true });
      assert(!response.exceptionDetails, response.exceptionDetails?.exception?.description);
      return response.result?.value;
    },
  };
}

async function selectCircle(view) {
  assert(await view.evaluate(`[...document.scripts].some(s => ['DoDl8w5N', 'B1VKqXKf'].some(id => s.src.endsWith('/index-' + id + '.js')))`), 'Unexpected DotVerse bundle');
  await view.evaluate(`(() => {
    const tab = [...document.querySelectorAll('[role=tab]')].find(x => /Circles|社群/.test(x.textContent));
    if (tab?.getAttribute('aria-selected') !== 'true') tab?.click();
  })()`);
  let info;
  const deadline = Date.now() + 20_000;
  do {
    info = await view.evaluate(`(() => {
      const row = [...document.querySelectorAll('.circle-item')].find(x => x.querySelector('strong')?.textContent === ${JSON.stringify(circle)});
      if (row && !row.classList.contains('active')) row.click();
      return { visible: document.visibilityState, rows: document.querySelectorAll('.circle-item').length,
        selected: document.querySelector('.chat-pane-head h3')?.textContent };
    })()`);
    if (info.selected === circle) break;
    await sleep(700);
  } while (Date.now() < deadline);
  return info;
}

const rpc = await fetch('http://127.0.0.1:10010', {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'chain_getBlockHash', params: [0] }),
});
assert(rpc.ok);
assert.equal((await rpc.json()).result, genesis, 'Unexpected People genesis');
const store = await open(chainUrl);
const views = new Map();
const warnings = [];
const seen = {};
let subscriptionId;
let ready = false;
let reportedAt;
try {
  store.addEventListener('message', ({ data }) => {
    const { id, result, method, params } = JSON.parse(data);
    if (id === 2 && typeof result === 'string') subscriptionId = result;
    if (!subscriptionId || method !== 'statement_statement' || params?.subscription !== subscriptionId) return;
    const update = params.result;
    if (update?.event !== 'newStatements' || !Array.isArray(update.data?.statements)) return;
    if (ready && update.data.statements.some((bytes) => typeof bytes === 'string' && bytes.includes(textHex))) reportedAt ??= Date.now();
    if (update.data.remaining === 0) ready = true;
  });
  store.send(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'statement_subscribeStatement', params: [{ matchAll: topics }] }));
  const endpoints = await Promise.allSettled(ports.map(async (port) => {
    const view = await attach(port);
    views.set(port, view);
    await view.send('Runtime.enable');
    view.socket.addEventListener('message', ({ data }) => {
      const { method, params } = JSON.parse(data);
      if (method !== 'Runtime.consoleAPICalled' || !['warning', 'error'].includes(params.type)) return;
      const line = params.args.map((arg) => arg.value ?? arg.description).join(' ');
      if (line.startsWith('[DotVerse] Statement Store submit skipped/failed:')) warnings.push({ port, line: line.slice(0, 320) });
    });
    return selectCircle(view);
  }));
  const setup = Object.fromEntries(endpoints.map((r, i) => [ports[i], r.status === 'fulfilled' ? r.value : { error: r.reason.message }]));
  console.log(JSON.stringify({ setup, ready }));
  assert(ready, 'Local People statement subscription did not finish its initial page');
  for (const port of ports) assert.equal(setup[port].selected, circle, `Select the local QA circle on ${port}`);
  await sleep(1500);

  const group = kind === 'presence' ? '.presence-edit' : '.chat-pane form';
  const output = kind === 'presence' ? '.presence-peers' : '.chat-messages';
  const view = views.get(sender);
  const enter = (text) => view.evaluate(`(() => {
    const field = document.querySelector('${group} input');
    if (!field) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(text)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  const chatState = () => view.evaluate(`({ bytes: Number.parseInt(document.querySelector('.chat-input-row .byte-count')?.textContent, 10),
    disabled: document.querySelector('.chat-input-row button')?.disabled })`);
  assert(await enter(marker), 'Missing input');
  if (kind === 'chat-limit') {
    const { bytes } = await chatState();
    assert(Number.isInteger(bytes) && bytes > 0 && bytes < 512, 'Expected a UTF-8 chat size estimate');
    const filler = (count) => '书'.repeat(Math.floor(count / 3)) + 'x'.repeat(count % 3);
    assert(await enter(marker + filler(513 - bytes)));
    assert.deepEqual(await chatState(), { bytes: 513, disabled: true });
    assert(await enter(marker + filler(512 - bytes)));
    assert.deepEqual(await chatState(), { bytes: 512, disabled: false });
    console.log(JSON.stringify({ acceptedUiBytes: 512, disabledUiBytes: 513 }));
  }
  const sentAt = Date.now();
  assert(await view.evaluate(`(() => {
    const btn = document.querySelector('${group} button');
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  })()`), 'Send button unavailable');
  const deadline = Date.now() + 30_000;
  do {
    await Promise.all(ports.map(async (port) => {
      if (!(port in seen) && await views.get(port).evaluate(`document.querySelector('${output}')?.innerText.includes(${JSON.stringify(marker)}) ?? false`)) {
        seen[port] = Date.now() - sentAt;
      }
    }));
    if (reportedAt && ports.every((port) => port in seen)) break;
    await sleep(500);
  } while (Date.now() < deadline);
  console.log(JSON.stringify({ kind, marker, sender, sentAt, storedMs: reportedAt ? reportedAt - sentAt : null,
    visibleMs: Object.fromEntries(ports.map((port) => [port, seen[port] ?? null])), warnings }));
  assert(reportedAt && ports.every((port) => port in seen), 'Message was not independently observed and delivered to all three native apps');
} finally {
  store.close();
  for (const view of views.values()) view.socket.close();
}
