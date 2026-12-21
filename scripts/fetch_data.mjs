// Server-side pipeline (GitHub Actions). Fetches REAL data, then precomputes the scanner + signals for the
// whole NSE universe using the same engine modules the browser uses. Never invents data: on failure the
// previous good file is kept (and flagged by age), and the error is recorded in manifest.json.
//   Yahoo Finance chart API  -> data/d/<KEY>.json (daily), data/i/<KEY>.json (15m, liquid names), indices.json
//   NSE equity list (CSV)    -> universe_all.json (every EQ-series company)
//   Google News RSS          -> data/news.json      BSE announcements -> data/announcements.json
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCandles } from '../js/indicators.js';
import { prepare, buildSignal, DEFAULT_CFG } from '../js/signals.js';
import { metricsFor, roundRow } from '../js/scan.js';
import { advance, dedupeOpen, freshness } from '../js/lifecycle.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'Mozilla/5.0 (compatible; TimeMachineDayTrader/2.0)';
const FAST = !!process.env.TM_FAST;
const sleep = (ms) => (FAST ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
const now = () => Date.now();
const r2 = (x) => Math.round(x * 100) / 100;
export const keyOf = (sym) => sym.replace(/\.(NS|BO)$/, '').replace(/[^A-Za-z0-9_-]/g, '_');
const dataDir = () => process.env.TM_DATA_DIR || join(ROOT, 'data');
const rootDir = () => process.env.TM_ROOT_DIR || ROOT;

async function readJson(p, fb) { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fb; } }
async function writeJson(p, obj) { await mkdir(dirname(p), { recursive: true }); await writeFile(p, JSON.stringify(obj)); }

let penalty = 0; // adaptive delay (ms) added before every request after rate-limit responses
let deadline = Infinity;
const expired = (d = deadline) => now() > d;
async function getText(url, headers = {}, tries = 3) {
  let err;
  for (let k = 0; k < tries; k++) {
    try {
      if (penalty) await sleep(penalty);
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 25000);
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*', ...headers }, signal: ctl.signal });
      clearTimeout(to);
      if (res.status === 429) { penalty = Math.min(penalty + 300, 3000); await sleep(2500 * (k + 1)); throw new Error('HTTP 429 (rate limited)'); }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      penalty = Math.max(0, penalty - 25);
      return await res.text();
    } catch (e) { err = e; if (/HTTP 404/.test(String(e.message))) break; await sleep(700 * (k + 1)); }
  }
  throw err;
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

// ---------- universe: every NSE EQ-series company ----------
export function parseCsvLine(line) {
  const out = []; let cur = '', q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out.map((x) => x.trim());
}
export function parseEquityCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const head = parseCsvLine(lines[0]).map((h) => h.toUpperCase());
  const iS = head.indexOf('SYMBOL'), iN = head.findIndex((h) => h.startsWith('NAME')), iT = head.indexOf('SERIES');
  if (iS < 0 || iT < 0) throw new Error('unexpected NSE csv header');
  const out = [];
  for (const l of lines.slice(1)) {
    const f = parseCsvLine(l);
    if (f[iT] !== 'EQ' || !/^[A-Z0-9&-]{1,20}$/.test(f[iS] || '')) continue;
    out.push({ symbol: `${f[iS]}.NS`, name: f[iN] || f[iS], exchange: 'NSE' });
  }
  return out;
}
async function loadUniverse(uni) {
  const file = join(rootDir(), 'universe_all.json');
  let stocks = null, source = '';
  try {
    stocks = parseEquityCsv(await getText('https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv', { referer: 'https://www.nseindia.com/' }, 3));
    if (stocks.length < 500) throw new Error(`only ${stocks.length} rows`);
    source = 'NSE equity list (live download)';
    await writeJson(file, { source: 'NSE EQUITY_L.csv', fetchedAt: now(), stocks });
  } catch (e) {
    const cached = await readJson(file, null);
    if (cached?.stocks?.length) { stocks = cached.stocks; source = `cached NSE list from ${new Date(cached.fetchedAt).toISOString().slice(0, 10)} (download failed: ${e.message})`; }
    else { stocks = uni.stocks; source = `fallback short list (NSE download failed: ${e.message})`; }
  }
  const have = new Set(stocks.map((s) => s.symbol));
  for (const s of uni.stocks) if (!have.has(s.symbol)) stocks.push(s);
  return { stocks, source };
}

