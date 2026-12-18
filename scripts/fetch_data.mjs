// Fetches REAL market data server-side (GitHub Actions) into static JSON files that the app reads.
// Rules: never invent data. On failure keep the previous good file, record the error + last success.
// Providers (all free, unofficial/public, may change or rate-limit at any time):
//   - Yahoo Finance chart endpoint  (OHLCV, daily + 15m)       -> data/daily.json, data/intraday.json, data/indices.json
//   - Google News RSS               (headlines per company)     -> data/news.json
//   - BSE announcements API         (corporate announcements)   -> data/announcements.json
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCandles } from '../js/indicators.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const UA = 'Mozilla/5.0 (compatible; TimeMachineDayTrader/1.0; +https://github.com)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();

async function readJson(p, fallback) { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fallback; } }
async function writeJson(name, obj) { await mkdir(DATA, { recursive: true }); await writeFile(join(DATA, name), JSON.stringify(obj)); }

async function getText(url, headers = {}, tries = 3) {
  let err;
  for (let k = 0; k < tries; k++) {
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 20000);
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*', ...headers }, signal: ctl.signal });
      clearTimeout(to);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) { err = e; await sleep(800 * (k + 1)); }
  }
  throw err;
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

export function parseYahoo(json) {
  const r = json?.chart?.result?.[0];
  if (!r || !r.timestamp) throw new Error(json?.chart?.error?.description || 'no result');
  const q = r.indicators?.quote?.[0]; if (!q) throw new Error('no quote block');
  const rows = r.timestamp.map((t, i) => [t * 1000, q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i], q.volume?.[i]]);
  const v = validateCandles(rows.filter((x) => x[4] != null));
  return { candles: v.candles.map((x) => [x.t, x.o, x.h, x.l, x.c, x.v]), dropped: v.dropped, reasons: v.reasons, meta: { currency: r.meta?.currency, exchange: r.meta?.exchangeName, tz: r.meta?.exchangeTimezoneName, regularMarketPrice: r.meta?.regularMarketPrice, regularMarketTime: r.meta?.regularMarketTime ? r.meta.regularMarketTime * 1000 : null, previousClose: r.meta?.chartPreviousClose } };
}

async function fetchSet({ file, symbols, range, interval, label }) {
  const prev = await readJson(join(DATA, file), { symbols: {} });
  const out = { source: 'Yahoo Finance (unofficial public endpoint)', interval, range, generatedAt: now(), symbols: {} };
  const errors = [];
  await pool(symbols, 5, async (s) => {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s.symbol)}?range=${range}&interval=${interval}&includePrePost=false`;
    try {
      const p = parseYahoo(JSON.parse(await getText(url)));
      if (p.candles.length < 5) throw new Error('too few valid candles');
      out.symbols[s.symbol] = { name: s.name, exchange: s.exchange, fetchedAt: now(), dropped: p.dropped, meta: p.meta, candles: p.candles };
    } catch (e) {
      errors.push({ symbol: s.symbol, error: String(e.message || e) });
      const old = prev.symbols?.[s.symbol];
      if (old) out.symbols[s.symbol] = { ...old, stale: true, lastError: String(e.message || e) }; // keep last good data, flagged
    }
    await sleep(120);
  });
  await writeJson(file, out);
  const ok = Object.values(out.symbols).filter((x) => !x.stale).length;
  console.log(`[${label}] ok=${ok}/${symbols.length} errors=${errors.length}`);
  return { name: `Yahoo Finance ${label}`, ok: ok > 0, okCount: ok, total: symbols.length, errors: errors.slice(0, 10), lastSuccess: ok > 0 ? now() : prev.generatedAt ?? null };
}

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

async function fetchNews(stocks) {
  const prev = await readJson(join(DATA, 'news.json'), { items: [] });
  const queries = [{ key: 'MARKET', q: 'Sensex Nifty stock market India' }, { key: 'MARKET', q: 'RBI SEBI India markets' }, ...stocks.map((s) => ({ key: s.symbol, q: `${s.name} share NSE` }))];
  const items = []; const errors = [];
  await pool(queries, 4, async ({ key, q }) => {
    try {
      const xml = await getText(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`);
      for (const it of parseRss(xml, key === 'MARKET' ? 12 : 5)) items.push({ ...it, symbol: key });
    } catch (e) { errors.push({ query: q, error: String(e.message || e) }); }
    await sleep(150);
  });
  const seen = new Set(); const uniq = items.filter((x) => (seen.has(x.link + x.symbol) ? false : seen.add(x.link + x.symbol)));
  const ok = uniq.length > 0;
  await writeJson('news.json', { source: 'Google News RSS (headlines; publishers retain copyright)', generatedAt: now(), items: ok ? uniq : prev.items, stale: !ok });
  console.log(`[news] items=${uniq.length} errors=${errors.length}`);
  return { name: 'Google News RSS', ok, okCount: uniq.length, total: queries.length, errors: errors.slice(0, 5), lastSuccess: ok ? now() : prev.generatedAt ?? null };
}

