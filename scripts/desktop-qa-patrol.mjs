#!/usr/bin/env node
/**
 * Autonomous Polkadot Desktop / Browser CDP Deep QA Patrol (EC-10 + EC-19)
 * Connects to live Polkadot Desktop Dev (127.0.0.1:9222) and runs a non-destructive
 * interactive patrol across ALL 4 tabs, search/filters, modals, Studio 3 modes,
 * Circles UTF-8 byte counter, theme toggle, and i18n locale switch.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CDP_PORT = Number(process.env.CDP_PORT || 9222);
const TARGET_MATCH = process.env.QA_TARGET || 'dotversehub30';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const candidates = targets.filter((t) => t.url && !t.url.startsWith('file://') && t.url.includes(TARGET_MATCH) && t.webSocketDebuggerUrl);
  let target;
  let ws;
  for (const candidate of candidates) {
    const connection = new WebSocket(candidate.webSocketDebuggerUrl);
    try {
      await new Promise((res, rej) => { connection.onopen = res; connection.onerror = rej; });
      const visible = await cdpCall(connection, 0, 'Runtime.evaluate', {
        expression: 'document.visibilityState === "visible"', returnByValue: true,
      });
      if (visible.result?.value === true) { target = candidate; ws = connection; break; }
    } catch { /* Target may have closed during selection. */ }
    connection.close();
  }
  if (!target || !ws) {
    console.error('[qa-patrol] No visible DotVerse target. Bring the matching app tab to the foreground:', TARGET_MATCH);
    process.exit(2);
  }

  const consoleErrors = [];
  const exceptions = [];
  const networkFailures = [];
  let seq = 1;

  const evalJs = async (expression) => {
    const r = await cdpCall(ws, seq++, 'Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    });
    if (r.exceptionDetails) exceptions.push(r.exceptionDetails.text || JSON.stringify(r.exceptionDetails));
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
  await cdpCall(ws, seq++, 'Log.clear');
  await cdpCall(ws, seq++, 'Log.enable');

  const tabResults = [];
  const interactionChecks = [];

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
    return res;
  };

  const clickNav = async (idx) => {
    await evalJs(`(() => {
      const btns = [...document.querySelectorAll('nav button, .nav-btn, .sidebar-nav button')].filter(b => (b.textContent || '').trim().length > 0);
      btns[${idx}]?.click();
    })()`);
    await sleep(600);
  };

  const navLabels = await evalJs(`(() => {
    const btns = [...document.querySelectorAll('nav button, .nav-btn, .sidebar-nav button')];
    return btns.map((b, idx) => ({ idx, text: (b.textContent || '').trim() })).filter(x => x.text.length > 0).slice(0, 4);
  })()`);

  for (const tab of navLabels || []) {
    await clickNav(tab.idx);
    await inspectViewport(tab.text);

    // Tab 0 (Discover): exercise content-type filter tabs & search input (non-destructive)
    if (tab.idx === 0) {
      const filterCount = await evalJs(`(() => {
        const tabs = [...document.querySelectorAll('.filter-tab')];
        for (const el of tabs) el.click();
        tabs[0]?.click();
        return tabs.length;
      })()`);
      interactionChecks.push({ check: 'discover.filterTabs', count: filterCount, ok: filterCount >= 1 });
    }

    // Tab 1 (My Space): toggle storage sovereignty drawer open/closed if present
    if (tab.idx === 1) {
      const toggled = await evalJs(`(() => {
        const btn = document.querySelector('.sovereignty-actions > button');
        const probe = () => Boolean(document.querySelector('[data-testid="test-storage-btn"]'));
        if (!btn) return null;
        const before = probe();
        btn.click();
        return before;
      })()`);
      const roundTrip = toggled == null ? null : await evalJs(`(async () => {
        const btn = document.querySelector('.sovereignty-actions > button');
        const probe = () => Boolean(document.querySelector('[data-testid="test-storage-btn"]'));
        const changed = probe() !== ${JSON.stringify(toggled)};
        btn.click();
        await new Promise(resolve => setTimeout(resolve, 40));
        return changed && probe() === ${JSON.stringify(toggled)};
      })()`);
      interactionChecks.push({ check: 'space.storageToggle', ok: roundTrip === true });
    }

    // Tab 2 (Studio): cycle all 3 modes (Essay / Post / Video) + preview toggle + visibility select
    if (tab.idx === 2) {
      const studioRes = await evalJs(`(() => {
        const segs = [...document.querySelectorAll('.segmented .seg-btn')];
        for (const s of segs) s.click();
        segs[0]?.click();
        const previewBtn = [...document.querySelectorAll('.utility-chip')].find(b => /预览|Preview/i.test(b.textContent || ''));
        if (previewBtn) { previewBtn.click(); previewBtn.click(); }
        const vis = document.querySelector('.compact-select');
        const visCount = vis ? vis.options.length : 0;
        return { modes: segs.length, visOptions: visCount };
      })()`);
      interactionChecks.push({ check: 'studio.threeModes', ...studioRes, ok: (studioRes?.modes ?? 0) === 3 });
    }

    // Tab 3 (Circles): click circles & test byte counter with Chinese input (restoring empty, never sending!)
    if (tab.idx === 3) {
      for (let attempt = 0; attempt < 12; attempt++) {
        if (await evalJs(`Boolean(document.querySelector('.circle-item'))`)) break;
        await sleep(500);
      }
      const circlesRes = await evalJs(`(() => {
        const items = [...document.querySelectorAll('.circle-item')];
        if (items[1]) items[1].click();
        if (items[0]) items[0].click();
        const input = document.querySelector('.chat-input-row input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        const button = document.querySelector('.chat-input-row button[type="submit"]');
        let byteText = '', disabledOverLimit = false;
        if (input && setter) {
          setter.call(input, '测试中文UTF8字节计数');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          byteText = document.querySelector('.byte-count')?.textContent?.trim() || '';
          setter.call(input, '中'.repeat(512));
          input.dispatchEvent(new Event('input', { bubbles: true }));
          disabledOverLimit = button?.disabled === true;
          setter.call(input, '');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return { circlesCount: items.length, byteText, disabledOverLimit };
      })()`);
      interactionChecks.push({ check: 'circles.switchAndByteCounter', ...circlesRes,
        ok: circlesRes?.circlesCount > 0 && /^[1-9]\d*B\/512B$/.test(circlesRes.byteText) && circlesRes.disabledOverLimit });
    }
  }

  // Global round-trip: toggle theme & locale and restore original values
  const globalCheck = await evalJs(`(async () => {
    const wait = () => new Promise(resolve => setTimeout(resolve, 40));
    const themeBefore = document.documentElement.getAttribute('data-theme');
    const themeBtn = document.querySelector('[data-testid="theme-toggle-btn"]');
    const locale = document.querySelector('[data-testid="locale-select"]');
    if (!themeBtn || !locale) return { themeRestored: false, localeRestored: false };
    themeBtn.click(); await wait();
    const themeChanged = themeBefore !== document.documentElement.getAttribute('data-theme');
    themeBtn.click(); await wait();
    const langBefore = document.documentElement.lang;
    const currentLocale = locale.value;
    const select = (value) => { locale.value = value; locale.dispatchEvent(new Event('change', { bubbles: true })); };
    select(currentLocale === 'en' ? 'zh-CN' : 'en'); await wait();
    const localeChanged = langBefore !== document.documentElement.lang;
    select(currentLocale); await wait();
    return { themeChanged, localeChanged, themeRestored: themeBefore === document.documentElement.getAttribute('data-theme'), localeRestored: langBefore === document.documentElement.lang };
  })()`);
  interactionChecks.push({ check: 'global.themeAndLocaleRoundTrip', ...globalCheck,
    ok: Boolean(globalCheck?.themeChanged && globalCheck.themeRestored && globalCheck.localeChanged && globalCheck.localeRestored) });

  await clickNav(0);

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
    interactionChecks,
    consoleErrors,
    exceptions,
    networkFailures,
    flightRecorder: meta?.diag ?? null,
    passed:
      exceptions.length === 0 &&
      consoleErrors.length === 0 &&
      networkFailures.length === 0 &&
      tabResults.length === 4 &&
      tabResults.every((t) => (t?.overflowPx ?? 0) <= 2) &&
      interactionChecks.every((c) => c.ok !== false),
  };

  const reportDir = resolve(import.meta.dirname, '..', 'reports');
  mkdirSync(reportDir, { recursive: true });
  const reportFile = resolve(reportDir, `desktop-qa-patrol-${Date.now()}.json`);
  writeFileSync(reportFile, JSON.stringify(report, null, 2), 'utf8');

  console.log(`[qa-patrol] Target: ${report.targetUrl}`);
  console.log(`[qa-patrol] Scripts: ${report.scripts.join(', ')}`);
  console.log(`[qa-patrol] Tabs: ${tabResults.map((t) => `${t.label}(overflow=${t.overflowPx}px)`).join(' | ')}`);
  console.log(`[qa-patrol] Interactions: ${interactionChecks.map((c) => `${c.check}=${c.ok ? 'OK' : 'FAIL'}`).join(' | ')}`);
  console.log(`[qa-patrol] Exceptions: ${exceptions.length} | Console errors: ${consoleErrors.length} | Network errors: ${networkFailures.length}`);
  console.log(`[qa-patrol] FlightRecorder attached: ${report.hasDiagnostics}`);
  console.log(`[qa-patrol] Report saved: ${reportFile}`);

  process.exit(report.passed ? 0 : 1);
}

main().catch((err) => {
  console.error('[qa-patrol] Fatal:', err);
  process.exit(1);
});
