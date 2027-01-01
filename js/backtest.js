import { prepare, evaluate, DEFAULT_CFG } from './signals.js';
import { stateAt } from './smc.js';
import { roundTripCost, positionSize, DEFAULT_COSTS } from './costs.js';
import { dayKey } from './indicators.js';

const cross = (a, b, i) => a[i] != null && b[i] != null && a[i - 1] != null && b[i - 1] != null;

export const STRATEGIES = {
  ma_cross: { name: 'Moving-average crossover', desc: 'EMA20 crosses EMA50.', f: ({ ind }, i) => !cross(ind.ema20, ind.ema50, i) ? null : ind.ema20[i - 1] <= ind.ema50[i - 1] && ind.ema20[i] > ind.ema50[i] ? 'BUY' : ind.ema20[i - 1] >= ind.ema50[i - 1] && ind.ema20[i] < ind.ema50[i] ? 'SELL' : null },
  rsi: { name: 'RSI reversal', desc: 'RSI(14) crosses up through 30 (BUY) / down through 70 (SELL).', f: ({ ind }, i) => { const r = ind.rsi; if (r[i] == null || r[i - 1] == null) return null; return r[i - 1] < 30 && r[i] >= 30 ? 'BUY' : r[i - 1] > 70 && r[i] <= 70 ? 'SELL' : null; } },
  macd: { name: 'MACD signal cross', desc: 'MACD line crosses its signal line.', f: ({ ind }, i) => { const m = ind.macd; if (!cross(m.line, m.signal, i)) return null; return m.line[i - 1] <= m.signal[i - 1] && m.line[i] > m.signal[i] ? 'BUY' : m.line[i - 1] >= m.signal[i - 1] && m.line[i] < m.signal[i] ? 'SELL' : null; } },
  vwap: { name: 'VWAP reclaim', desc: 'Intraday only: close crosses VWAP on >1× average volume.', intradayOnly: true, f: ({ c, ind, intraday }, i) => { if (!intraday || ind.vwap[i] == null || ind.vwap[i - 1] == null || dayKey(c[i].t) !== dayKey(c[i - 1].t)) return null; const v = ind.volRatio[i] || 0; if (v < 1) return null; return c[i - 1].c <= ind.vwap[i - 1] && c[i].c > ind.vwap[i] ? 'BUY' : c[i - 1].c >= ind.vwap[i - 1] && c[i].c < ind.vwap[i] ? 'SELL' : null; } },
  breakout: { name: 'Breakout (20-bar)', desc: 'Close beyond prior 20-bar high/low on ≥1.2× volume.', f: ({ c, ind }, i) => { if (ind.hh20[i] == null || (ind.volRatio[i] || 0) < 1.2) return null; return c[i].c > ind.hh20[i] ? 'BUY' : c[i].c < ind.ll20[i] ? 'SELL' : null; } },
  orderblock: { name: 'Order block retest', desc: 'Bar tests an unmitigated order block and closes back in its direction.', f: ({ c, res }, i) => { const st = stateAt(res, i - 1); for (const o of st.obs) { if (o.dir === 'bull' && c[i].l <= o.top && c[i].c > o.top && c[i].c > c[i].o) return 'BUY'; if (o.dir === 'bear' && c[i].h >= o.bottom && c[i].c < o.bottom && c[i].c < c[i].o) return 'SELL'; } return null; } },
  sweep: { name: 'Liquidity sweep reversal', desc: 'Wick takes out a swing, closes back inside.', f: ({ res }, i) => { const s = res.sweeps.find((x) => x.at === i); return s ? (s.dir === 'bull' ? 'BUY' : 'SELL') : null; } },
  multi: { name: 'Multi-indicator confirmation', desc: 'Evidence score ≥ threshold across trend, structure, MACD, RSI, VWAP, volume, OB, sweep, FVG.', f: (ctx, i, p) => { const e = evaluate(ctx, i, { ...DEFAULT_CFG, threshold: p.threshold ?? 5 }); return e ? e.direction : null; } },
};

// Custom strategy builder: rules {left, op, right}; BUY rules ANDed, SELL rules ANDed.
export const SERIES = ['close', 'open', 'high', 'low', 'ema20', 'ema50', 'rsi', 'macdHist', 'vwap', 'volRatio', 'atr', 'hh20', 'll20', 'roc10'];
export function seriesValue(ctx, name, i) {
  const { c, ind } = ctx;
  switch (name) {
    case 'close': return c[i].c; case 'open': return c[i].o; case 'high': return c[i].h; case 'low': return c[i].l;
    case 'macdHist': return ind.macd.hist[i]; default: return ind[name] ? ind[name][i] : null;
  }
}
export function customStrategy(buyRules, sellRules) {
  const val = (ctx, x, i) => (typeof x === 'number' ? x : seriesValue(ctx, x, i));
  const ok = (ctx, rules, i) => rules.length > 0 && rules.every((r) => {
    const a = val(ctx, r.left, i), b = val(ctx, r.right, i), pa = val(ctx, r.left, i - 1), pb = val(ctx, r.right, i - 1);
    if (a == null || b == null) return false;
    if (r.op === '>') return a > b; if (r.op === '<') return a < b;
    if (r.op === 'crosses above') return pa != null && pb != null && pa <= pb && a > b;
    if (r.op === 'crosses below') return pa != null && pb != null && pa >= pb && a < b;
    return false;
  });
  return (ctx, i) => (ok(ctx, buyRules, i) ? 'BUY' : ok(ctx, sellRules, i) ? 'SELL' : null);
}

