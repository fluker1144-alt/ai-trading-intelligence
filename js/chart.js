// Interactive canvas candlestick chart with SMC overlays. No external libraries.
const COL = { bg: '#0b0f14', grid: '#1a222c', text: '#8b97a6', up: '#22c55e', dn: '#ef4444', white: '#e8edf3', amber: '#f5b942', blue: '#4aa3ff', violet: '#a78bfa' };
const IST = 19800000;
const fmtT = (t, intraday) => { const d = new Date(t + IST); const p = (n) => String(n).padStart(2, '0'); const day = `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}`; return intraday ? `${day} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` : `${day}/${String(d.getUTCFullYear()).slice(2)}`; };

export class Chart {
  constructor(canvas, tip) {
    this.cv = canvas; this.tip = tip; this.ctx = canvas.getContext('2d');
    this.d = null; this.start = 0; this.count = 90; this.hover = null; this.anim = 1; this.drag = null;
    this.ov = { ob: true, fvg: true, structure: true, sweeps: true, pd: true, sr: true, ema: true, vwap: true, vol: true, mitigated: false };
    const redraw = () => this.draw();
    new ResizeObserver(() => { this.resize(); }).observe(canvas.parentElement);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.15 : 0.87, this.idxAt(e.offsetX)); }, { passive: false });
    canvas.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, s: this.start }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', () => { this.drag = null; });
    canvas.addEventListener('pointermove', (e) => {
      if (this.drag) { const bw = this.plotW / this.count; this.start = this.clampStart(this.drag.s - Math.round((e.clientX - this.drag.x) / bw)); }
      this.hover = { x: e.offsetX, y: e.offsetY }; redraw();
    });
    canvas.addEventListener('pointerleave', () => { this.hover = null; if (this.tip) this.tip.style.display = 'none'; redraw(); });
    this.resize();
  }
  resize() {
    const r = this.cv.parentElement.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    this.w = Math.max(280, r.width); this.h = Math.max(260, r.height);
    this.cv.width = this.w * dpr; this.cv.height = this.h * dpr; this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); this.draw();
  }
  setData(d, { keepView = false, animate = true } = {}) {
    this.d = d; const n = d.candles.length;
    if (!keepView || this.count > n) { this.count = Math.min(n, d.intraday ? 110 : 90); this.start = Math.max(0, n - this.count); }
    else if (d.follow) this.start = Math.max(0, n - this.count);
    if (animate) { this.anim = 0; const t0 = performance.now(); const step = (t) => { this.anim = Math.min(1, (t - t0) / 450); this.draw(); if (this.anim < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); } else { this.anim = 1; this.draw(); }
  }
  clampStart(s) { return Math.max(0, Math.min(s, (this.d?.candles.length || 0) - this.count)); }
  zoom(f, anchor) { const n = this.d.candles.length; const c = Math.max(20, Math.min(n, Math.round(this.count * f))); const a = anchor ?? this.start + this.count; this.start = this.clampStart(Math.round(a - (a - this.start) * (c / this.count))); this.count = c; this.draw(); }
  idxAt(x) { return this.start + Math.floor((x - 8) / (this.plotW / this.count)); }
  draw() {
    const g = this.ctx, d = this.d; if (!d || !d.candles.length) { g.fillStyle = COL.bg; g.fillRect(0, 0, this.w, this.h); g.fillStyle = COL.text; g.font = '13px system-ui'; g.fillText('No chart data', 16, 28); return; }
    const W = this.w, H = this.h, axisW = 62, botH = 22, volH = this.ov.vol ? Math.round(H * 0.16) : 0;
    this.plotW = W - axisW - 8; const priceH = H - botH - volH - 6;
    const s = this.start, e = Math.min(d.candles.length, s + this.count), vis = d.candles.slice(s, e);
    const bw = this.plotW / this.count; const X = (i) => 8 + (i - s) * bw + bw / 2;
    let hi = -Infinity, lo = Infinity; for (const c of vis) { hi = Math.max(hi, c.h); lo = Math.min(lo, c.l); }
    (d.levels || []).forEach((l) => { if (l.range) { hi = Math.max(hi, l.price); lo = Math.min(lo, l.price); } });
    const pad = (hi - lo) * 0.06 || 1; hi += pad; lo -= pad; const Y = (p) => 4 + (hi - p) / (hi - lo) * priceH;
    g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
    g.font = '10.5px ui-monospace,Menlo,monospace'; g.textBaseline = 'middle';
    // grid + price axis
    const steps = 6; g.strokeStyle = COL.grid; g.fillStyle = COL.text; g.lineWidth = 1; g.textAlign = 'left';
    for (let k = 0; k <= steps; k++) { const p = lo + (hi - lo) * k / steps, y = Y(p); g.beginPath(); g.moveTo(8, y); g.lineTo(W - axisW, y); g.stroke(); g.fillText(p.toFixed(2), W - axisW + 6, y); }
    const clip = () => { g.save(); g.beginPath(); g.rect(8, 0, this.plotW, priceH + 8); g.clip(); };
    const res = d.res, ov = this.ov, last = d.candles.length - 1;
    clip();
    // premium / discount
    if (ov.pd && d.range) { const r = d.range; g.fillStyle = 'rgba(239,68,68,.06)'; g.fillRect(8, Y(r.hi), this.plotW, Y(r.eq) - Y(r.hi)); g.fillStyle = 'rgba(34,197,94,.06)'; g.fillRect(8, Y(r.eq), this.plotW, Y(r.lo) - Y(r.eq)); g.strokeStyle = 'rgba(232,237,243,.25)'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(8, Y(r.eq)); g.lineTo(W - axisW, Y(r.eq)); g.stroke(); g.setLineDash([]); g.fillStyle = COL.text; g.textAlign = 'left'; g.fillText('EQ', 12, Y(r.eq) - 7); g.fillText('PREMIUM', 12, Y(r.hi) + 9); g.fillText('DISCOUNT', 12, Y(r.lo) - 8); }
    if (res && ov.fvg) for (const f of res.fvgs) { if (f.filledAt != null && !ov.mitigated) continue; const x1 = X(f.i) - bw / 2, x2 = X(Math.min(f.filledAt ?? last, last)) + bw / 2; if (x2 < 8 || x1 > W) continue; g.fillStyle = f.dir === 'bull' ? 'rgba(74,163,255,.16)' : 'rgba(245,185,66,.16)'; g.fillRect(x1, Y(f.top), x2 - x1, Y(f.bottom) - Y(f.top)); g.fillStyle = COL.text; g.textAlign = 'left'; if (x1 > 8) g.fillText('FVG', x1 + 2, Y(f.top) + 8); }
    if (res && ov.ob) for (const o of res.obs) { if (o.mitigatedAt != null && !ov.mitigated) continue; const x1 = X(o.i) - bw / 2, x2 = X(Math.min(o.mitigatedAt ?? last, last)) + bw / 2; if (x2 < 8 || x1 > W) continue; const m = o.mitigatedAt != null; g.fillStyle = (o.dir === 'bull' ? 'rgba(34,197,94,' : 'rgba(239,68,68,') + (m ? '.07)' : '.20)'); g.fillRect(x1, Y(o.top), x2 - x1, Y(o.bottom) - Y(o.top)); g.strokeStyle = o.dir === 'bull' ? COL.up : COL.dn; g.globalAlpha = m ? 0.3 : 0.8; g.strokeRect(x1, Y(o.top), x2 - x1, Y(o.bottom) - Y(o.top)); g.globalAlpha = 1; g.fillStyle = o.dir === 'bull' ? COL.up : COL.dn; g.textAlign = 'left'; g.fillText(o.dir === 'bull' ? 'OB+' : 'OB−', Math.max(10, x1 + 2), Y(o.top) - 7); }
    if (ov.sr && d.sr) for (const l of d.sr) { g.strokeStyle = 'rgba(167,139,250,.55)'; g.setLineDash([2, 5]); g.beginPath(); g.moveTo(8, Y(l.price)); g.lineTo(W - axisW, Y(l.price)); g.stroke(); g.setLineDash([]); g.fillStyle = COL.violet; g.textAlign = 'right'; g.fillText(`S/R ×${l.touches}`, W - axisW - 4, Y(l.price) - 7); }
    // candles
    const lim = s + Math.ceil((e - s) * this.anim);
    for (let i = s; i < Math.min(e, lim); i++) {
      const c = d.candles[i], up = c.c >= c.o, col = up ? COL.up : COL.dn, x = X(i);
      g.strokeStyle = col; g.fillStyle = col; g.beginPath(); g.moveTo(x, Y(c.h)); g.lineTo(x, Y(c.l)); g.stroke();
      const top = Y(Math.max(c.o, c.c)), hh = Math.max(1, Math.abs(Y(c.o) - Y(c.c))); const w = Math.max(1, bw * 0.7);
      if (up) { g.globalAlpha = 0.85; } g.fillRect(x - w / 2, top, w, hh); g.globalAlpha = 1;
    }
    const line = (arr, color, w = 1.2) => { if (!arr) return; g.strokeStyle = color; g.lineWidth = w; g.beginPath(); let st = false; for (let i = s; i < e; i++) { if (arr[i] == null) { st = false; continue; } const x = X(i), y = Y(arr[i]); if (!st) { g.moveTo(x, y); st = true; } else g.lineTo(x, y); } g.stroke(); g.lineWidth = 1; };
    if (ov.ema && d.ind) { line(d.ind.ema20, COL.amber); line(d.ind.ema50, COL.blue); }
    if (ov.vwap && d.ind && d.intraday) line(d.ind.vwap, '#e879f9', 1.4);
    // structure
    if (res && ov.structure) for (const ev of res.events) { if (ev.at < s || ev.from > e) continue; const x1 = X(ev.from), x2 = X(ev.at), y = Y(ev.level); const col = ev.dir === 'bull' ? COL.up : COL.dn; g.strokeStyle = col; g.setLineDash(ev.kind === 'CHoCH' ? [6, 3] : [2, 3]); g.beginPath(); g.moveTo(x1, y); g.lineTo(x2, y); g.stroke(); g.setLineDash([]); g.fillStyle = col; g.textAlign = 'center'; g.fillText(ev.kind, (x1 + x2) / 2, y + (ev.dir === 'bull' ? -8 : 9)); }
    if (res && ov.sweeps) for (const sw of res.sweeps) { if (sw.at < s || sw.at >= e) continue; const x = X(sw.at), c = d.candles[sw.at]; g.fillStyle = COL.amber; g.textAlign = 'center'; g.beginPath(); const y = sw.dir === 'bear' ? Y(c.h) - 8 : Y(c.l) + 8; g.arc(x, y, 3.5, 0, 7); g.fill(); g.fillText('LS', x, y + (sw.dir === 'bear' ? -9 : 10)); }
    // levels (entry / SL / targets) and trade markers
    for (const l of d.levels || []) { const y = Y(l.price); g.strokeStyle = l.color; g.setLineDash(l.dash || [6, 4]); g.beginPath(); g.moveTo(8, y); g.lineTo(W - axisW, y); g.stroke(); g.setLineDash([]); g.fillStyle = l.color; g.textAlign = 'left'; g.fillText(`${l.label} ${l.price.toFixed(2)}`, 12, y - 7); }
    for (const m of d.markers || []) { if (m.i < s || m.i >= e) continue; const x = X(m.i), y = Y(m.price); g.fillStyle = m.color; g.beginPath(); if (m.up) { g.moveTo(x, y); g.lineTo(x - 6, y + 11); g.lineTo(x + 6, y + 11); } else { g.moveTo(x, y); g.lineTo(x - 6, y - 11); g.lineTo(x + 6, y - 11); } g.fill(); g.textAlign = 'center'; g.fillText(m.label, x, m.up ? y + 20 : y - 20); }
    g.restore();
    // last price tag (pulsing)
    const lc = d.candles[Math.min(e, d.candles.length) - 1]; const ly = Y(lc.c); g.fillStyle = lc.c >= lc.o ? COL.up : COL.dn; g.fillRect(W - axisW, ly - 9, axisW, 18); g.fillStyle = '#04100a'; g.textAlign = 'left'; g.fillText(lc.c.toFixed(2), W - axisW + 6, ly);
    // volume
    if (volH) { const vmax = Math.max(...vis.map((c) => c.v)) || 1; const base = H - botH; for (let i = s; i < e; i++) { const c = d.candles[i], h = c.v / vmax * (volH - 6); g.fillStyle = c.c >= c.o ? 'rgba(34,197,94,.45)' : 'rgba(239,68,68,.45)'; g.fillRect(X(i) - bw * 0.35, base - h, Math.max(1, bw * 0.7), h); } g.fillStyle = COL.text; g.textAlign = 'left'; g.fillText('VOL', 12, H - botH - volH + 8); }
    // time axis
    g.fillStyle = COL.text; g.textAlign = 'center'; const every = Math.max(1, Math.round(80 / bw)); for (let i = s; i < e; i += every) g.fillText(fmtT(d.candles[i].t, d.intraday), X(i), H - 9);
    // crosshair + tooltip
    if (this.hover && !this.drag) {
      const i = this.idxAt(this.hover.x);
      if (i >= s && i < e) { const c = d.candles[i]; g.strokeStyle = 'rgba(232,237,243,.3)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(i), 0); g.lineTo(X(i), H - botH); g.moveTo(8, this.hover.y); g.lineTo(W - axisW, this.hover.y); g.stroke(); g.setLineDash([]);
        if (this.tip) { const chg = i > 0 ? (c.c / d.candles[i - 1].c - 1) * 100 : 0; this.tip.style.display = 'block'; this.tip.style.left = Math.min(W - 190, Math.max(8, this.hover.x + 14)) + 'px'; this.tip.style.top = '8px'; this.tip.innerHTML = `<b>${fmtT(c.t, d.intraday)} IST</b><br>O ${c.o.toFixed(2)} H ${c.h.toFixed(2)}<br>L ${c.l.toFixed(2)} C ${c.c.toFixed(2)}<br>Vol ${c.v.toLocaleString('en-IN')} <span class="${chg >= 0 ? 'up' : 'dn'}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%</span>`; } }
    }
  }
}
export { fmtT };
