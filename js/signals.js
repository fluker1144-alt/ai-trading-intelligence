import { computeIndicators } from './indicators.js';
import { analyze, stateAt, dealingRange, supportResistance } from './smc.js';
import { tick } from './costs.js';

export const DEFAULT_CFG = { threshold: 4, rr: [1, 2, 3], atrStopMin: 0.8, atrStopMax: 2.5, validBarsIntraday: 6, validBarsDaily: 3 };

export function prepare(candles, intraday = false) {
  return { c: candles, intraday, ind: computeIndicators(candles, intraday), res: analyze(candles) };
}

// Transparent evidence scoring at bar i. Uses only data up to and including i.
// Each rule contributes +w (bullish) or -w (bearish); `max` is the sum of applicable weights.
export function evaluate(ctx, i, cfg = DEFAULT_CFG) {
  const { c, ind, res, intraday } = ctx;
  const ev = []; let score = 0, max = 0;
  const add = (name, w, val, detail) => { max += w; score += val * w; ev.push({ name, w, val, detail }); };
  const px = c[i].c;
  const e20 = ind.ema20[i], e50 = ind.ema50[i];
  if (e20 == null || e50 == null || ind.atr[i] == null || ind.rsi[i] == null || ind.macd.hist[i] == null) return null;
  const st = stateAt(res, i);

  add('EMA trend (20/50)', 2, e20 > e50 && px > e50 ? 1 : e20 < e50 && px < e50 ? -1 : 0, `EMA20 ${e20.toFixed(2)} vs EMA50 ${e50.toFixed(2)}`);
  add('Market structure', 2, st.trend, st.trend === 1 ? 'Higher-high structure (last break bullish)' : st.trend === -1 ? 'Lower-low structure (last break bearish)' : 'No confirmed break yet');
  const h = ind.macd.hist[i], hp = ind.macd.hist[i - 1];
  add('MACD histogram', 1, h > 0 && (hp == null || h >= hp) ? 1 : h < 0 && (hp == null || h <= hp) ? -1 : 0, `hist ${h.toFixed(3)}`);
  const r = ind.rsi[i];
  add('RSI (14)', 1, r > 55 && r < 75 ? 1 : r < 45 && r > 25 ? -1 : 0, `RSI ${r.toFixed(1)} (extremes >75/<25 score 0)`);
  if (intraday && ind.vwap[i] != null) add('VWAP', 1, px > ind.vwap[i] ? 1 : -1, `VWAP ${ind.vwap[i].toFixed(2)}`);
  const vr = ind.volRatio[i];
  if (vr != null) add('Volume confirmation', 1, vr > 1.3 ? (c[i].c >= c[i].o ? 1 : -1) : 0, `volume ${vr.toFixed(2)}× 20-bar avg`);
  const dr = dealingRange(st);
  let zoneVal = 0, zoneTxt = 'No unmitigated order block in play';
  const tol = ind.atr[i] * 0.5;
  for (const o of st.obs) {
    const near = px >= o.bottom - tol && px <= o.top + tol;
    if (!near) continue;
    if (o.dir === 'bull' && (!dr || px <= dr.eq)) { zoneVal = 1; zoneTxt = `Price at bullish OB ${o.bottom.toFixed(2)}–${o.top.toFixed(2)} in discount`; }
    if (o.dir === 'bear' && (!dr || px >= dr.eq)) { zoneVal = -1; zoneTxt = `Price at bearish OB ${o.bottom.toFixed(2)}–${o.top.toFixed(2)} in premium`; }
  }
  add('Order block + premium/discount', 2, zoneVal, zoneTxt);
  const rs = st.sweeps.filter((s) => s.at > i - 5).pop();
  add('Liquidity sweep (≤5 bars)', 1, rs ? (rs.dir === 'bull' ? 1 : -1) : 0, rs ? `${rs.dir} sweep of ${rs.level.toFixed(2)}` : 'none');
  const rf = st.fvgs.filter((f) => f.at > i - 10).pop();
  add('Unfilled FVG (≤10 bars)', 1, rf ? (rf.dir === 'bull' ? 1 : -1) : 0, rf ? `${rf.dir} FVG ${rf.bottom.toFixed(2)}–${rf.top.toFixed(2)}` : 'none');

  const dir = score >= cfg.threshold ? 'BUY' : score <= -cfg.threshold ? 'SELL' : null;
  return { direction: dir, score, max, evidence: ev, state: st, range: dr };
}

export function buildSignal(ctx, i, sym, cfg = DEFAULT_CFG, tf = 'D') {
  const ev = evaluate(ctx, i, cfg);
  if (!ev || !ev.direction) return null;
  const { c, ind } = ctx;
  const a = ind.atr[i], buy = ev.direction === 'BUY';
  const entry = tick(buy ? c[i].h + 0.05 : c[i].l - 0.05);
  // structural stop: nearest relevant OB edge or confirmed swing, bounded by ATR limits
  const st = ev.state;
  let struct = buy ? (ev.state.lo ?? entry - 1.5 * a) : (ev.state.hi ?? entry + 1.5 * a);
  const ob = st.obs.filter((o) => (buy ? o.dir === 'bull' && o.bottom < entry : o.dir === 'bear' && o.top > entry))
    .sort((x, y) => (buy ? y.bottom - x.bottom : x.top - y.top))[0];
  if (ob) struct = buy ? ob.bottom : ob.top;
  let dist = Math.abs(entry - struct) + 0.2 * a;
  dist = Math.min(Math.max(dist, cfg.atrStopMin * a), cfg.atrStopMax * a);
  const stop = tick(buy ? entry - dist : entry + dist);
  const risk = Math.abs(entry - stop);
  const targets = cfg.rr.map((m) => tick(buy ? entry + m * risk : entry - m * risk));
  const barsToT1 = Math.max(1, Math.ceil((risk * cfg.rr[0]) / a));
  const sr = supportResistance(ctx.res, i).filter((l) => (buy ? l.price > entry : l.price < entry)).sort((x, y) => Math.abs(x.price - entry) - Math.abs(y.price - entry))[0];
  const passed = ev.evidence.filter((e) => e.val * (buy ? 1 : -1) > 0);
  return {
    id: `${sym}|${tf}|${ev.direction}|${c[i].t}`, sym, tf, direction: ev.direction,
    barT: c[i].t, barIndex: i, entry, stop, targets, risk, riskPct: risk / entry * 100,
    reward: targets.map((t) => Math.abs(t - entry)), rewardPct: targets.map((t) => Math.abs(t - entry) / entry * 100),
    rr: cfg.rr, trigger: buy ? `Price trades above ${entry.toFixed(2)} (signal-bar high) and holds; confirmation = bar closes above it` : `Price trades below ${entry.toFixed(2)} (signal-bar low) and holds; confirmation = bar closes below it`,
    evidenceScore: Math.round(Math.abs(ev.score) / ev.max * 100), score: ev.score, maxScore: ev.max,
    passed: passed.length, total: ev.evidence.length, evidence: ev.evidence,
    holding: tf === 'D' ? `~${barsToT1}–${barsToT1 * 3} trading days (ATR-based estimate)` : `~${barsToT1 * 15}–${barsToT1 * 45} min (ATR-based estimate); exit before session close`,
    nextLevel: sr ? `Nearest ${buy ? 'resistance' : 'support'} ${sr.price.toFixed(2)} (${sr.touches} touches)` : null,
    validBars: tf === 'D' ? cfg.validBarsDaily : cfg.validBarsIntraday,
    generatedAt: Date.now(), status: 'pending',
  };
}
