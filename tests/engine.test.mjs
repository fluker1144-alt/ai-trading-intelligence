import test from 'node:test';
import assert from 'node:assert/strict';
import { sma, ema, rsi, macd, atr, vwap, validateCandles } from '../js/indicators.js';
import { analyze, stateAt } from '../js/smc.js';
import { prepare, evaluate, buildSignal } from '../js/signals.js';
import { sideCharges, roundTripCost, positionSize, tradePlan } from '../js/costs.js';
import { runBacktest, STRATEGIES, customStrategy, summarize } from '../js/backtest.js';
import { advance, upsert, prune, freshness, dedupeOpen } from '../js/lifecycle.js';
import { makeCandles } from './fixtures.mjs';

const C = makeCandles(400, 7);

test('sma/ema basics', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.equal(e[2], 2); assert.ok(Math.abs(e[3] - 3) < 1e-9);
});
test('rsi extremes', () => {
  const up = rsi(Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(up[29], 100);
  const flat = rsi(Array(30).fill(5)); assert.equal(flat[29], 50);
  const r = rsi(C.map((x) => x.c)).filter((x) => x != null); assert.ok(r.every((x) => x >= 0 && x <= 100));
});
test('macd/atr produce finite values', () => {
  const m = macd(C.map((x) => x.c)); assert.ok(Number.isFinite(m.hist[399]));
  assert.ok(atr(C)[399] > 0);
});
test('vwap resets each IST day', () => {
  const D = makeCandles(60, 3, 100, 15 * 60000);
  const v = vwap(D); const first = D[25]; // first bar of day 2
  assert.ok(Math.abs(v[25] - (first.h + first.l + first.c) / 3) < 1e-9);
});
test('validateCandles drops malformed rows', () => {
  const rows = [[1, 10, 12, 9, 11, 5], [2, 10, 9, 9, 11, 5], [3, NaN, 1, 1, 1, 1], [3, 10, 12, 9, 11, 5], [3, 10, 12, 9, 11, 5], [4, -1, 1, 1, 1, 1]];
  const r = validateCandles(rows);
  assert.equal(r.candles.length, 2); assert.equal(r.dropped, 4);
});

test('SMC: events are only knowable at/after their `at` index and state has NO look-ahead', () => {
  const full = analyze(C);
  for (const i of [60, 120, 200, 301, 399]) {
    const part = analyze(C.slice(0, i + 1));
    const a = stateAt(full, i), b = stateAt(part, i);
    const strip = (s) => JSON.stringify({ t: s.trend, hi: s.hi, lo: s.lo, ev: s.events, ob: s.obs.map((o) => [o.dir, o.i, o.at, o.top, o.bottom]), fv: s.fvgs.map((f) => [f.dir, f.i, f.at, f.top, f.bottom]), sw: s.sweeps });
    assert.equal(strip(a), strip(b), `state differs at bar ${i}`);
  }
  assert.ok(full.events.length > 0 && full.obs.length > 0 && full.fvgs.length > 0);
  assert.ok(full.events.some((e) => e.kind === 'CHoCH') && full.events.some((e) => e.kind === 'BOS'));
});

test('signal evaluation has no look-ahead', () => {
  const full = prepare(C);
  for (const i of [80, 150, 250, 350]) {
    const part = prepare(C.slice(0, i + 1));
    const a = evaluate(full, i), b = evaluate(part, i);
    assert.equal(a.score, b.score); assert.equal(a.direction, b.direction);
  }
});

test('signal structure: levels ordered, RR consistent, id deterministic', () => {
  const ctx = prepare(C); let found = 0;
  for (let i = 60; i < 400; i++) {
    const s = buildSignal(ctx, i, 'TEST');
    if (!s) continue; found++;
    if (s.direction === 'BUY') { assert.ok(s.stop < s.entry && s.entry < s.targets[0] && s.targets[0] < s.targets[1] && s.targets[1] < s.targets[2]); }
    else { assert.ok(s.stop > s.entry && s.entry > s.targets[0] && s.targets[0] > s.targets[1] && s.targets[1] > s.targets[2]); }
    assert.ok(s.evidenceScore > 0 && s.evidenceScore <= 100);
    assert.equal(s.id, buildSignal(ctx, i, 'TEST').id);
  }
  assert.ok(found > 0, 'fixture should yield at least one signal');
});

test('costs: brokerage cap, STT only on sell, stamp only on buy', () => {
  const b = sideCharges(100000, 'BUY'); const s = sideCharges(100000, 'SELL');
  assert.equal(b.brokerage, 20); assert.equal(b.stt, 0); assert.ok(b.stamp > 0);
  assert.ok(s.stt > 0 && s.stamp === 0);
  assert.equal(sideCharges(10000, 'BUY').brokerage, 3); // 0.03% < ₹20
  assert.ok(roundTripCost('BUY', 1000, 1030, 100) > 0);
});
test('position sizing & the spec example (XYZ 1000/980/1030/1050)', () => {
  const p = positionSize({ capital: 100000, riskPct: 1, entry: 1000, stop: 980 });
  assert.equal(p.qty, 50); assert.equal(p.riskAmount, 1000);
  const plan = tradePlan({ dir: 'BUY', entry: 1000, stop: 980, targets: [1030, 1050], capital: 100000, riskPct: 1 });
  assert.equal(plan.rows[0].gross, 1500); assert.equal(plan.rows[1].gross, 2500);
  assert.ok(plan.rows[0].net < 1500 && plan.rows[0].rr === 1.5);
  assert.ok(plan.lossNet > 1000);
});

test('backtest: next-bar-open fill, stop-first on ambiguous bar, costs applied', () => {
  const base = Array.from({ length: 80 }, (_, i) => ({ t: 1e12 + i * 864e5, o: 100, h: 101, l: 99, c: 100, v: 1000 }));
  base[60] = { ...base[60], o: 100, h: 130, l: 70, c: 100 }; // huge bar touches both stop & target
  const fn = (ctx, i) => (i === 59 ? 'BUY' : null);
  const r = runBacktest(base, fn, { capital: 100000 });
  assert.equal(r.trades.length, 1);
  const t = r.trades[0];
  assert.equal(t.entry, 100); assert.equal(t.entryT, base[60].t);
  assert.ok(/stop/.test(t.why)); assert.ok(t.net < 0 && t.cost > 0);
});
test('backtest: results for early trades unchanged when future data appended', () => {
  const a = runBacktest(C.slice(0, 250), STRATEGIES.ma_cross.f).trades.filter((t) => t.why !== 'data end');
  const b = runBacktest(C, STRATEGIES.ma_cross.f).trades;
  for (let k = 0; k < Math.max(0, a.length - 1); k++) assert.equal(JSON.stringify(a[k]), JSON.stringify(b[k]));
});
test('every built-in strategy runs and yields sane stats', () => {
  for (const [k, s] of Object.entries(STRATEGIES)) {
    const r = runBacktest(C, s.f, { params: { threshold: 4 } });
    assert.ok(r.stats.winRate >= 0 && r.stats.winRate <= 100, k);
    assert.ok(r.stats.maxDD >= 0, k);
  }
});
test('custom strategy builder', () => {
  const f = customStrategy([{ left: 'rsi', op: '<', right: 40 }], [{ left: 'rsi', op: '>', right: 60 }]);
  const r = runBacktest(C, f); assert.ok(r.stats.n > 0);
  assert.equal(customStrategy([], [])(prepare(C), 100), null);
});
test('summarize handles empty and drawdown', () => {
  assert.equal(summarize([], [], 1000).n, 0);
  const s = summarize([{ net: 100, r: 1, cost: 1 }, { net: -300, r: -1, cost: 1 }], [{ v: 1000 }, { v: 1100 }, { v: 800 }], 1000);
  assert.equal(s.maxDD, 300); assert.equal(s.winRate, 50);
});

test('lifecycle: pending→active→targets, stop-first, expiry, dedupe', () => {
  const sig = { id: 'X|D|BUY|0', direction: 'BUY', barT: 0, entry: 100, stop: 95, targets: [105, 110, 115], validBars: 3, generatedAt: Date.now() };
  const mk = (t, h, l) => ({ t, o: 100, h, l, c: 100, v: 1 });
  assert.equal(advance(sig, [mk(1, 99, 98), mk(2, 99, 98), mk(3, 99, 98)]).status, 'expired');
  const a = advance(sig, [mk(1, 101, 99), mk(2, 106, 99)]);
  assert.equal(a.status, 't1'); assert.deepEqual(a.events.map((e) => e.type), ['entry', 'target1']);
  assert.equal(advance(sig, [mk(1, 101, 94)]).status, 'stopped'); // trigger + stop same bar → stop
  assert.equal(advance(sig, [mk(1, 101, 99), mk(2, 120, 99)]).status, 't3');
  const { list, added } = upsert([sig], [sig, { ...sig, id: 'Y' }]);
  assert.equal(list.length, 2); assert.equal(added.length, 1);
  assert.equal(prune([{ closed: true, generatedAt: 0 }, { closed: false, generatedAt: 0 }], 1000, 5000).length, 1);
});
test('dedupeOpen: one open signal per symbol/tf/direction', () => {
  const mk = (id, barT, dir = 'BUY', closed = false) => ({ id, sym: 'A', tf: 'D', direction: dir, barT, closed });
  const out = dedupeOpen([], [mk('3', 3), mk('1', 1), mk('2', 2), mk('4', 4, 'SELL')]);
  assert.deepEqual(out.map((s) => s.id), ['1', '4']);
  assert.equal(dedupeOpen([mk('0', 0)], [mk('1', 1)]).length, 0);            // already one open
  assert.equal(dedupeOpen([mk('0', 0, 'BUY', true)], [mk('1', 1)]).length, 1); // previous closed → allowed
  assert.equal(dedupeOpen([mk('0', 0)], [mk('0', 0)]).length, 1);              // same id stays
});
test('freshness never reports live; flags stale', () => {
  const now = Date.UTC(2026, 11, 16, 6, 0); // Wed 11:30 IST (market open)
  assert.equal(freshness(now - 20 * 60000, '15m', now).label.startsWith('DELAYED'), true);
  assert.equal(freshness(now - 3 * 3600000, '15m', now).label, 'STALE');
  assert.equal(freshness(null, 'D', now).label, 'NO DATA');
  assert.equal(freshness(now - 30 * 86400000, 'D', now).label, 'STALE');
});
