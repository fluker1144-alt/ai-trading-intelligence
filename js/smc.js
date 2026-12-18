// Smart-Money-Concepts heuristics. Every event carries `at` = the bar index at which it became
// knowable, so consumers can restrict to at <= i and never use future information.
export function swings(c, n = 3) {
  const out = [];
  for (let i = n; i < c.length - n; i++) {
    let hi = true, lo = true;
    for (let k = 1; k <= n; k++) {
      if (c[i].h <= c[i - k].h || c[i].h < c[i + k].h) hi = false;
      if (c[i].l >= c[i - k].l || c[i].l > c[i + k].l) lo = false;
    }
    if (hi) out.push({ i, type: 'H', p: c[i].h, at: i + n });
    if (lo) out.push({ i, type: 'L', p: c[i].l, at: i + n });
  }
  return out.sort((a, b) => a.at - b.at || a.i - b.i);
}

export function analyze(c, { n = 3, minFvgPct = 0.05 } = {}) {
  const sw = swings(c, n);
  const events = [], obs = [], fvgs = [], sweeps = [], bars = new Array(c.length);
  let lastH = null, lastL = null, trend = 0, si = 0;

  const makeOb = (dir, brk, anchor) => {
    // anchor = index of the extreme of the pullback that preceded the breakout impulse
    let idx = anchor;
    for (let k = anchor; k >= Math.max(0, anchor - 5); k--) {
      const bearish = c[k].c < c[k].o;
      if (dir === 'bull' ? bearish : !bearish) { idx = k; break; }
    }
    obs.push({ dir, i: idx, at: brk, top: c[idx].h, bottom: c[idx].l, mitigatedAt: null });
  };

  for (let t = 0; t < c.length; t++) {
    while (si < sw.length && sw[si].at <= t) { const s = sw[si++]; if (s.type === 'H') lastH = { ...s }; else lastL = { ...s }; }
    // liquidity sweeps: wick beyond a known swing, close back inside
    if (lastH && !lastH.done && t > lastH.at && c[t].h > lastH.p && c[t].c <= lastH.p) {
      sweeps.push({ at: t, dir: 'bear', level: lastH.p, from: lastH.i }); lastH.swept = true;
    }
    if (lastL && !lastL.done && t > lastL.at && c[t].l < lastL.p && c[t].c >= lastL.p) {
      sweeps.push({ at: t, dir: 'bull', level: lastL.p, from: lastL.i }); lastL.swept = true;
    }
    // structure breaks on a CLOSE beyond the swing
    if (lastH && !lastH.done && t > lastH.at && c[t].c > lastH.p) {
      lastH.done = true;
      events.push({ at: t, kind: trend === -1 ? 'CHoCH' : 'BOS', dir: 'bull', level: lastH.p, from: lastH.i });
      let anchor = Math.min(t - 1, Math.max(0, lastH.i));
      let m = Infinity;
      for (let k = lastH.i; k < t; k++) if (c[k].l < m) { m = c[k].l; anchor = k; }
      makeOb('bull', t, anchor);
      trend = 1;
    } else if (lastL && !lastL.done && t > lastL.at && c[t].c < lastL.p) {
      lastL.done = true;
      events.push({ at: t, kind: trend === 1 ? 'CHoCH' : 'BOS', dir: 'bear', level: lastL.p, from: lastL.i });
      let anchor = Math.min(t - 1, Math.max(0, lastL.i));
      let m = -Infinity;
      for (let k = lastL.i; k < t; k++) if (c[k].h > m) { m = c[k].h; anchor = k; }
      makeOb('bear', t, anchor);
      trend = -1;
    }
    // fair value gaps (3-candle imbalance)
    if (t >= 2) {
      if (c[t].l > c[t - 2].h && (c[t].l - c[t - 2].h) / c[t].c * 100 >= minFvgPct)
        fvgs.push({ dir: 'bull', i: t - 1, at: t, top: c[t].l, bottom: c[t - 2].h, filledAt: null });
      else if (c[t].h < c[t - 2].l && (c[t - 2].l - c[t].h) / c[t].c * 100 >= minFvgPct)
        fvgs.push({ dir: 'bear', i: t - 1, at: t, top: c[t - 2].l, bottom: c[t].h, filledAt: null });
    }
    bars[t] = { trend, hi: lastH ? lastH.p : null, lo: lastL ? lastL.p : null };
  }
  // mitigation / fill: first close through an OB, first full trade-through of an FVG
  for (const o of obs) for (let k = o.at + 1; k < c.length; k++) {
    if (o.dir === 'bull' ? c[k].c < o.bottom : c[k].c > o.top) { o.mitigatedAt = k; break; }
  }
  for (const f of fvgs) for (let k = f.at + 1; k < c.length; k++) {
    if (f.dir === 'bull' ? c[k].l <= f.bottom : c[k].h >= f.top) { f.filledAt = k; break; }
  }
  return { swings: sw, events, obs, fvgs, sweeps, bars };
}

// State as known at bar i (no later information).
export function stateAt(res, i) {
  const live = (o, key) => o.at <= i && (o[key] == null || o[key] > i);
  return {
    trend: res.bars[i]?.trend ?? 0,
    hi: res.bars[i]?.hi ?? null, lo: res.bars[i]?.lo ?? null,
    obs: res.obs.filter((o) => live(o, 'mitigatedAt')),
    fvgs: res.fvgs.filter((f) => live(f, 'filledAt')),
    events: res.events.filter((e) => e.at <= i),
    sweeps: res.sweeps.filter((s) => s.at <= i),
  };
}

export function dealingRange(st) {
  if (st.hi == null || st.lo == null || st.hi <= st.lo) return null;
  return { hi: st.hi, lo: st.lo, eq: (st.hi + st.lo) / 2 };
}

// Support / resistance: clusters of >=2 confirmed swing prices within tolPct.
export function supportResistance(res, i, tolPct = 0.4, max = 6) {
  const pts = res.swings.filter((s) => s.at <= i).slice(-40);
  const clusters = [];
  for (const s of pts) {
    const cl = clusters.find((x) => Math.abs(x.p - s.p) / s.p * 100 <= tolPct);
    if (cl) { cl.p = (cl.p * cl.n + s.p) / (cl.n + 1); cl.n++; cl.last = s.i; } else clusters.push({ p: s.p, n: 1, last: s.i });
  }
  return clusters.filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, max).map((x) => ({ price: x.p, touches: x.n }));
}
