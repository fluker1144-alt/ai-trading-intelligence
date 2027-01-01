import { prepare, buildSignal, DEFAULT_CFG } from './signals.js';
import { STRATEGIES } from './backtest.js';
import { advance, upsert, prune, freshness, dedupeOpen } from './lifecycle.js';
import { lsGet, lsSet, esc, loadAll, loadCandleFile } from './store.js';
import { sentiment } from './news.js';
import { metricsFor } from './scan.js';

export const S = {
  m: null, index: {}, indexGen: null, cd: new Map(), scan: { D: [], '15m': [] }, serverSignals: [], idx: {}, news: [], ann: [], newsGen: null, annGen: null,
  loadErrors: [], dropped: 0, imp: { D: {}, '15m': {} }, cache: new Map(),
  settings: { capital: 100000, riskPct: 1, notif: false, sound: false, tf: 'D', ...lsGet('tm_settings', {}) },
  signals: lsGet('tm_signals', []), alerts: lsGet('tm_alerts', []), alertKeys: new Set(lsGet('tm_alertkeys', [])),
  journal: lsGet('tm_journal', []), custom: lsGet('tm_custom', null),
  page: 'home', sel: { sym: null, tf: 'D' }, lastLoad: null, firstRun: lsGet('tm_signals', null) === null,
  listeners: new Set(),
};
export const saveSettings = () => lsSet('tm_settings', S.settings);
export const onChange = (fn) => S.listeners.add(fn);
const notify = () => S.listeners.forEach((f) => f());

export const isImported = (sym, tf) => !!S.imp[tf][sym];
export function symbols() {
  const set = new Set(Object.keys(S.index));
  for (const tf of ['D', '15m']) for (const s of Object.keys(S.imp[tf])) set.add(s);
  return [...set];
}
export const meta = (sym) => (S.index[sym] ? { name: S.index[sym].n, exchange: S.index[sym].x } : (S.imp.D[sym] || S.imp['15m'][sym] || { name: sym, exchange: '' }));
export const shortSym = (s) => s.replace(/\.(NS|BO)$/, '');
export function hasTf(sym, tf) { if (isImported(sym, tf)) return true; const e = S.index[sym]; return !!(e && (tf === 'D' ? e.dT : e.iT)); }
export function candles(sym, tf) { const imp = S.imp[tf][sym]; if (imp) return imp.candles; return S.cd.get(`${sym}|${tf}`)?.candles || null; }
export function topLiquid(n, tf = 'D') {
  return Object.values(S.index).filter((e) => (tf === 'D' ? e.dT : e.iT) && freshness(tf === 'D' ? e.dT : e.iT, tf).level !== 'bad').sort((a, b) => b.turn - a.turn).slice(0, n).map((e) => e.s);
}

// load price history on demand (daily -> data/d, 15-min -> data/i)
export async function ensure(pairs) {
  const need = [...new Map(pairs.filter(([s, tf]) => !candles(s, tf) && hasTf(s, tf) && !isImported(s, tf)).map(([s, tf]) => [`${s}|${tf}`, [s, tf]])).values()];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(6, need.length) }, async () => {
    while (i < need.length) {
      const [s, tf] = need[i++]; const e = S.index[s];
      try { const r = await loadCandleFile(tf === 'D' ? 'd' : 'i', e.k, S.indexGen); S.cd.set(`${s}|${tf}`, r); S.dropped += r.dropped; }
      catch (err) { S.loadErrors = [...S.loadErrors.slice(-4), String(err.message)]; }
    }
  }));
}

export function ctx(sym, tf) {
  const c = candles(sym, tf); if (!c || c.length < 60) return null;
  const k = `${sym}|${tf}|${c.length}|${c[c.length - 1].t}`;
  if (!S.cache.has(k)) { if (S.cache.size > 300) S.cache.clear(); S.cache.set(k, prepare(c, tf !== 'D')); }
  return S.cache.get(k);
}
export function metrics(sym, tf) { const x = ctx(sym, tf); return x ? metricsFor(x, sym, tf) : null; }
// scanner rows: server-computed for the whole universe + locally computed for imported files
export function scanRows(tf) {
  const rows = S.scan[tf].filter((r) => !r.stale && !isImported(r.sym, tf));
  for (const s of Object.keys(S.imp[tf])) { const m = metrics(s, tf); if (m) rows.push(m); }
  return rows;
}

