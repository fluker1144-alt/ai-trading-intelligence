import { prepare, buildSignal, evaluate, DEFAULT_CFG } from './signals.js';
import { STRATEGIES } from './backtest.js';
import { advance, upsert, prune, freshness, dedupeOpen } from './lifecycle.js';
import { lsGet, lsSet, esc, loadAll } from './store.js';
import { sentiment } from './news.js';

export const S = {
  m: null, daily: {}, intra: {}, idx: {}, news: [], ann: [], newsGen: null, annGen: null, loadErrors: [], dropped: 0,
  imp: { D: {}, '15m': {} }, cache: new Map(),
  settings: { capital: 100000, riskPct: 1, notif: false, sound: false, tf: 'D', ...lsGet('tm_settings', {}) },
  signals: lsGet('tm_signals', []), alerts: lsGet('tm_alerts', []), alertKeys: new Set(lsGet('tm_alertkeys', [])),
  journal: lsGet('tm_journal', []), custom: lsGet('tm_custom', null),
  page: 'home', sel: { sym: null, tf: 'D' }, lastLoad: null, firstRun: lsGet('tm_signals', null) === null,
  listeners: new Set(),
};
export const saveSettings = () => lsSet('tm_settings', S.settings);
export const onChange = (fn) => S.listeners.add(fn);
const notify = () => S.listeners.forEach((f) => f());

export function symbols() {
  const set = new Map();
  for (const [s, v] of Object.entries(S.daily)) set.set(s, v);
  for (const [s, v] of Object.entries(S.intra)) if (!set.has(s)) set.set(s, v);
  for (const tf of ['D', '15m']) for (const [s, v] of Object.entries(S.imp[tf])) if (!set.has(s)) set.set(s, { name: s + ' (imported)', exchange: 'USER' });
  return [...set.keys()].filter((s) => !s.startsWith('^'));
}
export const meta = (sym) => S.daily[sym] || S.intra[sym] || S.imp.D[sym] || S.imp['15m'][sym] || { name: sym, exchange: '' };
export const shortSym = (s) => s.replace(/\.(NS|BO)$/, '');
export function candles(sym, tf) {
  const imp = S.imp[tf][sym]; if (imp) return imp.candles;
  return (tf === 'D' ? S.daily : S.intra)[sym]?.candles || null;
}
export const isImported = (sym, tf) => !!S.imp[tf][sym];

export function ctx(sym, tf) {
  const c = candles(sym, tf); if (!c || c.length < 60) return null;
  const k = `${sym}|${tf}|${c.length}|${c[c.length - 1].t}`;
  if (!S.cache.has(k)) {
    if (S.cache.size > 300) S.cache.clear();
    S.cache.set(k, prepare(c, tf !== 'D'));
  }
  return S.cache.get(k);
}

// per-symbol scanner metrics (transparent, all derived from the last bar)
export function metrics(sym, tf) {
  const x = ctx(sym, tf); if (!x) return null;
  const { c, ind, res } = x, i = c.length - 1;
  const ev = evaluate(x, i); if (!ev) return null;
  const st = ev.state, prev = c[i - 1];
  const rs = res.sweeps.filter((s) => s.at > i - 5).pop(), choch = res.events.filter((e) => e.kind === 'CHoCH' && e.at > i - 5).pop();
  const r = ind.rsi[i];
  return {
    sym, tf, ltp: c[i].c, chg: (c[i].c / prev.c - 1) * 100, vol: ind.volRatio[i], rsi: r, roc: ind.roc10[i], trend: st.trend,
    score: ev.score, evidence: Math.round(Math.abs(ev.score) / ev.max * 100), dir: ev.direction,
    breakout: ind.hh20[i] != null && c[i].c > ind.hh20[i] && (ind.volRatio[i] || 0) >= 1.2,
    breakdown: ind.ll20[i] != null && c[i].c < ind.ll20[i] && (ind.volRatio[i] || 0) >= 1.2,
    revBull: r != null && r <= 35 && ((rs && rs.dir === 'bull') || (choch && choch.dir === 'bull')),
    revBear: r != null && r >= 65 && ((rs && rs.dir === 'bear') || (choch && choch.dir === 'bear')),
    t: c[i].t, sweepNow: res.sweeps.find((s) => s.at === i) || null,
  };
}

export function fresh(sym, tf) {
  const c = candles(sym, tf); const f = freshness(c ? c[c.length - 1].t : null, tf);
  // user-imported files are historical study data: label them as such instead of "delayed"
  if (c && isImported(sym, tf)) return { label: 'IMPORTED FILE', level: 'warn', ageMin: f.ageMin };
  return f;
}
const staleFeed = (sym, tf) => !isImported(sym, tf) && fresh(sym, tf).level === 'bad';

