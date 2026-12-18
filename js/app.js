import { S, reload, onChange } from './state.js';
import { $, $$, esc, chip, ago, freshChip, fresh, symbols } from './ui.js';
import { home, signals, scanner, charts, orderblocks } from './views1.js';
import { timemachine, algo, backtest } from './views2.js';
import { news, calc, journal, health } from './views3.js';
import { marketOpenIST } from './lifecycle.js';

const PAGES = { home, signals, scanner, charts, orderblocks, timemachine, algo, backtest, news, calc, journal, health };
const NAV = [['home', '◈', 'Home Dashboard'], ['signals', '⚡', 'AI Trade Signals'], ['scanner', '◎', 'Market Scanner'], ['charts', '▤', 'Advanced Charts'], ['orderblocks', '▦', 'Order Block Intel'], ['timemachine', '⏪', 'Time Machine'], ['algo', '⚙', 'Algo Strategies'], ['backtest', '↺', 'Backtesting'], ['news', '✎', 'Market News'], ['calc', '₹', 'Profit Calculator'], ['journal', '▣', 'Trading Journal'], ['health', '♥', 'System Health']];

document.body.innerHTML = `<aside id="side"><div class="brand"><div class="logo">TM</div><div>TIME MACHINE<small>AI DAY TRADER</small></div></div><nav>${NAV.map(([k, i, n]) => `<button data-p="${k}"><span style="width:16px;text-align:center">${i}</span>${n}</button>`).join('')}</nav>
<div style="flex:1"></div><div class="tiny muted" style="padding:8px">Educational analysis tool. Not investment advice. No broker connection. No strategy guarantees profit.</div></aside>
<div class="content"><div class="topbar"><div class="row"><button class="menu-btn" id="mb">☰</button><b id="ptitle"></b></div><div class="row" id="status"></div></div>
<div id="banner"></div><main id="view"></main></div><div class="toast" id="toast"></div>`;

let current = null;
function page() { const k = (location.hash || '#home').slice(1); return PAGES[k] ? k : 'home'; }
function show() {
  const k = page(); if (current && PAGES[current].stop) PAGES[current].stop(); current = k; S.page = k;
  $$('nav button').forEach((b) => b.classList.toggle('on', b.dataset.p === k));
  $('#ptitle').textContent = PAGES[k].title; $('#side').classList.remove('open');
  PAGES[k].render($('#view')); window.scrollTo(0, 0); status();
}
function status() {
  const m = S.m, syms = symbols();
  const f = syms.length ? fresh(syms[0], S.settings.tf === '15m' ? '15m' : 'D') : null;
  const prov = m?.providers?.filter((p) => !p.ok).length || 0;
  $('#status').innerHTML = `${marketOpenIST() ? chip('NSE/BSE session open', 'warn') : chip('Market closed', 'ok')}${syms.length ? chip(`${syms.length} symbols`, 'ok') : chip('No data', 'bad')}${m?.generatedAt ? chip(`data ${ago(m.generatedAt)}`, Date.now() - m.generatedAt > 26 * 3600000 ? 'bad' : 'ok') : ''}${prov ? chip(`${prov} provider issue${prov > 1 ? 's' : ''}`, 'bad') : ''}<span class="tiny muted">delayed / end-of-day data — not live</span>`;
  $('#banner').innerHTML = S.updateReady ? `<div class="notice info" style="margin:10px 20px"><b>A new version of the app is available.</b> <button id="upd">Reload now</button></div>` : '';
  $('#upd')?.addEventListener('click', () => location.reload());
}
window.addEventListener('hashchange', show);
$$('nav button').forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.p; }));
$('#mb').addEventListener('click', () => $('#side').classList.toggle('open'));

// re-render live pages when data changes, but never while the user is typing in a field
onChange(() => { status(); const p = PAGES[current]; if (p?.live && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) p.render($('#view')); });

// ---- automatic updates: data every 5 min, new app version every 10 min ----
async function checkData() {
  try {
    const r = await fetch(`data/manifest.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
    const m = await r.json();
    if (m.generatedAt !== S.m?.generatedAt || m.status !== S.m?.status) await reload();
  } catch (e) { S.loadErrors = [`manifest check failed: ${e.message}`]; status(); }
}
async function checkVersion() {
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) return;
    const v = (await r.json()).version; if (!S.version) S.version = v; else if (v !== S.version) S.updateReady = true; status();
  } catch { /* offline: ignore */ }
}
setInterval(checkData, 5 * 60000); setInterval(checkVersion, 10 * 60000); setInterval(status, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkData(); checkVersion(); } });

(async () => { await checkVersion(); await reload(); show(); })();
