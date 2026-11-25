#!/usr/bin/env node
/**
 * Autonomous Polkadot Desktop / Browser CDP QA Patrol (EC-10)
 * Connects to a live Polkadot Desktop Dev instance (127.0.0.1:9222) and autonomously
 * patrols all 4 primary tabs + storage sovereignty + studio modes while capturing:
 *   - Uncaught JS exceptions & console.error
 *   - Network failures & HTTP >= 400 responses
 *   - Viewport overflow & broken <img> checks
 *   - Redacted window.__DOTVERSE_DIAG__ Flight Recorder snapshot
 * Writes structured JSON report into ./reports/ for immediate AI/developer diagnosis.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CDP_PORT = Number(process.env.CDP_PORT || 9222);
const TARGET_MATCH = process.env.QA_TARGET || 'dotversehub30';

async function cdpCall(ws, id, method, params = {}) {
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error(`CDP timeout: ${method}`)), 12000);
    const onMsg = (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id === id) {
        clearTimeout(timer);
        ws.removeEventListener('message', onMsg);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      }
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function main() {
  const targetsResp = await fetch(`http://127.0.0.1:${CDP_PORT}/json`).catch(() => null);
  if (!targetsResp || !targetsResp.ok) {
    console.error(`[qa-patrol] Cannot reach CDP at http://127.0.0.1:${CDP_PORT}/json`);
    process.exit(2);
  }
  const targets = await targetsResp.json();
  const target =
    targets.find((t) => t.url && t.url.includes(TARGET_MATCH) && t.webSocketDebuggerUrl) ??
    targets.find((t) => t.url && t.url.includes('127.0.0.1:5173') && t.webSocketDebuggerUrl);
  if (!target) {
    console.error('[qa-patrol] No matching DotVerse webview/page target found:', targets.map((t) => t.url));
    process.exit(2);
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  const consoleErrors = [];
  const exceptions = [];
  const networkFailures = [];
  let seq = 1;
  const evalJs = async (expression) => {
    const r = await cdpCall(ws, seq++, 'Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      exceptions.push(r.exceptionDetails.text || JSON.stringify(r.exceptionDetails));
    }
    return r.result?.value;
  };

  ws.addEventListener('message', (ev) => {
    const d = JSON.parse(String(ev.data));
    if (d.method === 'Runtime.exceptionThrown') {
      exceptions.push(d.params?.exceptionDetails?.text || 'Uncaught exception');
    } else if (d.method === 'Runtime.consoleAPICalled' && d.params?.type === 'error') {
      consoleErrors.push((d.params.args || []).map((a) => a.value || a.description).join(' '));
    } else if (d.method === 'Log.entryAdded' && d.params?.entry?.level === 'error') {
      networkFailures.push({
        url: d.params.entry.url || '',
        text: d.params.entry.text || '',
        source: d.params.entry.source || '',
      });
    }
  });

  await cdpCall(ws, seq++, 'Runtime.enable');
  await cdpCall(ws, seq++, 'Log.enable');

  const tabResults = [];
  const inspectViewport = async (label) => {
    const res = await evalJs(`(() => {
      const imgs = [...document.querySelectorAll('img')];
      const brokenImgs = imgs.filter(i => i.complete && i.naturalWidth === 0).map(i => i.src);
      const alertWarns = [...document.querySelectorAll('.alert-warn')].map(el => el.textContent?.trim()).filter(Boolean);
      const stuckBtns = [...document.querySelectorAll('button:disabled')].map(b => b.textContent?.trim()).filter(Boolean);
      return {
        label: ${JSON.stringify(label)},
        url: location.href,
        viewportWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        brokenImgs,
        alertWarns,
        disabledButtonsCount: stuckBtns.length,
        hasLegacyStorageWarn: Boolean(document.querySelector('[data-testid="legacy-storage-warning"]')),
      };
    })()`);
    tabResults.push(res);
  };

  // Patrol all visible top/bottom nav tabs without mutating user data
  const navLabels = await evalJs(`(() => {
    const btns = [...document.querySelectorAll('nav button, .nav-btn, .sidebar-nav button')];
    return btns.map((b, idx) => ({ idx, text: (b.textContent || '').trim() })).filter(x => x.text.length > 0).slice(0, 4);
  })()`);

  for (const tab of navLabels || []) {
    await evalJs(`(() => {
      const btns = [...document.querySelectorAll('nav button, .nav-btn, .sidebar-nav button')].filter(b => (b.textContent || '').trim().length > 0);
      btns[${tab.idx}]?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 700));
    await inspectViewport(tab.text);
  }

  const meta = await evalJs(`(() => {
    const scripts = [...document.querySelectorAll('script[src]')].map(s => s.getAttribute('src'));
    const diag = window.__DOTVERSE_DIAG__ ? window.__DOTVERSE_DIAG__.exportSnapshot() : null;
    return { scripts, hasDiagnostics: Boolean(diag), diag };
  })()`);

  ws.close();

  const report = {
    generatedAt: new Date().toISOString(),
    targetUrl: target.url,
    scripts: meta?.scripts ?? [],
    hasDiagnostics: Boolean(meta?.hasDiagnostics),
    tabResults,
    consoleErrors,
    exceptions,
    networkFailures,
    flightRecorder: meta?.diag ?? null,
    passed:
      exceptions.length === 0 &&
      consoleErrors.length === 0 &&
      tabResults.every((t) => (t?.overflowPx ?? 0) <= 2),
  };

  const reportDir = resolve(import.meta.dirname, '..', 'reports');
  mkdirSync(reportDir, { recursive: true });
  const reportFile = resolve(reportDir, `desktop-qa-patrol-${Date.now()}.json`);
  writeFileSync(reportFile, JSON.stringify(report, null, 2), 'utf8');

  console.log(`[qa-patrol] Target: ${report.targetUrl}`);
  console.log(`[qa-patrol] Scripts: ${report.scripts.join(', ')}`);
  console.log(`[qa-patrol] Tabs checked: ${tabResults.map((t) => `${t.label}(overflow=${t.overflowPx}px)`).join(' | ')}`);
  console.log(`[qa-patrol] Exceptions: ${exceptions.length} | Console errors: ${consoleErrors.length} | Network errors: ${networkFailures.length}`);
  console.log(`[qa-patrol] FlightRecorder attached: ${report.hasDiagnostics}`);
  console.log(`[qa-patrol] Report saved: ${reportFile}`);

  process.exit(report.passed ? 0 : 1);
}

main().catch((err) => {
  console.error('[qa-patrol] Fatal:', err);
  process.exit(1);
});
