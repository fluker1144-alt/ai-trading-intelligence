import { $, $$, esc, num, pct, cls, inr, ist, ago, chip, freshChip, symSelect, pickSym, needData, tfSelect, noData, statGrid, lineSvg, download, csvCell, S, symbols, meta, shortSym, candles, fresh, hasTf, go } from './ui.js';
import { journalAdd, saveSettings, topLiquid, ensure } from './state.js';
import { lsSet } from './store.js';
import { Chart, fmtT } from './chart.js';
import { prepare, evaluate, buildSignal, DEFAULT_CFG } from './signals.js';
import { stateAt, dealingRange, supportResistance } from './smc.js';
import { advance } from './lifecycle.js';
import { positionSize, roundTripCost } from './costs.js';
import { STRATEGIES, SERIES, customStrategy, runBacktest, summarize } from './backtest.js';
import { dayKey } from './indicators.js';

const STATUS = { pending: 'Never triggered', active: 'Triggered, still open', t1: 'Reached T1', t2: 'Reached T2', t3: 'Reached T3', stopped: 'Stopped out', expired: 'Expired (never triggered)' };

/* ---------------- TIME MACHINE ---------------- */
const TM = { sym: null, tf: null, si: 0, cur: 0, play: false, timer: null, pos: null, trades: [], cash: 100000, speed: 700, revealed: false, atr: 1.5, rr: 2 };

function sessionsFor(sym, tf) {
  const c = candles(sym, tf); if (!c) return [];
  const out = [];
  if (tf === 'D') { for (let s = 60; s + 10 <= c.length; s += 20) { const e = Math.min(c.length - 1, s + 29); out.push({ start: s, end: e, label: `${fmtT(c[s].t)} → ${fmtT(c[e].t)} (${e - s + 1} days)` }); } }
  else { let s = 0; for (let i = 1; i <= c.length; i++) if (i === c.length || dayKey(c[i].t) !== dayKey(c[s].t)) { if (s >= 55 && i - s >= 10) out.push({ start: s, end: i - 1, label: `${dayKey(c[s].t)} (${i - s} bars)` }); s = i; } }
  return out.reverse();
}

