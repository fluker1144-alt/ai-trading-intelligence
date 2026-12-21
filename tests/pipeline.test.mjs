import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeCandles } from './fixtures.mjs';

process.env.TM_FAST = '1';
const { parseEquityCsv, parseCsvLine, keyOf, analyseSymbol, main } = await import('../scripts/fetch_data.mjs');

test('keyOf sanitises symbols for file names', () => {
  assert.equal(keyOf('M&M.NS'), 'M_M'); assert.equal(keyOf('BAJAJ-AUTO.NS'), 'BAJAJ-AUTO'); assert.equal(keyOf('TCS.NS'), 'TCS');
});
test('parseEquityCsv: keeps EQ series only, handles quoted commas', () => {
  const csv = 'SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING\nTCS,Tata Consultancy Services Limited,EQ,25-AUG-2004\nABC,"Foo, Bar Ltd",EQ,01-JAN-2020\nXYZ,Bond Co,N1,01-JAN-2020\nM&M,Mahindra,EQ,01-JAN-2000\nBAD SYM,x,EQ,1';
  const r = parseEquityCsv(csv);
  assert.deepEqual(r.map((x) => x.symbol), ['TCS.NS', 'ABC.NS', 'M&M.NS']);
  assert.equal(r[1].name, 'Foo, Bar Ltd');
  assert.deepEqual(parseCsvLine('a,"b,c",d'), ['a', 'b,c', 'd']);
  assert.throws(() => parseEquityCsv('FOO,BAR\n1,2'), /header/);
});
test('analyseSymbol: stale feed yields no signals; short history yields nothing', () => {
  const old = makeCandles(300, 7); // fixture dates are in 2024 → stale today
  const a = analyseSymbol('X.NS', 'D', old); assert.equal(a.row.stale, true); assert.equal(a.signals.length, 0);
  assert.equal(analyseSymbol('X.NS', 'D', old.slice(0, 30)), null);
});

// ---- end-to-end pipeline against a mocked NSE / Yahoo / Google News / BSE (synthetic data, tests only) ----
const freshDaily = (seed) => { const c = makeCandles(260, seed, 100 + (seed % 50) * 20); const end = Date.now() - 3600000; return c.map((x, i) => ({ ...x, t: end - (c.length - 1 - i) * 86400000 })); };
const freshIntra = (seed) => { const c = makeCandles(700, seed, 100 + (seed % 50) * 20, 15 * 60000); const end = Date.now() - 5 * 60000; return c.map((x, i) => ({ ...x, t: end - (c.length - 1 - i) * 900000 })); };
const yahoo = (cs) => ({ chart: { result: [{ meta: { currency: 'INR', exchangeName: 'NSI' }, timestamp: cs.map((x) => Math.floor(x.t / 1000)), indicators: { quote: [{ open: cs.map((x) => x.o), high: cs.map((x) => x.h), low: cs.map((x) => x.l), close: cs.map((x) => x.c), volume: cs.map((x) => x.v) }] } }] } });

