// Estimated Indian equity INTRADAY (MIS) charges. Rates are editable defaults (approximate, verify with
// your broker's current schedule). Output is an ESTIMATE, not a contract note.
export const DEFAULT_COSTS = {
  brokerageFlat: 20,        // ₹ per executed order cap
  brokeragePct: 0.03,       // % of turnover; broker charges min(flat, pct)
  sttSellPct: 0.025,        // % on sell side (intraday)
  exchangePct: 0.00297,     // NSE transaction charge, % both sides
  sebiPct: 0.0001,          // % both sides (₹10 / crore)
  stampBuyPct: 0.003,       // % on buy side
  gstPct: 18,               // on brokerage + exchange + SEBI
};

export function sideCharges(value, side, m = DEFAULT_COSTS) {
  const brokerage = Math.min(m.brokerageFlat, value * m.brokeragePct / 100);
  const stt = side === 'SELL' ? value * m.sttSellPct / 100 : 0;
  const exch = value * m.exchangePct / 100;
  const sebi = value * m.sebiPct / 100;
  const stamp = side === 'BUY' ? value * m.stampBuyPct / 100 : 0;
  const gst = (brokerage + exch + sebi) * m.gstPct / 100;
  return { brokerage, stt, exch, sebi, stamp, gst, total: brokerage + stt + exch + sebi + stamp + gst };
}

// Round-trip cost for a trade entered with `dir` at entry and exited at exit.
export function roundTripCost(dir, entry, exit, qty, m = DEFAULT_COSTS) {
  const eSide = dir === 'BUY' ? 'BUY' : 'SELL';
  const xSide = dir === 'BUY' ? 'SELL' : 'BUY';
  return sideCharges(entry * qty, eSide, m).total + sideCharges(exit * qty, xSide, m).total;
}

export function positionSize({ capital, riskPct, entry, stop, leverage = 1 }) {
  const rps = Math.abs(entry - stop);
  if (!(rps > 0) || !(entry > 0) || !(capital > 0)) return { qty: 0, riskAmount: 0, rps: 0, capitalUsed: 0 };
  const byRisk = Math.floor((capital * riskPct / 100) / rps);
  const byCap = Math.floor((capital * leverage) / entry);
  const qty = Math.max(0, Math.min(byRisk, byCap));
  return { qty, riskAmount: qty * rps, rps, capitalUsed: qty * entry, limitedBy: byRisk <= byCap ? 'risk' : 'capital' };
}

export function tradePlan({ dir, entry, stop, targets, capital, riskPct, leverage = 1, costs = DEFAULT_COSTS }) {
  const ps = positionSize({ capital, riskPct, entry, stop, leverage });
  const sgn = dir === 'BUY' ? 1 : -1;
  const lossGross = ps.qty * Math.abs(entry - stop);
  const lossCost = roundTripCost(dir, entry, stop, ps.qty, costs);
  const rows = targets.map((tp, k) => {
    const gross = ps.qty * (tp - entry) * sgn;
    const cost = roundTripCost(dir, entry, tp, ps.qty, costs);
    return {
      label: `Target ${k + 1}`, price: tp, gross, cost, net: gross - cost,
      pct: (tp - entry) / entry * 100 * sgn,
      rr: Math.abs(tp - entry) / Math.abs(entry - stop),
    };
  });
  return { ...ps, risk: lossGross, riskPct: lossGross / capital * 100, lossNet: lossGross + lossCost, lossCost, rows };
}

export const tick = (p, t = 0.05) => Math.round(p / t) * t;
export const inr = (n, d = 2) => (n < 0 ? '-₹' : '₹') + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