export const timemachine = {
  title: 'Time Machine',
  render(el) {
    clearInterval(TM.timer); TM.play = false;
    if (!symbols().length) { el.innerHTML = `<h1>Time Machine</h1>${noData()}`; return; }
    if (!TM.sym || !symbols().includes(TM.sym)) { TM.sym = S.sel.sym && symbols().includes(S.sel.sym) ? S.sel.sym : (topLiquid(1, '15m')[0] || topLiquid(1)[0] || symbols().sort()[0]); }
    if (!TM.tf || !hasTf(TM.sym, TM.tf)) TM.tf = hasTf(TM.sym, '15m') ? '15m' : 'D';
    if (needData(el, [[TM.sym, TM.tf]], () => timemachine.render(el))) return;
    const ses = sessionsFor(TM.sym, TM.tf);
    if (!ses.length) { el.innerHTML = `<h1>Time Machine</h1><div class="card row end">${'<label class="f">Symbol' + symSelect('tsym', TM.sym) + '</label><label class="f">Timeframe' + tfSelect('ttf', TM.tf) + '</label>'}</div><div class="card muted" style="margin-top:12px">Not enough history for replay sessions on this symbol/timeframe (need 55+ warm-up bars plus a session).</div>`; $('#tsym', el).addEventListener('change', (e) => { const v = pickSym(e.target.value); if (v) { TM.sym = v; timemachine.render(el); } }); $('#ttf', el).addEventListener('change', (e) => { TM.tf = e.target.value; timemachine.render(el); }); return; }
    TM.si = Math.min(TM.si, ses.length - 1); const s = ses[TM.si];
    TM.cur = s.start; TM.pos = null; TM.trades = []; TM.cash = 100000; TM.revealed = false;
    el.innerHTML = `<h1>Time Machine</h1><p class="sub">Replay a real historical session bar by bar. The chart and the model only ever see bars up to the cursor — no future information. Practice with virtual money; nothing is sent anywhere.</p>
    <div class="card row end" style="margin-bottom:12px"><label class="f">Symbol${symSelect('tsym', TM.sym)}</label><label class="f">Timeframe${tfSelect('ttf', TM.tf)}</label>
      <label class="f">Session<select id="tses">${ses.map((x, k) => `<option value="${k}" ${k === TM.si ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      <label class="f">ATR stop ×<input id="tatr" type="number" value="${TM.atr}" step="0.1" min="0.5" style="width:70px"></label><label class="f">Target R<input id="trr" type="number" value="${TM.rr}" step="0.5" min="0.5" style="width:70px"></label>
      <button id="treset">⏮ Reset</button><button id="tstep">Step ▶|</button><button id="tplay" class="pri">▶ Play</button>
      <label class="f">Speed<select id="tspd"><option value="1200">Slow</option><option value="700" selected>Normal</option><option value="250">Fast</option></select></label><button id="treveal">Reveal outcomes</button></div>
    <div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)"><div><div class="chartbox"><canvas id="cv"></canvas><div class="tip" id="tip"></div></div><div id="reveal"></div></div><div id="side"></div></div>`;
    const ch = new Chart($('#cv', el), $('#tip', el)); ch.ov.vol = true;
    const all = candles(TM.sym, TM.tf), intraday = TM.tf !== 'D';
    const view = (animate) => {
      const sl = all.slice(0, TM.cur + 1), x = prepare(sl, intraday), i = sl.length - 1, st = stateAt(x.res, i);
      const ev = evaluate(x, i), sig = ev && ev.direction ? buildSignal(x, i, TM.sym, DEFAULT_CFG, TM.tf) : null;
      const levels = [], markers = [];
      if (sig) { levels.push({ price: sig.entry, label: 'MODEL ENTRY', color: '#e8edf3', range: true }, { price: sig.stop, label: 'MODEL SL', color: '#ef4444', range: true }, { price: sig.targets[0], label: 'T1', color: '#22c55e', range: true }); }
      if (TM.pos) { levels.push({ price: TM.pos.entry, label: `YOU ${TM.pos.dir}`, color: '#4aa3ff', range: true, dash: [] }, { price: TM.pos.sl, label: 'YOUR SL', color: '#ef4444', range: true }, { price: TM.pos.tp, label: 'YOUR TP', color: '#22c55e', range: true }); }
      for (const t of TM.trades) { const ei = all.findIndex((c) => c.t === t.entryT), xi = all.findIndex((c) => c.t === t.exitT); if (ei >= 0 && ei <= i) markers.push({ i: ei, price: t.entry, up: t.dir === 'BUY', color: '#4aa3ff', label: t.dir }); if (xi >= 0 && xi <= i) markers.push({ i: xi, price: t.exit, up: false, color: '#e8edf3', label: 'EXIT' }); }
      if (TM.revealed && TM.pred) for (const p of TM.pred) { if (p.barIndex <= i) markers.push({ i: p.barIndex, price: p.direction === 'BUY' ? all[p.barIndex].l : all[p.barIndex].h, up: p.direction === 'BUY', color: p.direction === 'BUY' ? '#22c55e' : '#ef4444', label: 'M-' + p.direction }); }
      ch.setData({ candles: sl, res: x.res, ind: x.ind, intraday, range: dealingRange(st), sr: supportResistance(x.res, i), levels, markers, follow: true }, { keepView: !animate, animate });
      side(ev, sig, x);
    };
    const side = (ev, sig, x) => {
      const c = all[TM.cur], atr = x.ind.atr[TM.cur], p = TM.pos;
      const unreal = p ? p.qty * (c.c - p.entry) * (p.dir === 'BUY' ? 1 : -1) : 0;
      const done = TM.cur >= s.end;
      $('#side', el).innerHTML = `<div class="card"><div class="row between"><h3>Replay</h3><span class="muted tiny">bar ${TM.cur - s.start + 1}/${s.end - s.start + 1} · ${fmtT(c.t, intraday)} IST</span></div>
        <div class="bar"><i style="width:${(TM.cur - s.start + 1) / (s.end - s.start + 1) * 100}%"></i></div>
        <h3 style="margin-top:12px">Model view at this bar (past data only)</h3>
        ${ev ? `<div class="row"><span class="badge ${ev.direction || 'st'}">${ev.direction || 'NO SIGNAL'}</span><span class="muted tiny">score ${ev.score.toFixed(1)} / ±${ev.max} (needs ±${DEFAULT_CFG.threshold})</span></div>
        ${ev.evidence.map((e) => `<div class="ev tiny"><span>${e.val > 0 ? '🟢' : e.val < 0 ? '🔴' : '⚪'} ${esc(e.name)}</span><span class="muted">${esc(e.detail)}</span></div>`).join('')}` : '<div class="muted tiny">Warming up indicators…</div>'}
        ${sig ? `<div class="tiny" style="margin-top:6px">Entry ${num(sig.entry)} · SL ${num(sig.stop)} · T1 ${num(sig.targets[0])} · T2 ${num(sig.targets[1])} · T3 ${num(sig.targets[2])}</div>` : ''}</div>
      <div class="card" style="margin-top:12px"><h3>Practice account (virtual ₹)</h3><div class="metric">${inr(TM.cash + unreal)}</div><div class="tiny muted">Closed P&L ${inr(TM.cash - 100000)} · open ${inr(unreal)}</div>
        ${p ? `<div class="tiny" style="margin:6px 0">${p.dir} ${p.qty} @ ${num(p.entry)} · SL ${num(p.sl)} · TP ${num(p.tp)}</div><button id="tclose">Close at ${num(c.c)}</button>` : `<div class="row" style="margin-top:8px"><button class="buy" id="tbuy" ${done ? 'disabled' : ''}>BUY @ ${num(c.c)}</button><button class="sell" id="tsell" ${done ? 'disabled' : ''}>SELL @ ${num(c.c)}</button></div><div class="tiny muted">Stop ${TM.atr}×ATR (${num(atr)}) · target ${TM.rr}R · risk ${S.settings.riskPct}% of virtual cash. Charges included.</div>`}
        ${TM.trades.length ? `<table style="margin-top:8px"><tbody>${TM.trades.slice(-6).reverse().map((t) => `<tr><td>${t.dir}</td><td class="r mono">${num(t.entry)}→${num(t.exit)}</td><td class="r ${cls(t.net)}">${inr(t.net)}</td><td class="muted tiny">${esc(t.why)}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;
      $('#tbuy', el)?.addEventListener('click', () => open('BUY', x)); $('#tsell', el)?.addEventListener('click', () => open('SELL', x));
      $('#tclose', el)?.addEventListener('click', () => close(all[TM.cur].c, 'manual close', TM.cur));
    };
    const open = (dir, x) => {
      const c = all[TM.cur], a = x.ind.atr[TM.cur]; if (!a) return;
      const sl = dir === 'BUY' ? c.c - TM.atr * a : c.c + TM.atr * a, tp = dir === 'BUY' ? c.c + TM.rr * TM.atr * a : c.c - TM.rr * TM.atr * a;
      const ps = positionSize({ capital: TM.cash, riskPct: S.settings.riskPct, entry: c.c, stop: sl }); if (ps.qty < 1) return;
      TM.pos = { dir, entry: c.c, sl, tp, qty: ps.qty, entryT: c.t }; view(false);
    };
    const close = (price, why, idx) => {
      const p = TM.pos; if (!p) return; const cost = roundTripCost(p.dir, p.entry, price, p.qty), gross = p.qty * (price - p.entry) * (p.dir === 'BUY' ? 1 : -1), net = gross - cost;
      TM.cash += net; const t = { ...p, exit: price, exitT: all[idx].t, gross, cost, net, why }; TM.trades.push(t); TM.pos = null;
      journalAdd({ source: 'Time Machine (practice)', sym: TM.sym, dir: p.dir, entry: p.entry, exit: price, qty: p.qty, net, note: `${why}; replay ${fmtT(p.entryT, intraday)}` });
    };
    const step = () => {
      if (TM.cur >= s.end) { pause(); reveal(); return; }
      TM.cur++; const c = all[TM.cur], p = TM.pos;
      if (p) { const hitS = p.dir === 'BUY' ? c.l <= p.sl : c.h >= p.sl, hitT = p.dir === 'BUY' ? c.h >= p.tp : c.l <= p.tp; if (hitS) close(p.sl, hitT ? 'stop (ambiguous bar → stop first)' : 'stop', TM.cur); else if (hitT) close(p.tp, 'target', TM.cur); else if (TM.cur >= s.end && TM.pos) close(c.c, 'session end', TM.cur); }
      view(false); if (TM.cur >= s.end) { pause(); reveal(); }
    };
    const pause = () => { clearInterval(TM.timer); TM.play = false; const b = $('#tplay', el); if (b) b.textContent = '▶ Play'; };
    const reveal = () => {
      const xf = prepare(all, intraday), pred = []; let lastDir = null, lastI = -99;
      for (let i = s.start; i <= s.end; i++) { const sg = buildSignal(xf, i, TM.sym, DEFAULT_CFG, TM.tf); if (!sg) continue; if (sg.direction === lastDir && i - lastI < sg.validBars) continue; pred.push(sg); lastDir = sg.direction; lastI = i; }
      const horizon = all.slice(0, Math.min(all.length, s.end + 1 + (intraday ? 0 : 15)));
      const out = pred.map((sg) => advance(sg, horizon)); TM.pred = out; TM.revealed = true;
      const hitT1 = out.filter((o) => o.reached >= 1).length, stopped = out.filter((o) => o.status === 'stopped' && !o.reached).length, never = out.filter((o) => o.status === 'pending' || o.status === 'expired').length;
      $('#reveal', el).innerHTML = `<div class="card" style="margin-top:12px"><h3>Predicted setups vs what actually happened</h3>
        <p class="tiny muted">The engine evaluated every bar of this session using only data available at that bar, then outcomes were revealed with the real subsequent candles (stop assumed first if a bar touches both).</p>
        <div class="row tiny" style="margin-bottom:6px">${chip(`${out.length} setups`, 'warn')}${chip(`${hitT1} reached T1`, 'ok')}${chip(`${stopped} stopped before T1`, 'bad')}${chip(`${never} never triggered`, 'warn')}</div>
        <div class="scroll"><table><thead><tr><th>Bar time</th><th>Dir</th><th class="r">Entry</th><th class="r">SL</th><th class="r">T1</th><th>Actual outcome</th></tr></thead><tbody>${out.map((o) => `<tr><td>${fmtT(o.barT, intraday)}</td><td><span class="badge ${o.direction}">${o.direction}</span></td><td class="r mono">${num(o.entry)}</td><td class="r mono">${num(o.stop)}</td><td class="r mono">${num(o.targets[0])}</td><td>${STATUS[o.status]}${o.status === 'stopped' && o.reached ? ` (after T${o.reached})` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">The engine produced no setups in this session.</td></tr>'}</tbody></table></div>
        <div class="tiny muted" style="margin-top:6px">A single session is a tiny sample. Use Backtesting for statistics.</div></div>`;
      view(false);
    };
    $('#tsym', el).addEventListener('change', (e) => { const v = pickSym(e.target.value); if (!v) return; TM.sym = v; TM.tf = hasTf(v, '15m') ? '15m' : 'D'; TM.si = 0; timemachine.render(el); });
    $('#ttf', el).addEventListener('change', (e) => { TM.tf = e.target.value; TM.si = 0; timemachine.render(el); });
    $('#tses', el).addEventListener('change', (e) => { TM.si = +e.target.value; timemachine.render(el); });
    $('#tatr', el).addEventListener('change', (e) => { TM.atr = +e.target.value || 1.5; });
    $('#trr', el).addEventListener('change', (e) => { TM.rr = +e.target.value || 2; });
    $('#treset', el).addEventListener('click', () => timemachine.render(el));
    $('#tstep', el).addEventListener('click', step);
    $('#tspd', el).addEventListener('change', (e) => { TM.speed = +e.target.value; if (TM.play) { clearInterval(TM.timer); TM.timer = setInterval(step, TM.speed); } });
    $('#tplay', el).addEventListener('click', () => { if (TM.play) return pause(); TM.play = true; $('#tplay', el).textContent = '⏸ Pause'; TM.timer = setInterval(step, TM.speed); });
    $('#treveal', el).addEventListener('click', () => { pause(); reveal(); });
    view(true);
  },
  stop() { clearInterval(TM.timer); },
};

/* ---------------- shared backtest helpers ---------------- */
const BT = S.bt = S.bt || { capital: 100000, riskPct: 1, rr: 2, atrStop: 1.5, maxHold: 20, tf: 'D', strat: 'ma_cross', scope: 'ONE', sym: null, last: null };
const customDef = () => S.custom || (S.custom = { buy: [{ left: 'rsi', op: '<', right: '35' }], sell: [{ left: 'rsi', op: '>', right: '65' }] });
const parseRight = (r) => (r !== '' && !isNaN(+r) ? +r : r);
function stratFn(key) {
  if (key === 'custom') { const d = customDef(); const conv = (rules) => rules.map((r) => ({ ...r, right: parseRight(r.right) })); return customStrategy(conv(d.buy), conv(d.sell)); }
  return STRATEGIES[key].f;
}
function opts(tf) { return { capital: BT.capital, riskPct: BT.riskPct, rr: BT.rr, atrStop: BT.atrStop, maxHold: BT.maxHold, intraday: tf !== 'D', params: { threshold: 5 } }; }
function paramInputs() {
  const f = (id, label, v, step = 1, min = 0) => `<label class="f">${label}<input id="${id}" type="number" value="${v}" step="${step}" min="${min}" style="width:90px"></label>`;
  return f('bcap', 'Capital ₹', BT.capital, 1000, 1000) + f('brsk', 'Risk % / trade', BT.riskPct, 0.1, 0.1) + f('brr', 'Target R', BT.rr, 0.5, 0.5) + f('batr', 'ATR stop ×', BT.atrStop, 0.1, 0.5) + f('bmh', 'Max hold (bars)', BT.maxHold, 1, 1);
}
function readParams(el) { BT.capital = +$('#bcap', el).value || 100000; BT.riskPct = +$('#brsk', el).value || 1; BT.rr = +$('#brr', el).value || 2; BT.atrStop = +$('#batr', el).value || 1.5; BT.maxHold = +$('#bmh', el).value || 20; }
const ASSUME = `<div class="notice info"><b>Backtest assumptions:</b> signals use only bars up to the signal bar; fills at the <b>next bar's open</b>; stop/target checked on the bar's high/low (stop assumed first if both are touched); one position at a time; intraday trades forced out at session end; estimated Indian intraday charges deducted; <b>no slippage, no liquidity limits, no lot sizes</b>. Past results do not predict future results.</div>`;

/* ---------------- ALGO STRATEGIES ---------------- */
export const algo = {
  title: 'Algo Strategies',
  render(el) {
    if (!symbols().length) { el.innerHTML = `<h1>Algo Strategies</h1>${noData()}`; return; }
    if (!BT.sym || !symbols().includes(BT.sym)) BT.sym = S.sel.sym && symbols().includes(S.sel.sym) ? S.sel.sym : (topLiquid(1)[0] || symbols().sort()[0]);
    if (!hasTf(BT.sym, BT.tf)) BT.tf = hasTf(BT.sym, 'D') ? 'D' : '15m';
    if (needData(el, [[BT.sym, BT.tf]], () => algo.render(el))) return;
    const cd = customDef(); const rule = (side, r, k) => `<div class="row" data-side="${side}" data-k="${k}"><select data-f="left">${SERIES.map((x) => `<option ${x === r.left ? 'selected' : ''}>${x}</option>`).join('')}</select><select data-f="op">${['>', '<', 'crosses above', 'crosses below'].map((x) => `<option ${x === r.op ? 'selected' : ''}>${x}</option>`).join('')}</select><input data-f="right" value="${esc(r.right)}" list="sl" style="width:110px" placeholder="number or series"><button data-rm="${side}:${k}">✕</button></div>`;
    el.innerHTML = `<h1>Algo Trading Intelligence</h1><p class="sub"><b>Analysis-only mode.</b> Strategies produce signals and backtests. No broker is connected and no order is ever placed.</p>
    <div class="card row end" style="margin-bottom:14px"><label class="f">Symbol${symSelect('asym', BT.sym)}</label><label class="f">Timeframe${tfSelect('atf', BT.tf)}</label>${paramInputs()}<button class="pri" id="arun">Run all strategies</button></div>
    <div id="aout" class="card scroll"><div class="muted">Press “Run all strategies” to compare every strategy on ${esc(shortSym(BT.sym))}.</div></div>
    <div class="grid g2" style="margin-top:14px">${Object.entries(STRATEGIES).map(([k, s]) => `<div class="card"><h2>${esc(s.name)}</h2><div class="muted tiny">${esc(s.desc)}</div><div class="row" style="margin-top:8px"><button data-bt="${k}">Backtest →</button></div></div>`).join('')}</div>
    <div class="card" style="margin-top:14px"><h2>Custom strategy builder</h2><div class="muted tiny">BUY when ALL buy-rules are true; SELL when ALL sell-rules are true. Right side can be a number or another series.</div>
      <datalist id="sl">${SERIES.map((x) => `<option value="${x}">`).join('')}</datalist>
      <h3 style="margin-top:10px" class="up">Buy rules</h3>${cd.buy.map((r, k) => rule('buy', r, k)).join('')}<button data-add="buy">+ rule</button>
      <h3 style="margin-top:10px" class="dn">Sell rules</h3>${cd.sell.map((r, k) => rule('sell', r, k)).join('')}<button data-add="sell">+ rule</button>
      <div class="row" style="margin-top:12px"><button class="pri" id="csave">Save & backtest this symbol</button><button id="cgo">Open in Backtesting →</button></div></div>`;
    const sync = () => { $$('[data-side]', el).forEach((row) => { const r = cd[row.dataset.side][+row.dataset.k]; $$('[data-f]', row).forEach((i) => { r[i.dataset.f] = i.value; }); }); lsSet('tm_custom', cd); };
    $('#asym', el).addEventListener('change', (e) => { const v = pickSym(e.target.value); if (v) { BT.sym = v; algo.render(el); } });
    $('#atf', el).addEventListener('change', (e) => { BT.tf = e.target.value; algo.render(el); });
    $$('[data-bt]', el).forEach((b) => b.addEventListener('click', () => { BT.strat = b.dataset.bt; BT.scope = 'ONE'; go('backtest'); }));
    $$('[data-add]', el).forEach((b) => b.addEventListener('click', () => { sync(); cd[b.dataset.add].push({ left: 'close', op: '>', right: 'ema20' }); lsSet('tm_custom', cd); algo.render(el); }));
    $$('[data-rm]', el).forEach((b) => b.addEventListener('click', () => { sync(); const [sd, k] = b.dataset.rm.split(':'); cd[sd].splice(+k, 1); lsSet('tm_custom', cd); algo.render(el); }));
    const runAll = () => {
      readParams(el); const c = candles(BT.sym, BT.tf); if (!c) return;
      const rows = [...Object.entries(STRATEGIES).map(([k, s]) => [k, s.name]), ['custom', 'Custom (yours)']].map(([k, n]) => { const r = runBacktest(c, stratFn(k), opts(BT.tf)); return { k, n, st: r.stats, skip: STRATEGIES[k]?.intradayOnly && BT.tf === 'D' }; });
      $('#aout', el).innerHTML = `<h3>${esc(shortSym(BT.sym))} · ${BT.tf === 'D' ? 'Daily' : '15-min'} · ${candles(BT.sym, BT.tf).length} bars</h3><table><thead><tr><th>Strategy</th><th class="r">Trades</th><th class="r">Win %</th><th class="r">Net P&L</th><th class="r">Profit factor</th><th class="r">Max DD</th><th class="r">Expectancy R</th></tr></thead><tbody>${rows.map((r) => r.skip ? `<tr><td>${esc(r.n)}</td><td colspan="6" class="muted">Needs intraday data (VWAP)</td></tr>` : `<tr><td>${esc(r.n)}</td><td class="r">${r.st.n}</td><td class="r">${r.st.n ? r.st.winRate.toFixed(0) + '%' : '—'}</td><td class="r ${cls(r.st.netTotal)}">${inr(r.st.netTotal)}</td><td class="r">${r.st.n ? (r.st.profitFactor === Infinity ? '∞' : r.st.profitFactor.toFixed(2)) : '—'}</td><td class="r dn">${r.st.n ? r.st.maxDDPct.toFixed(1) + '%' : '—'}</td><td class="r ${cls(r.st.expectancyR)}">${r.st.n ? r.st.expectancyR.toFixed(2) : '—'}</td></tr>`).join('')}</tbody></table><div class="tiny muted" style="margin-top:8px">Small trade counts are statistically weak. See Backtesting for the full report.</div>`;
    };
    $('#arun', el).addEventListener('click', runAll);
    $('#csave', el).addEventListener('click', () => { sync(); runAll(); });
    $('#cgo', el).addEventListener('click', () => { sync(); BT.strat = 'custom'; go('backtest'); });
  },
};

/* ---------------- BACKTESTING ---------------- */
export const backtest = {
  title: 'Backtesting',
  render(el) {
    if (!symbols().length) { el.innerHTML = `<h1>Backtesting</h1>${noData()}`; return; }
    if (!BT.sym || !symbols().includes(BT.sym)) BT.sym = topLiquid(1)[0] || symbols().sort()[0];
    BT.top = BT.top || 50;
    el.innerHTML = `<h1>Backtesting</h1><p class="sub">Automated strategy tests on real historical candles with estimated costs.</p>${ASSUME}
    <div class="card row end" style="margin:12px 0"><label class="f">Strategy<select id="bst">${[...Object.entries(STRATEGIES).map(([k, s]) => [k, s.name]), ['custom', 'Custom (yours)']].map(([k, n]) => `<option value="${k}" ${k === BT.strat ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label class="f">Scope<select id="bsc"><option value="ONE" ${BT.scope === 'ONE' ? 'selected' : ''}>One symbol</option><option value="ALL" ${BT.scope === 'ALL' ? 'selected' : ''}>Most-liquid stocks</option></select></label>
      <label class="f">How many<select id="btop">${[25, 50, 100].map((n) => `<option ${n === BT.top ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="f">Symbol${symSelect('bsym', BT.sym)}</label><label class="f">Timeframe${tfSelect('btf', BT.tf)}</label>${paramInputs()}<button class="pri" id="brun">Run backtest</button></div><div id="bout"></div>`;
    const run = async () => {
      readParams(el); BT.strat = $('#bst', el).value; BT.scope = $('#bsc', el).value; BT.sym = pickSym($('#bsym', el).value) || BT.sym; BT.tf = $('#btf', el).value; BT.top = +$('#btop', el).value;
      const fn = stratFn(BT.strat), o = opts(BT.tf);
      const targets = BT.scope === 'ALL' ? topLiquid(BT.top, BT.tf).concat(Object.keys(S.imp[BT.tf])) : [BT.sym];
      $('#bout', el).innerHTML = `<div class="card muted">Loading ${targets.length} price histories and running…</div>`;
      await ensure(targets.map((s) => [s, BT.tf]));
      const per = []; let trades = [];
      for (const s of targets) { const c = candles(s, BT.tf); if (!c || c.length < 80) continue; const r = runBacktest(c, fn, o); per.push({ sym: s, st: r.stats, bars: c.length }); trades = trades.concat(r.trades.map((t) => ({ ...t, sym: s }))); }
      if (!per.length) { $('#bout', el).innerHTML = '<div class="card muted">No symbol has enough bars (80+) for this timeframe.</div>'; return; }
      trades.sort((a, b) => a.exitT - b.exitT);
      let eq = BT.capital; const curve = [{ t: 0, v: eq }]; for (const t of trades) { eq += t.net; curve.push({ t: t.exitT, v: eq }); }
      const st = summarize(trades, curve, BT.capital); BT.last = { trades, per, st };
      $('#bout', el).innerHTML = `<h2>${esc(STRATEGIES[BT.strat]?.name || 'Custom')} — ${BT.scope === 'ALL' ? `top ${per.length} liquid stocks (aggregate of independent runs)` : esc(shortSym(BT.sym))} · ${BT.tf === 'D' ? 'Daily' : '15-min'}</h2>${statGrid(st)}
      <div class="card" style="margin-top:14px"><h3>Equity curve (net of estimated costs)</h3>${lineSvg(curve, { base: BT.capital, color: st.netTotal >= 0 ? '#22c55e' : '#ef4444' })}</div>
      ${BT.scope === 'ALL' ? `<div class="card scroll" style="margin-top:14px"><h3>By symbol</h3><table><thead><tr><th>Symbol</th><th class="r">Trades</th><th class="r">Win %</th><th class="r">Net P&L</th><th class="r">Max DD</th></tr></thead><tbody>${per.sort((a, b) => b.st.netTotal - a.st.netTotal).map((p) => `<tr><td>${esc(shortSym(p.sym))}</td><td class="r">${p.st.n}</td><td class="r">${p.st.n ? p.st.winRate.toFixed(0) + '%' : '—'}</td><td class="r ${cls(p.st.netTotal)}">${inr(p.st.netTotal)}</td><td class="r dn">${p.st.n ? p.st.maxDDPct.toFixed(1) + '%' : '—'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="card scroll" style="margin-top:14px"><div class="row between"><h3>Trades (latest 100)</h3><button id="bcsv">Export CSV</button></div><table><thead><tr><th>Symbol</th><th>Dir</th><th>Entry time</th><th class="r">Entry</th><th class="r">Exit</th><th class="r">Qty</th><th class="r">Net</th><th class="r">R</th><th>Exit reason</th></tr></thead><tbody>${trades.slice(-100).reverse().map((t) => `<tr><td>${esc(shortSym(t.sym))}</td><td><span class="badge ${t.dir}">${t.dir}</span></td><td>${ist(t.entryT)}</td><td class="r mono">${num(t.entry)}</td><td class="r mono">${num(t.exit)}</td><td class="r">${t.qty}</td><td class="r ${cls(t.net)}">${inr(t.net)}</td><td class="r">${t.r.toFixed(2)}</td><td class="muted tiny">${esc(t.why)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No trades — the strategy never fired on this data.</td></tr>'}</tbody></table></div>`;
      $('#bcsv', el)?.addEventListener('click', () => download('backtest-trades.csv', ['symbol,direction,entry_time,exit_time,entry,exit,qty,gross,cost,net,r,reason', ...trades.map((t) => [t.sym, t.dir, ist(t.entryT), ist(t.exitT), t.entry, t.exit, t.qty, t.gross.toFixed(2), t.cost.toFixed(2), t.net.toFixed(2), t.r.toFixed(3), t.why].map(csvCell).join(','))].join('\n')));
    };
    $('#brun', el).addEventListener('click', run);
  },
};