// ---------- Yahoo ----------
export function parseYahoo(json) {
  const r = json?.chart?.result?.[0];
  if (!r || !r.timestamp) throw new Error(json?.chart?.error?.description || 'no result');
  const q = r.indicators?.quote?.[0]; if (!q) throw new Error('no quote block');
  const rows = r.timestamp.map((t, i) => [t * 1000, q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i], q.volume?.[i]]);
  const v = validateCandles(rows.filter((x) => x[4] != null));
  return { candles: v.candles.map((x) => [x.t, r2(x.o), r2(x.h), r2(x.l), r2(x.c), x.v]), dropped: v.dropped, reasons: v.reasons, meta: { currency: r.meta?.currency, exchange: r.meta?.exchangeName, regularMarketTime: r.meta?.regularMarketTime ? r.meta.regularMarketTime * 1000 : null } };
}
const yahooUrl = (s, range, interval) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=${range}&interval=${interval}&includePrePost=false`;

async function fetchBatch({ stocks, kind, range, interval, label, min = 5, until = deadline }) {
  const dir = join(dataDir(), kind); const errors = []; let ok = 0, skipped = 0; const total = stocks.length;
  await pool(stocks, 5, async (s) => {
    if (expired(until)) { skipped++; return; }
    try {
      const p = parseYahoo(JSON.parse(await getText(yahooUrl(s.symbol, range, interval))));
      if (p.candles.length < min) throw new Error('too few valid candles');
      await writeJson(join(dir, `${keyOf(s.symbol)}.json`), { symbol: s.symbol, name: s.name, exchange: s.exchange, fetchedAt: now(), dropped: p.dropped, meta: p.meta, candles: p.candles });
      ok++;
    } catch (e) { errors.push({ symbol: s.symbol, error: String(e.message || e) }); }
    await sleep(60);
  });
  console.log(`[${label}] ok=${ok}/${total} errors=${errors.length} skipped(time budget)=${skipped} penalty=${penalty}ms`);
  return { name: `Yahoo Finance ${label}`, ok: ok > 0 || total === 0 || (errors.length > 0 && errors.every((e) => /too few valid candles/.test(e.error || ''))), okCount: ok, total, errors: errors.slice(0, 8), failed: errors.length, skipped, lastSuccess: ok > 0 ? now() : null };
}

async function fetchIndices(list) {
  const out = { source: 'Yahoo Finance (unofficial)', interval: '1d', generatedAt: now(), symbols: {} };
  const prev = await readJson(join(dataDir(), 'indices.json'), { symbols: {} }); const errors = []; let ok = 0;
  await pool(list, 4, async (s) => {
    try { const p = parseYahoo(JSON.parse(await getText(yahooUrl(s.symbol, '5d', '1d')))); if (p.candles.length < 2) throw new Error('too few valid candles'); out.symbols[s.symbol] = { name: s.name, exchange: s.exchange, candles: p.candles }; ok++; }
    catch (e) { errors.push({ symbol: s.symbol, error: String(e.message || e) }); if (prev.symbols?.[s.symbol]) out.symbols[s.symbol] = { ...prev.symbols[s.symbol], stale: true }; }
  });
  await writeJson(join(dataDir(), 'indices.json'), out);
  return { name: 'Yahoo Finance indices', ok: ok > 0, okCount: ok, total: list.length, errors, lastSuccess: ok ? now() : null };
}

// ---------- news / announcements ----------
const decode = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, '').trim();
export function parseRss(xml, max = 8) {
  const items = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const g = (tag) => { const x = m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return x ? decode(x[1]) : ''; };
    const link = g('link'); const t = Date.parse(g('pubDate'));
    if (!/^https:\/\//.test(link)) continue;
    items.push({ title: g('title'), link, source: g('source'), t: Number.isFinite(t) ? t : null });
    if (items.length >= max) break;
  }
  return items;
}
async function fetchNews(top) {
  const prev = await readJson(join(dataDir(), 'news.json'), { items: [] });
  const queries = [{ key: 'MARKET', q: 'Sensex Nifty stock market India' }, { key: 'MARKET', q: 'RBI SEBI India markets' }, ...top.map((s) => ({ key: s.symbol, q: `${s.name} share NSE` }))];
  const items = []; const errors = [];
  await pool(queries, 4, async ({ key, q }) => {
    try { const xml = await getText(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`); for (const it of parseRss(xml, key === 'MARKET' ? 12 : 4)) items.push({ ...it, symbol: key }); }
    catch (e) { errors.push({ query: q, error: String(e.message || e) }); }
    await sleep(120);
  });
  const seen = new Set(); const uniq = items.filter((x) => (seen.has(x.link + x.symbol) ? false : seen.add(x.link + x.symbol)));
  const ok = uniq.length > 0;
  await writeJson(join(dataDir(), 'news.json'), { source: 'Google News RSS (headlines; publishers retain copyright)', generatedAt: ok ? now() : prev.generatedAt ?? null, items: ok ? uniq : prev.items, stale: !ok });
  console.log(`[news] items=${uniq.length} errors=${errors.length}`);
  return { name: 'Google News RSS', ok, okCount: uniq.length, total: queries.length, errors: errors.slice(0, 5), lastSuccess: ok ? now() : prev.generatedAt ?? null };
}
async function fetchAnnouncements() {
  const prev = await readJson(join(dataDir(), 'announcements.json'), { items: [] });
  const d = (x) => new Date(x + 19800000).toISOString().slice(0, 10).replace(/-/g, '');
  const url = `https://api.bseindia.com/BseIndiaAPI/api/AnnSubCategoryGetData/w?pageno=1&strCat=-1&strPrevDate=${d(now() - 3 * 86400000)}&strScrip=&strSearch=P&strToDate=${d(now())}&strType=C`;
  try {
    const j = JSON.parse(await getText(url, { referer: 'https://www.bseindia.com/', origin: 'https://www.bseindia.com' }, 2));
    const items = (j.Table || []).slice(0, 60).map((x) => ({ code: String(x.SCRIP_CD || ''), company: x.SLONGNAME || '', subject: x.NEWSSUB || x.HEADLINE || '', t: Date.parse(x.NEWS_DT || x.DissemDT || '') || null, link: x.ATTACHMENTNAME ? `https://www.bseindia.com/xml-data/corpfiling/AttachLive/${x.ATTACHMENTNAME}` : null }));
    if (!items.length) throw new Error('empty response');
    await writeJson(join(dataDir(), 'announcements.json'), { source: 'BSE India corporate announcements (public API)', generatedAt: now(), items });
    return { name: 'BSE announcements (optional)', optional: true, ok: true, okCount: items.length, total: 1, errors: [], lastSuccess: now() };
  } catch (e) {
    await writeJson(join(dataDir(), 'announcements.json'), { ...prev, stale: true });
    return { name: 'BSE announcements (optional)', optional: true, ok: false, okCount: 0, total: 1, errors: [{ error: String(e.message || e) }], lastSuccess: prev.generatedAt ?? null };
  }
}