export function runBacktest(candles, strategyFn, o = {}) {
  const p = { capital: 100000, riskPct: 1, rr: 2, atrStop: 1.5, maxHold: 20, intraday: false, costs: DEFAULT_COSTS, params: {}, ...o };
  const ctx = prepare(candles, p.intraday);
  const c = candles, trades = [];
  let i = 51, equity = p.capital;
  const curve = [{ t: c[0]?.t, v: equity }];
  while (i < c.length - 1) {
    const dir = ctx.ind.atr[i] != null ? strategyFn(ctx, i, p.params) : null;
    if (!dir) { i++; continue; }
    // decision uses bars <= i; fill at NEXT bar's open (no look-ahead)
    const entry = c[i + 1].o, a = ctx.ind.atr[i], buy = dir === 'BUY';
    const stop = buy ? entry - p.atrStop * a : entry + p.atrStop * a;
    const target = buy ? entry + p.rr * p.atrStop * a : entry - p.rr * p.atrStop * a;
    const ps = positionSize({ capital: equity, riskPct: p.riskPct, entry, stop });
    if (ps.qty < 1) { i++; continue; }
    let exit = null, why = '', j = i + 1;
    for (; j < c.length; j++) {
      const hitS = buy ? c[j].l <= stop : c[j].h >= stop;
      const hitT = buy ? c[j].h >= target : c[j].l <= target;
      if (hitS) { exit = stop; why = hitT ? 'stop (stop+target same bar → stop assumed first)' : 'stop'; break; }
      if (hitT) { exit = target; why = 'target'; break; }
      const sessionEnd = p.intraday && (j === c.length - 1 || dayKey(c[j + 1].t) !== dayKey(c[j].t));
      if (sessionEnd) { exit = c[j].c; why = 'session end'; break; }
      if (j - i >= p.maxHold) { exit = c[j].c; why = 'time exit'; break; }
    }
    if (exit == null) { exit = c[c.length - 1].c; why = 'data end'; j = c.length - 1; }
    const gross = ps.qty * (exit - entry) * (buy ? 1 : -1);
    const cost = roundTripCost(dir, entry, exit, ps.qty, p.costs);
    const net = gross - cost; equity += net;
    trades.push({ dir, signalT: c[i].t, entryT: c[i + 1].t, exitT: c[j].t, entry, exit, stop, target, qty: ps.qty, gross, cost, net, r: net / (ps.riskAmount || 1), why, bars: j - i });
    curve.push({ t: c[j].t, v: equity });
    i = j + 1; // flat before next signal
  }
  return { trades, curve, stats: summarize(trades, curve, p.capital) };
}

export function summarize(trades, curve, capital) {
  const n = trades.length;
  if (!n) return { n: 0, winRate: 0, avgNet: 0, avgWin: 0, avgLoss: 0, profitFactor: 0, expectancyR: 0, maxDD: 0, maxDDPct: 0, netTotal: 0, returnPct: 0, avgRR: 0, costs: 0 };
  const w = trades.filter((t) => t.net > 0), l = trades.filter((t) => t.net <= 0);
  const gw = w.reduce((s, t) => s + t.net, 0), gl = Math.abs(l.reduce((s, t) => s + t.net, 0));
  let peak = capital, dd = 0, ddPct = 0;
  for (const p of curve) { peak = Math.max(peak, p.v); dd = Math.max(dd, peak - p.v); ddPct = Math.max(ddPct, (peak - p.v) / peak * 100); }
  const netTotal = trades.reduce((s, t) => s + t.net, 0);
  return {
    n, winRate: w.length / n * 100, avgNet: netTotal / n, avgWin: w.length ? gw / w.length : 0, avgLoss: l.length ? -gl / l.length : 0,
    profitFactor: gl ? gw / gl : gw ? Infinity : 0, expectancyR: trades.reduce((s, t) => s + t.r, 0) / n,
    maxDD: dd, maxDDPct: ddPct, netTotal, returnPct: netTotal / capital * 100,
    avgRR: l.length && w.length ? (gw / w.length) / (gl / l.length) : 0, costs: trades.reduce((s, t) => s + t.cost, 0),
  };
}
