import { evaluate } from './signals.js';

// Per-symbol scanner metrics, derived from the LAST bar only (transparent criteria).
// Pure function: used both in the browser (imported files) and in the GitHub Action (whole universe).
export function metricsFor(x, sym, tf) {
  const { c, ind, res } = x, i = c.length - 1;
  const ev = evaluate(x, i); if (!ev) return null;
  const prev = c[i - 1], st = ev.state;
  const rs = res.sweeps.filter((s) => s.at > i - 5).pop(), choch = res.events.filter((e) => e.kind === 'CHoCH' && e.at > i - 5).pop();
  const r = ind.rsi[i], sw = res.sweeps.find((s) => s.at === i);
  return {
    sym, tf, ltp: c[i].c, chg: (c[i].c / prev.c - 1) * 100, vol: ind.volRatio[i], rsi: r, roc: ind.roc10[i], trend: st.trend,
    score: ev.score, evidence: Math.round(Math.abs(ev.score) / ev.max * 100), dir: ev.direction,
    breakout: ind.hh20[i] != null && c[i].c > ind.hh20[i] && (ind.volRatio[i] || 0) >= 1.2,
    breakdown: ind.ll20[i] != null && c[i].c < ind.ll20[i] && (ind.volRatio[i] || 0) >= 1.2,
    revBull: r != null && r <= 35 && ((rs && rs.dir === 'bull') || (choch && choch.dir === 'bull')),
    revBear: r != null && r >= 65 && ((rs && rs.dir === 'bear') || (choch && choch.dir === 'bear')),
    t: c[i].t, sweepNow: sw ? sw.dir : null,
  };
}
export const roundRow = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v]));