// ---------- analysis over the whole universe ----------
async function readCandles(kind, key) {
  const j = await readJson(join(dataDir(), kind, `${key}.json`), null);
  if (!j?.candles) return null;
  const v = validateCandles(j.candles); return v.candles.length ? v.candles : null;
}
export function analyseSymbol(sym, tf, c, nowMs = now()) {
  if (!c || c.length < 60) return null;
  const f = freshness(c[c.length - 1].t, tf, nowMs), stale = f.level === 'bad';
  const x = prepare(c, tf !== 'D'); const m = metricsFor(x, sym, tf); if (!m) return null;
  const signals = [];
  if (!stale) {
    const n = c.length, w = tf === 'D' ? DEFAULT_CFG.validBarsDaily : DEFAULT_CFG.validBarsIntraday;
    for (let i = Math.max(51, n - w); i < n; i++) { const s = buildSignal(x, i, sym, DEFAULT_CFG, tf); if (s) signals.push(s); }
  }
  const open = dedupeOpen([], signals).map((s) => advance(s, c)).filter((s) => !s.closed);
  return { row: { ...roundRow(m), stale }, signals: open };
}

// Which daily files need (re)fetching: missing first, priority names first, then oldest. Incremental across runs.
async function dailyTargets(stocks, maxAgeMs, priority, onlyMissing = false) {
  const out = [];
  for (const s of stocks) {
    const j = await readJson(join(dataDir(), 'd', `${keyOf(s.symbol)}.json`), null);
    const age = j?.fetchedAt ? now() - j.fetchedAt : Infinity;
    if (onlyMissing ? age === Infinity : age > maxAgeMs) out.push({ s, age, p: priority.has(s.symbol) ? 0 : 1 });
  }
  out.sort((a, b) => a.p - b.p || (a.age === Infinity ? -1 : 0) - (b.age === Infinity ? -1 : 0) || b.age - a.age);
  return out.map((x) => x.s);
}