export function fresh(sym, tf) {
  const c = candles(sym, tf); const e = S.index[sym];
  const last = c ? c[c.length - 1].t : e ? (tf === 'D' ? e.dT : e.iT) : null;
  const f = freshness(last, tf);
  if (c && isImported(sym, tf)) return { label: 'IMPORTED FILE', level: 'warn', ageMin: f.ageMin };
  return f;
}
const staleFeed = (sym, tf) => !isImported(sym, tf) && fresh(sym, tf).level === 'bad';
export function datasetFresh() {
  const v = Object.values(S.index); const mx = (k) => v.reduce((a, e) => (e[k] && e[k] > a ? e[k] : a), 0) || null;
  return { D: freshness(mx('dT'), 'D'), I: freshness(mx('iT'), '15m'), maxD: mx('dT'), maxI: mx('iT') };
}

// ---------- alerts ----------
let audio;
function beep() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); const o = audio.createOscillator(), g = audio.createGain(); o.connect(g); g.connect(audio.destination); o.frequency.value = 880; g.gain.setValueAtTime(0.08, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35); o.start(); o.stop(audio.currentTime + 0.36); } catch { /* sound optional */ } }
export function emitAlert(type, title, body, key, silent = false) {
  if (S.alertKeys.has(key)) return false;
  S.alertKeys.add(key); lsSet('tm_alertkeys', [...S.alertKeys].slice(-800));
  if (silent) return false;
  const a = { type, title, body, at: Date.now() };
  S.alerts.unshift(a); S.alerts = S.alerts.slice(0, 200); lsSet('tm_alerts', S.alerts);
  const t = document.getElementById('toast');
  if (t) { const d = document.createElement('div'); d.innerHTML = `<b>${esc(title)}</b><br><span class="muted tiny">${esc(body)}</span>`; t.appendChild(d); setTimeout(() => d.remove(), 6000); }
  if (S.settings.notif && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(title, { body }); } catch { /* ignore */ } }
  if (S.settings.sound) beep();
  return true;
}
export async function enableNotifications() {
  if (!('Notification' in window)) return 'unsupported';
  const p = await Notification.requestPermission(); S.settings.notif = p === 'granted'; saveSettings(); return p;
}