async function fetchAnnouncements() {
  const prev = await readJson(join(DATA, 'announcements.json'), { items: [] });
  const d = (x) => new Date(x + 19800000).toISOString().slice(0, 10).replace(/-/g, '');
  const url = `https://api.bseindia.com/BseIndiaAPI/api/AnnSubCategoryGetData/w?pageno=1&strCat=-1&strPrevDate=${d(now() - 3 * 86400000)}&strScrip=&strSearch=P&strToDate=${d(now())}&strType=C`;
  try {
    const j = JSON.parse(await getText(url, { referer: 'https://www.bseindia.com/', origin: 'https://www.bseindia.com' }, 2));
    const items = (j.Table || []).slice(0, 60).map((x) => ({ code: String(x.SCRIP_CD || ''), company: x.SLONGNAME || '', subject: x.NEWSSUB || x.HEADLINE || '', t: Date.parse(x.NEWS_DT || x.DissemDT || '') || null, link: x.ATTACHMENTNAME ? `https://www.bseindia.com/xml-data/corpfiling/AttachLive/${x.ATTACHMENTNAME}` : null }));
    if (!items.length) throw new Error('empty response');
    await writeJson('announcements.json', { source: 'BSE India corporate announcements (public API)', generatedAt: now(), items });
    console.log(`[announcements] items=${items.length}`);
    return { name: 'BSE announcements', ok: true, okCount: items.length, total: 1, errors: [], lastSuccess: now() };
  } catch (e) {
    console.log(`[announcements] FAILED ${e.message}`);
    await writeJson('announcements.json', { ...prev, stale: true });
    return { name: 'BSE announcements', ok: false, okCount: 0, total: 1, errors: [{ error: String(e.message || e) }], lastSuccess: prev.generatedAt ?? null };
  }
}

async function main() {
  const uni = JSON.parse(await readFile(join(ROOT, 'universe.json'), 'utf8'));
  const prevManifest = await readJson(join(DATA, 'manifest.json'), {});
  const providers = [];
  providers.push(await fetchSet({ file: 'indices.json', symbols: uni.indices, range: '5d', interval: '1d', label: 'indices' }));
  providers.push(await fetchSet({ file: 'daily.json', symbols: uni.stocks, range: '1y', interval: '1d', label: 'daily' }));
  providers.push(await fetchSet({ file: 'intraday.json', symbols: uni.stocks, range: '1mo', interval: '15m', label: 'intraday-15m' }));
  providers.push(await fetchNews(uni.stocks.filter((s) => s.exchange === 'NSE')));
  providers.push(await fetchAnnouncements());
  const anyOk = providers.some((p) => p.ok);
  const manifest = {
    status: anyOk ? 'ok' : 'error', generatedAt: now(), previousGeneratedAt: prevManifest.generatedAt ?? null,
    universe: uni, providers,
    notes: 'Yahoo data is unofficial and typically delayed ~15 min (NSE/BSE) — never labelled live. Daily bars are end-of-day.',
  };
  await writeJson('manifest.json', manifest);
  console.log(`done status=${manifest.status}`);
  if (!anyOk) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