test('pipeline end-to-end: universe → files → index/scan/signals/manifest', async () => {
  const N = 520, root = await mkdtemp(join(tmpdir(), 'tm-root-')), data = await mkdtemp(join(tmpdir(), 'tm-data-'));
  process.env.TM_ROOT_DIR = root; process.env.TM_DATA_DIR = data; process.env.TM_LIQUID = '30';
  await writeFile(join(root, 'universe.json'), JSON.stringify({ indices: [{ symbol: '^NSEI', name: 'NIFTY 50', exchange: 'NSE' }], stocks: [{ symbol: 'EXTRA.NS', name: 'Extra Co', exchange: 'NSE' }] }));
  const syms = Array.from({ length: N }, (_, i) => `S${i}`);
  const csv = 'SYMBOL,NAME OF COMPANY, SERIES\n' + syms.map((s, i) => `${s},Company ${i},EQ`).join('\n');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url); const resp = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    if (u.includes('EQUITY_L.csv')) return resp(csv);
    if (u.includes('bseindia')) return resp('forbidden', 403);
    if (u.includes('news.google.com')) return resp('<rss><channel><item><title>Shares surge on record profit</title><link>https://example.com/a</link><pubDate>' + new Date().toUTCString() + '</pubDate><source>Src</source></item></channel></rss>');
    if (u.includes('finance.yahoo.com')) {
      const sym = decodeURIComponent(u.match(/chart\/([^?]+)/)[1]); const seed = [...sym].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 100000;
      if (sym === 'S13.NS') return resp('not found', 404);
      return resp(yahoo(u.includes('interval=15m') ? freshIntra(seed) : freshDaily(seed)));
    }
    throw new Error('unexpected url ' + u);
  };
  try {
    const m = await main({ mode: 'full' });
    assert.equal(m.status, 'ok');
    const index = JSON.parse(await readFile(join(data, 'index.json'), 'utf8'));
    assert.equal(index.symbols.length, N); // N companies − S13 (404) + EXTRA // N + EXTRA − S13 (404) → N
    assert.ok(index.symbols.every((e) => e.s && e.k && e.dT && e.ltp > 0 && e.turn > 0));
    const withI = index.symbols.filter((e) => e.iT); assert.equal(withI.length, 30);
    assert.equal((await readdir(join(data, 'd'))).length, N); assert.equal((await readdir(join(data, 'i'))).length, 30);
    const scan = JSON.parse(await readFile(join(data, 'scan.json'), 'utf8'));
    assert.ok(scan.D.length > N * 0.9 && scan['15m'].length >= 25); assert.ok(scan.D.every((r) => r.stale === false));
    const sg = JSON.parse(await readFile(join(data, 'signals.json'), 'utf8')).signals;
    assert.ok(sg.length > 0); assert.equal(new Set(sg.map((s) => s.id)).size, sg.length);
    const keys = sg.map((s) => `${s.sym}|${s.tf}|${s.direction}`); assert.equal(new Set(keys).size, keys.length, 'one open signal per sym/tf/dir');
    assert.ok(sg.every((s) => !s.closed && s.entry > 0 && s.stop > 0));
    const ann = m.providers.find((p) => p.name.startsWith('BSE announcements')); assert.equal(ann.ok, false); assert.match(ann.errors[0].error, /403/);
    assert.ok(m.providers.find((p) => p.name === 'Google News RSS').ok);
    assert.equal(m.universe.requested, N + 1); assert.match(m.universe.source, /NSE equity list/);
    const ua = JSON.parse(await readFile(join(root, 'universe_all.json'), 'utf8')); assert.equal(ua.stocks.length, N);
    // intraday mode reuses the daily files already on disk
    const m2 = await main({ mode: 'intraday' }); assert.equal(m2.mode, 'intraday'); assert.equal(m2.status, 'ok');
  } finally { globalThis.fetch = realFetch; }
});

test('pipeline survives an exhausted time budget (publishes what exists, never crashes)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tm-root-')), data = await mkdtemp(join(tmpdir(), 'tm-data-'));
  process.env.TM_ROOT_DIR = root; process.env.TM_DATA_DIR = data; process.env.TM_BUDGET_MIN = '0';
  await writeFile(join(root, 'universe.json'), JSON.stringify({ indices: [], stocks: [{ symbol: 'A.NS', name: 'A', exchange: 'NSE' }] }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => (String(u).includes('EQUITY_L') ? new Response('nope', { status: 403 }) : new Response('{}', { status: 500 }));
  try {
    const m = await main({ mode: 'full' });
    assert.equal(m.universe.loaded, 0); assert.equal(m.status, 'error');   // honest: nothing fetched, nothing invented
    assert.match(m.universe.source, /fallback|cached/);
  } finally { globalThis.fetch = realFetch; delete process.env.TM_BUDGET_MIN; process.exitCode = 0; }
});