const EVT_TITLE = { entry: 'Entry triggered', stop: 'Stop-loss reached', target1: 'Target 1 reached', target2: 'Target 2 reached', target3: 'Target 3 reached' };
// Merge server signals (whole universe) + local signals (imported files), revalidate against candles,
// expire stale/never-triggered ones, and fire alerts. Alerts are capped per refresh to avoid floods.
export async function refreshSignals() {
  const silent = S.firstRun; const incoming = [...S.serverSignals];
  for (const tf of ['D', '15m']) for (const sym of Object.keys(S.imp[tf])) {
    const x = ctx(sym, tf); if (!x) continue; const n = x.c.length;
    for (let i = Math.max(51, n - (tf === 'D' ? DEFAULT_CFG.validBarsDaily : DEFAULT_CFG.validBarsIntraday)); i < n; i++) { const s = buildSignal(x, i, sym, DEFAULT_CFG, tf); if (s) incoming.push(s); }
  }
  const { list, added } = upsert(S.signals, dedupeOpen(S.signals, incoming));
  const open = list.filter((s) => !s.closed).sort((a, b) => b.evidenceScore - a.evidenceScore).slice(0, 150);
  await ensure(open.map((s) => [s.sym, s.tf]));
  const addedIds = new Set(added.map((s) => s.id));
  const next = list.map((s) => {
    const c = candles(s.sym, s.tf); if (!c) return s;
    const a = advance(s, c); const prevN = (s.events || []).length;
    if (!a.closed && staleFeed(s.sym, s.tf)) return { ...a, status: 'expired', closed: true, staleExpired: true, generatedAt: s.generatedAt };
    if (!addedIds.has(s.id)) for (const ev of a.events.slice(prevN)) if (EVT_TITLE[ev.type]) emitAlert(ev.type.startsWith('target') ? 'target' : ev.type, `${EVT_TITLE[ev.type]}: ${shortSym(s.sym)} ${s.direction}`, `${s.tf} @ ${ev.price?.toFixed(2)}`, `${s.id}|${ev.type}`, silent);
    return { ...a, generatedAt: s.generatedAt };
  });
  added.sort((a, b) => b.evidenceScore - a.evidenceScore).forEach((s, k) => {
    const a = next.find((x) => x.id === s.id);
    if (a && !a.closed) emitAlert(s.direction, `New ${s.direction} signal: ${shortSym(s.sym)} (${s.tf})`, `Entry ${s.entry.toFixed(2)} · SL ${s.stop.toFixed(2)} · evidence ${s.evidenceScore}%`, `new|${s.id}`, silent || k >= 8);
  });
  S.signals = prune(next).slice(0, 1500); lsSet('tm_signals', S.signals);
  // breakouts + sweeps from the scanner rows (latest bar), top 8 by volume each
  for (const tf of ['D', '15m']) {
    const rows = scanRows(tf);
    rows.filter((r) => r.breakout || r.breakdown).sort((a, b) => (b.vol || 0) - (a.vol || 0)).slice(0, 8).forEach((r) => emitAlert('breakout', `${r.breakout ? 'Breakout' : 'Breakdown'}: ${shortSym(r.sym)} (${tf})`, `Close ${r.ltp.toFixed(2)} beyond 20-bar range on ${(r.vol || 0).toFixed(1)}× volume`, `brk|${r.sym}|${tf}|${r.t}`, silent));
    rows.filter((r) => r.sweepNow).sort((a, b) => (b.vol || 0) - (a.vol || 0)).slice(0, 8).forEach((r) => emitAlert('sweep', `Liquidity sweep (${r.sweepNow}): ${shortSym(r.sym)} (${tf})`, `Swing level taken and rejected on the latest bar`, `sw|${r.sym}|${tf}|${r.t}`, silent));
  }
  let k = 0;
  for (const n of S.news) { if (k >= 3) break; const s = sentiment(n.title); if (s.important && n.t && Date.now() - n.t < 86400000) { if (emitAlert('news', `Important news${n.symbol && n.symbol !== 'MARKET' ? ': ' + shortSym(n.symbol) : ''}`, n.title, `news|${n.link}`, silent)) k++; } }
  S.firstRun = false; notify();
}

export async function reload() {
  const r = await loadAll();
  S.m = r.manifest; S.loadErrors = r.errors || [];
  if (r.index) {
    S.index = Object.fromEntries((r.index.symbols || []).map((e) => [e.s, e])); S.indexGen = r.index.generatedAt;
    S.scan = { D: r.scan?.D || [], '15m': r.scan?.['15m'] || [] }; S.serverSignals = r.sigs?.signals || [];
    S.idx = r.idx || {}; S.news = r.news.items || []; S.newsGen = r.news.generatedAt; S.ann = r.ann.items || []; S.annGen = r.ann.generatedAt;
    S.cd.clear();
  }
  S.cache.clear(); S.lastLoad = Date.now();
  if (symbols().length) await refreshSignals(); else notify();
  return r;
}
export function addImported(sym, tf, cs, name) {
  S.imp[tf][sym] = { name: name || sym, exchange: 'USER', candles: cs, importedAt: Date.now() };
  S.cache.clear(); if (symbols().length) refreshSignals();
}
export const journalAdd = (e) => { S.journal.unshift({ id: Date.now() + Math.random(), at: Date.now(), ...e }); lsSet('tm_journal', S.journal); notify(); };
export const journalSave = () => { lsSet('tm_journal', S.journal); notify(); };