// ---------- alerts ----------
let audio;
function beep() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); const o = audio.createOscillator(), g = audio.createGain(); o.connect(g); g.connect(audio.destination); o.frequency.value = 880; g.gain.setValueAtTime(0.08, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35); o.start(); o.stop(audio.currentTime + 0.36); } catch { /* sound optional */ } }
export function emitAlert(type, title, body, key, silent = false) {
  if (S.alertKeys.has(key)) return false;
  S.alertKeys.add(key); lsSet('tm_alertkeys', [...S.alertKeys].slice(-600));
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
// Generate / revalidate signals, expire old ones and fire alerts. Everything is derived from candles only.
export function refreshSignals() {
  const silent = S.firstRun; const incoming = [];
  for (const tf of ['D', '15m']) for (const sym of symbols()) {
    const x = ctx(sym, tf); if (!x || staleFeed(sym, tf)) continue; // never signal off stale feed data
    const n = x.c.length;
    for (let i = Math.max(51, n - (tf === 'D' ? DEFAULT_CFG.validBarsDaily : DEFAULT_CFG.validBarsIntraday)); i < n; i++) {
      const s = buildSignal(x, i, sym, DEFAULT_CFG, tf); if (s) incoming.push(s);
    }
  }
  const { list, added } = upsert(S.signals, dedupeOpen(S.signals, incoming));
  const addedIds = new Set(added.map((s) => s.id));
  const next = list.map((s) => {
    const c = candles(s.sym, s.tf); if (!c) return s;
    let a = advance(s, c); const prevN = (s.events || []).length;
    if (!a.closed && staleFeed(s.sym, s.tf)) return { ...a, status: 'expired', closed: true, staleExpired: true, generatedAt: s.generatedAt };
    if (!addedIds.has(s.id)) for (const ev of a.events.slice(prevN)) if (EVT_TITLE[ev.type]) emitAlert(ev.type.startsWith('target') ? 'target' : ev.type, `${EVT_TITLE[ev.type]}: ${shortSym(s.sym)} ${s.direction}`, `${s.tf} @ ${ev.price?.toFixed(2)}`, `${s.id}|${ev.type}`, silent);
    return { ...a, generatedAt: s.generatedAt };
  });
  for (const s of added) {
    const a = next.find((x) => x.id === s.id);
    if (a && !a.closed) emitAlert(s.direction, `New ${s.direction} signal: ${shortSym(s.sym)} (${s.tf})`, `Entry ${s.entry.toFixed(2)} · SL ${s.stop.toFixed(2)} · evidence ${s.evidenceScore}%`, `new|${s.id}`, silent);
  }
  S.signals = prune(next); lsSet('tm_signals', S.signals);
  // breakouts + liquidity sweeps on the latest bar
  for (const tf of ['D', '15m']) for (const sym of symbols()) {
    const x = ctx(sym, tf); if (!x || staleFeed(sym, tf)) continue; const i = x.c.length - 1;
    const b = STRATEGIES.breakout.f(x, i);
    if (b) emitAlert('breakout', `${b === 'BUY' ? 'Breakout' : 'Breakdown'}: ${shortSym(sym)} (${tf})`, `Close ${x.c[i].c.toFixed(2)} beyond 20-bar range on volume`, `brk|${sym}|${tf}|${x.c[i].t}`, silent);
    const sw = x.res.sweeps.find((q) => q.at === i);
    if (sw) emitAlert('sweep', `Liquidity sweep (${sw.dir}): ${shortSym(sym)} (${tf})`, `Swing ${sw.level.toFixed(2)} taken and rejected`, `sw|${sym}|${tf}|${x.c[i].t}`, silent);
  }
  let k = 0;
  for (const n of S.news) { if (k >= 3) break; const s = sentiment(n.title); if (s.important && n.t && Date.now() - n.t < 86400000) { if (emitAlert('news', `Important news${n.symbol && n.symbol !== 'MARKET' ? ': ' + shortSym(n.symbol) : ''}`, n.title, `news|${n.link}`, silent)) k++; } }
  S.firstRun = false; notify();
}

export async function reload() {
  const r = await loadAll();
  S.m = r.manifest; S.loadErrors = r.errors || [];
  if (r.daily) { S.daily = r.daily.map; S.intra = r.intra.map; S.idx = r.idx.map; S.dropped = r.daily.dropped + r.intra.dropped; S.news = r.news.items || []; S.newsGen = r.news.generatedAt; S.ann = r.ann.items || []; S.annGen = r.ann.generatedAt; }
  S.cache.clear(); S.lastLoad = Date.now();
  if (symbols().length) refreshSignals(); else notify();
  return r;
}
export function addImported(sym, tf, cs, name) {
  S.imp[tf][sym] = { name: name || sym, exchange: 'USER', candles: cs, importedAt: Date.now() };
  S.cache.clear(); if (symbols().length) refreshSignals();
}
export const journalAdd = (e) => { S.journal.unshift({ id: Date.now() + Math.random(), at: Date.now(), ...e }); lsSet('tm_journal', S.journal); notify(); };
export const journalSave = () => { lsSet('tm_journal', S.journal); notify(); };
