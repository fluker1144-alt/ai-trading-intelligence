import { S, symbols, meta, shortSym, candles, fresh, ensure, hasTf } from './state.js';
import { esc } from './store.js';
export { esc };

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const num = (n, d = 2) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const pct = (n, d = 2) => (n == null || !Number.isFinite(n) ? '—' : (n >= 0 ? '+' : '') + n.toFixed(d) + '%');
export const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'dn' : 'muted');
export const inr = (n, d = 0) => (n == null || !Number.isFinite(n) ? '—' : (n < 0 ? '-₹' : '₹') + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const ist = (t) => (t ? new Date(t + 19800000).toISOString().replace('T', ' ').slice(0, 16) + ' IST' : '—');
export const ago = (t) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
export const chip = (label, level = 'ok') => `<span class="chip ${level}"><i class="dot"></i>${esc(label)}</span>`;
export const freshChip = (f) => chip(f.label + (f.ageMin != null ? ` · ${ago(Date.now() - f.ageMin * 60000)}` : ''), f.level);

export function symSelect(id, selected) {
  const all = symbols().sort();
  return `<input id="${id}" list="${id}_dl" value="${esc(selected)}" placeholder="type symbol or company" autocomplete="off" style="width:240px"><datalist id="${id}_dl">${all.map((x) => `<option value="${esc(x)}">${esc(meta(x).name)}</option>`).join('')}</datalist>`;
}
// resolve what the user typed ("RELIANCE", "reliance.ns") to a known symbol, or null
export function pickSym(v) {
  const t = String(v || '').trim().toUpperCase(); if (!t) return null; const all = symbols();
  return all.includes(t) ? t : all.find((x) => shortSym(x) === t) || null;
}
// if price history for these symbols is not loaded yet: show a loader, fetch it, then call again()
export function needData(el, pairs, again) {
  const miss = pairs.filter(([s, tf]) => hasTf(s, tf) && !candles(s, tf)); if (!miss.length) return false;
  el.innerHTML = '<div class="card muted">Loading price history…</div>';
  ensure(miss).then(again);
  return true;
}
export function tfSelect(id, tf) { return `<select id="${id}"><option value="D" ${tf === 'D' ? 'selected' : ''}>Daily (end-of-day)</option><option value="15m" ${tf === '15m' ? 'selected' : ''}>15-min (delayed)</option></select>`; }

export function noData(extra = '') {
  const m = S.m;
  const why = !m ? 'Loading…' : m.status === 'empty' ? 'No market data has been fetched yet.' : m.status === 'error' ? 'The last data refresh failed and no earlier data is stored.' : 'No symbols with enough history (60+ bars).';
  return `<div class="card empty"><h2>No market data to analyse</h2><p class="muted">${esc(why)} This app never invents prices — it shows nothing until real data exists.</p>
  <p>• Run the <b>“Update market data”</b> workflow in the GitHub repo (Actions tab → Run workflow), or<br>• import your own OHLCV CSV (Health → Import CSV).</p>${extra}</div>`;
}
export function download(name, text, type = 'text/csv') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const csvCell = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"';
export function lineSvg(points, { w = 640, h = 160, color = '#22c55e', base = null } = {}) {
  if (points.length < 2) return '<div class="muted tiny">Not enough points</div>';
  const ys = points.map((p) => p.v), lo = Math.min(...ys, base ?? Infinity), hi = Math.max(...ys, base ?? -Infinity), sp = hi - lo || 1;
  const X = (i) => (i / (points.length - 1)) * (w - 4) + 2, Y = (v) => h - 4 - ((v - lo) / sp) * (h - 8);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const b = base != null ? `<line x1="0" x2="${w}" y1="${Y(base)}" y2="${Y(base)}" stroke="#394453" stroke-dasharray="4 4"/>` : '';
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none">${b}<path d="${d}" fill="none" stroke="${color}" stroke-width="2"/></svg>`;
}
export function statGrid(st) {
  const cell = (k, v, c = '') => `<div class="card"><div class="muted tiny">${k}</div><div class="metric ${c}">${v}</div></div>`;
  return `<div class="grid g4">${cell('Trades', st.n)}${cell('Win rate', st.n ? st.winRate.toFixed(1) + '%' : '—')}${cell('Net P&L', inr(st.netTotal), cls(st.netTotal))}${cell('Return', pct(st.returnPct), cls(st.returnPct))}
  ${cell('Avg P&L / trade', inr(st.avgNet), cls(st.avgNet))}${cell('Avg win / loss', `${inr(st.avgWin)} / ${inr(st.avgLoss)}`)}${cell('Profit factor', st.profitFactor === Infinity ? '∞' : st.profitFactor.toFixed(2))}${cell('Max drawdown', `${inr(st.maxDD)} (${st.maxDDPct.toFixed(1)}%)`, 'dn')}
  ${cell('Avg reward:risk (realised)', st.avgRR ? st.avgRR.toFixed(2) : '—')}${cell('Expectancy (R)', st.expectancyR.toFixed(2), cls(st.expectancyR))}${cell('Est. costs paid', inr(st.costs))}</div>`;
}
export const go = (page, sel) => { if (sel) Object.assign(S.sel, sel); location.hash = page; };
export { S, symbols, meta, shortSym, candles, fresh, hasTf };
