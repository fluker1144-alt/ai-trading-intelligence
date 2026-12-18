// TEST FIXTURES ONLY — deterministic pseudo-random candles used to unit-test the engines.
// Never shipped to the UI as market data.
export function makeCandles(n = 400, seed = 7, start = 100, intradayMs = 0) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const out = []; let p = start;
  const t0 = Date.UTC(2024, 0, 1, 3, 45);
  for (let i = 0; i < n; i++) {
    const drift = Math.sin(i / 25) * 0.4;
    const o = p, c = Math.max(1, o + drift + (rnd() - 0.5) * 2.2);
    const h = Math.max(o, c) + rnd() * 0.9, l = Math.min(o, c) - rnd() * 0.9;
    let t;
    if (intradayMs) { const day = Math.floor(i / 25); t = t0 + day * 86400000 + (i % 25) * intradayMs; } else t = t0 + i * 86400000;
    out.push({ t, o, h, l: Math.max(0.5, l), c, v: Math.round(100000 + rnd() * 200000) });
    p = c;
  }
  return out;
}