export async function main({ mode = 'full' } = {}) {
  const T0 = now(), budget = (process.env.TM_BUDGET_MIN === undefined ? 35 : Number(process.env.TM_BUDGET_MIN)) * 60000;
  deadline = T0 + budget; penalty = 0;
  const uni = JSON.parse(await readFile(join(rootDir(), 'universe.json'), 'utf8'));
  await mkdir(join(dataDir(), 'd'), { recursive: true }); await mkdir(join(dataDir(), 'i'), { recursive: true });
  const prevManifest = await readJson(join(dataDir(), 'manifest.json'), {});
  const prevIndex = await readJson(join(dataDir(), 'index.json'), null);
  if (mode === 'intraday' && !prevIndex) mode = 'full';
  const providers = [];
  const { stocks, source } = await loadUniverse(uni);
  console.log(`universe: ${stocks.length} symbols — ${source}; mode=${mode}`);
  providers.push(await fetchIndices(uni.indices));

  const byKey = new Map(stocks.map((s) => [keyOf(s.symbol), s]));
  const priority = new Set(uni.stocks.map((x) => x.symbol));
  if (mode === 'full') providers.push(await fetchBatch({ stocks: await dailyTargets(stocks, 16 * 3600000, priority), kind: 'd', range: '1y', interval: '1d', label: 'daily (all NSE EQ, incremental)', min: 30, until: T0 + budget * 0.65 }));

  // pass 1: index from daily files on disk
  const entries = [];
  for (const [key, s] of byKey) {
    const c = await readCandles('d', key); if (!c || c.length < 2) continue;
    const l = c[c.length - 1], p = c[c.length - 2], last20 = c.slice(-20);
    entries.push({ s: s.symbol, n: s.name, k: key, x: s.exchange, dT: l.t, iT: null, ltp: r2(l.c), chg: r2((l.c / p.c - 1) * 100), turn: Math.round(last20.reduce((a, b) => a + b.c * b.v, 0) / last20.length) });
  }
  const liquid = entries.filter((e) => freshness(e.dT, 'D').level !== 'bad').sort((a, b) => b.turn - a.turn).slice(0, Number(process.env.TM_LIQUID || 250));
  const liqStocks = liquid.map((e) => byKey.get(e.k));
  if (mode === 'intraday') {
    providers.push(await fetchBatch({ stocks: liqStocks, kind: 'd', range: '1y', interval: '1d', label: 'daily (liquid refresh)', min: 30, until: T0 + budget * 0.4 }));
    providers.push(await fetchBatch({ stocks: await dailyTargets(stocks, 0, priority, true), kind: 'd', range: '1y', interval: '1d', label: 'daily (backfill missing)', min: 30, until: T0 + budget * 0.6 }));
  }
  providers.push(await fetchBatch({ stocks: liqStocks, kind: 'i', range: '1mo', interval: '15m', label: `intraday 15m (top ${liqStocks.length} liquid)`, min: 30, until: T0 + budget * 0.85 }));
  providers.push(await fetchNews(liqStocks.slice(0, 60)));
  providers.push(await fetchAnnouncements());

  // pass 2: scanner + signals for every symbol (same engine as the browser)
  const scan = { D: [], '15m': [] }, signals = []; const intraSet = new Set();
  for (const e of entries) {
    const dc = await readCandles('d', e.k);
    if (dc) { const l = dc[dc.length - 1], p = dc[dc.length - 2]; e.dT = l.t; e.ltp = r2(l.c); e.chg = r2((l.c / p.c - 1) * 100); const a = analyseSymbol(e.s, 'D', dc); if (a) { scan.D.push(a.row); signals.push(...a.signals); } }
    const ic = await readCandles('i', e.k);
    if (ic && ic.length >= 60) { e.iT = ic[ic.length - 1].t; intraSet.add(e.s); const a = analyseSymbol(e.s, '15m', ic); if (a) { scan['15m'].push(a.row); signals.push(...a.signals); } }
  }
  const gen = now();
  await writeJson(join(dataDir(), 'index.json'), { generatedAt: gen, symbols: entries });
  await writeJson(join(dataDir(), 'scan.json'), { generatedAt: gen, ...scan });
  await writeJson(join(dataDir(), 'signals.json'), { generatedAt: gen, signals });
  const anyOk = entries.length > 0; // status ok only if real price data exists
  const manifest = {
    status: anyOk ? 'ok' : 'error', mode, generatedAt: gen, previousGeneratedAt: prevManifest.generatedAt ?? null,
    universe: { requested: stocks.length, loaded: entries.length, withIntraday: intraSet.size, signals: signals.length, source, partial: entries.length < stocks.length * 0.98, elapsedSec: Math.round((now() - T0) / 1000) },
    providers, notes: 'Yahoo data is unofficial and typically delayed ~15 min (NSE) — never labelled live. Daily bars are end-of-day.',
  };
  await writeJson(join(dataDir(), 'manifest.json'), manifest);
  console.log(`done status=${manifest.status} symbols=${entries.length} intraday=${intraSet.size} signals=${signals.length}`);
  if (!anyOk) process.exitCode = 1;
  return manifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main({ mode: process.argv.includes('--mode=intraday') ? 'intraday' : 'full' });
}
