// Causal indicators: value at index i depends only on candles[0..i]. Candle = {t(ms),o,h,l,c,v}
export const IST = 19800000;
export const dayKey = (t) => new Date(t + IST).toISOString().slice(0, 10);

export function sma(a, n) {
  const out = new Array(a.length).fill(null);
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    s += a[i];
    if (i >= n) s -= a[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

export function ema(a, n) {
  const out = new Array(a.length).fill(null);
  if (a.length < n) return out;
  const k = 2 / (n + 1);
  let prev = a.slice(0, n).reduce((x, y) => x + y, 0) / n;
  out[n - 1] = prev;
  for (let i = n; i < a.length; i++) {
    prev = a[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(close, n = 14) {
  const out = new Array(close.length).fill(null);
  if (close.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) {
    const d = close[i] - close[i - 1];
    if (d >= 0) g += d; else l -= d;
  }
  g /= n; l /= n;
  out[n] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < close.length; i++) {
    const d = close[i] - close[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n;
    l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }
  return out;
}

export function macd(close, f = 12, s = 26, sig = 9) {
  const ef = ema(close, f), es = ema(close, s);
  const line = close.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const first = line.findIndex((x) => x != null);
  const signal = new Array(close.length).fill(null);
  if (first >= 0) {
    const e = ema(line.slice(first), sig);
    e.forEach((v, j) => { signal[first + j] = v; });
  }
  const hist = line.map((v, i) => (v != null && signal[i] != null ? v - signal[i] : null));
  return { line, signal, hist };
}

export function atr(c, n = 14) {
  const out = new Array(c.length).fill(null);
  if (c.length <= n) return out;
  const tr = c.map((x, i) => (i === 0 ? x.h - x.l : Math.max(x.h - x.l, Math.abs(x.h - c[i - 1].c), Math.abs(x.l - c[i - 1].c))));
  let a = tr.slice(1, n + 1).reduce((x, y) => x + y, 0) / n;
  out[n] = a;
  for (let i = n + 1; i < c.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a; }
  return out;
}

// Session VWAP (resets each IST calendar day). Only meaningful for intraday candles.
export function vwap(c) {
  const out = new Array(c.length).fill(null);
  let pv = 0, vv = 0, key = null;
  for (let i = 0; i < c.length; i++) {
    const k = dayKey(c[i].t);
    if (k !== key) { key = k; pv = 0; vv = 0; }
    const tp = (c[i].h + c[i].l + c[i].c) / 3;
    pv += tp * c[i].v; vv += c[i].v;
    out[i] = vv > 0 ? pv / vv : null;
  }
  return out;
}

export function computeIndicators(c, intraday = false) {
  const close = c.map((x) => x.c);
  const vol = c.map((x) => x.v);
  const volSma = sma(vol, 20);
  return {
    ema20: ema(close, 20), ema50: ema(close, 50), sma200: sma(close, 200),
    rsi: rsi(close, 14), macd: macd(close), atr: atr(c, 14),
    vwap: intraday ? vwap(c) : c.map(() => null),
    volRatio: vol.map((v, i) => (volSma[i] ? v / volSma[i] : null)),
    roc10: close.map((x, i) => (i >= 10 ? (x / close[i - 10] - 1) * 100 : null)),
    hh20: c.map((_, i) => (i >= 20 ? Math.max(...c.slice(i - 20, i).map((x) => x.h)) : null)),
    ll20: c.map((_, i) => (i >= 20 ? Math.min(...c.slice(i - 20, i).map((x) => x.l)) : null)),
  };
}

// Validate raw candles: drops malformed rows, returns {candles, dropped, reasons}
export function validateCandles(rows) {
  const out = []; let dropped = 0; const reasons = {};
  const bad = (r) => { dropped++; reasons[r] = (reasons[r] || 0) + 1; };
  let lastT = -Infinity;
  for (const r of rows) {
    const x = Array.isArray(r) ? { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] } : r;
    if (![x.t, x.o, x.h, x.l, x.c].every((n) => Number.isFinite(n))) { bad('non-numeric'); continue; }
    if (x.o <= 0 || x.h <= 0 || x.l <= 0 || x.c <= 0) { bad('non-positive'); continue; }
    const v = Number.isFinite(x.v) ? x.v : 0;
    if (x.h < Math.max(x.o, x.c) - 1e-9 || x.l > Math.min(x.o, x.c) + 1e-9 || x.h < x.l) { bad('ohlc-inconsistent'); continue; }
    if (x.t <= lastT) { bad('non-monotonic-or-duplicate'); continue; }
    lastT = x.t;
    out.push({ t: x.t, o: x.o, h: x.h, l: x.l, c: x.c, v });
  }
  return { candles: out, dropped, reasons };
}
