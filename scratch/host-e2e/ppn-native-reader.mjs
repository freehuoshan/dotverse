import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const root = new URL('http://127.0.0.1:10020');
const network = await fetch(root, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'chain_getBlockHash', params: [0] }),
  redirect: 'error', signal: AbortSignal.timeout(4000),
});
assert(network.ok);
assert.equal((await network.json()).result, '0x3a929268dc116d0c804f834a44e6e7aa6f332af55bcd80be2a81fbc1c9eea291');

async function attach(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close();
      reject(Error('CDP socket did not open'));
    }, 5000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('CDP socket error')); }, { once: true });
  });
  let id = 0;
  function send(method, params = {}) {
    const current = ++id;
    return new Promise((resolve, reject) => {
      const receive = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id !== current) return;
        clearTimeout(timeout);
        socket.removeEventListener('message', receive);
        if (message.error) reject(Error(message.error.message));
        else resolve(message.result);
      };
      const timeout = setTimeout(() => {
        socket.removeEventListener('message', receive);
        reject(Error(`CDP ${method} timed out`));
      }, 4500);
      socket.addEventListener('message', receive);
      socket.send(JSON.stringify({ id: current, method, params }));
    });
  }
  const evalValue = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true });
    assert(!response.exceptionDetails, response.exceptionDetails?.text);
    return response.result?.value;
  };
  return { send, evalValue, close: () => socket.close() };
}

const desktop = 'polkadot://dotversehub30.testnet/';
const android = 'https://app.dotversehub30.testnet/';
const readerQuery = '?space=androidqa.dotversehub30.dot';
const ports = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [19422, 19423, 19424];
assert(ports.every((port) => [19422, 19423, 19424].includes(port)), 'Use the isolated QA CDP ports');

async function testReader(port) {
  const base = port === 19424 ? android : desktop;
  const list = async () => (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  const original = (await list()).find((target) => target.url.startsWith(base));
  assert(original, `No QA native product on ${port}`);
  const control = await attach(original.webSocketDebuggerUrl);
  try {
    if (original.url !== base + readerQuery) await control.send('Page.navigate', { url: base + readerQuery });
  } finally { control.close(); }

  let clicked = false;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    await sleep(500);
    const target = (await list()).find((entry) => entry.url === base + readerQuery);
    if (!target) continue;
    const view = await attach(target.webSocketDebuggerUrl);
    try {
      const result = await view.evalValue(`(() => ({
        build: [...document.scripts].some(s => s.src.endsWith('index-DoDl8w5N.js')),
        author: document.body.innerText.includes('Android PPN QA'),
        signature: /Manifest Signature Verified|清单签名已验证/.test(document.body.innerText),
        body: [...document.querySelectorAll('h1,h2,h3')].some(n => n.textContent.trim() === 'PPN note') &&
          document.body.innerText.includes('Native Android draft and sync check.')
      }))()`);
      if (Object.values(result).every(Boolean)) return { port, ...result };
      if (!clicked && result.author) {
        clicked = await view.evalValue(`(() => {
          const button = [...document.querySelectorAll('button')].find(n => /^(Read Full|阅读全文)$/.test(n.textContent.trim()));
          if (!button) return false;
          button.click();
          return true;
        })()`);
      }
    } finally { view.close(); }
  }
  throw Error(`Native reader did not open the signed Android article on ${port}`);
}

for (const [index, result] of (await Promise.allSettled(ports.map(testReader))).entries()) {
  if (result.status === 'fulfilled') console.log(JSON.stringify(result.value));
  else { console.error(`CDP ${ports[index]}: ${result.reason.message}`); process.exitCode = 1; }
}
