import { download, csvCell } from './ui.js';
import { $, $$, esc, num, pct, cls, inr, ist, ago, chip, freshChip, symSelect, pickSym, needData, tfSelect, noData, S, symbols, meta, shortSym, candles, fresh, hasTf, go } from './ui.js';
import { ctx, scanRows, saveSettings } from './state.js';
import { Chart, fmtT } from './chart.js';
import { stateAt, dealingRange, supportResistance } from './smc.js';
import { tradePlan } from './costs.js';
import { sentiment, aggregate } from './news.js';

const STATUS = { pending: 'Waiting for entry trigger', active: 'Entry triggered', t1: 'Target 1 hit', t2: 'Target 2 hit', t3: 'All targets hit', stopped: 'Stopped out', expired: 'Expired (never triggered)' };

export function signalCard(s) {
  const plan = tradePlan({ dir: s.direction, entry: s.entry, stop: s.stop, targets: s.targets, capital: S.settings.capital, riskPct: S.settings.riskPct });
  const news = S.news.filter((n) => n.symbol === s.sym).slice(0, 3);
  const fresh_ = fresh(s.sym, s.tf);
  return `<div class="card" data-sig="${esc(s.id)}">
  <div class="row between"><div class="row"><b style="font-size:16px">${esc(shortSym(s.sym))}</b><span class="badge ${s.direction}">${s.direction}</span><span class="muted tiny">${esc(meta(s.sym).name)} · ${s.tf === 'D' ? 'Daily' : '15-min'}</span></div>
    <div class="row"><span class="badge st">${STATUS[s.status] || s.status}</span>${freshChip(fresh_)}</div></div>
  <div class="grid g4" style="margin:12px 0">
    <div><div class="muted tiny">ENTRY (trigger)</div><div class="metric mono">${num(s.entry)}</div></div>
    <div><div class="muted tiny">STOP-LOSS</div><div class="metric mono dn">${num(s.stop)}</div><div class="tiny dn">risk ${num(s.risk)} (${s.riskPct.toFixed(2)}%)</div></div>
    <div><div class="muted tiny">TARGETS</div><div class="mono">T1 <b>${num(s.targets[0])}</b> · T2 <b>${num(s.targets[1])}</b> · T3 <b>${num(s.targets[2])}</b></div><div class="tiny up">+${s.rewardPct.map((x) => x.toFixed(2)).join('% / +')}%</div></div>
    <div><div class="muted tiny">EVIDENCE SCORE <span title="Share of the weighted rule set agreeing with the direction. Not a win probability.">ⓘ</span></div><div class="metric">${s.evidenceScore}%</div><div class="bar"><i style="width:${s.evidenceScore}%"></i></div><div class="tiny muted">${s.passed}/${s.total} rules agree</div></div>
  </div>
  <div class="scroll"><table><thead><tr><th>Level</th><th class="r">Price</th><th class="r">R:R</th><th class="r">Gross (est.)</th><th class="r">Charges (est.)</th><th class="r">Net (est.)</th><th class="r">% move</th></tr></thead><tbody>
    ${plan.rows.map((r) => `<tr><td>${r.label}</td><td class="r mono">${num(r.price)}</td><td class="r">1:${r.rr.toFixed(1)}</td><td class="r ${cls(r.gross)}">${inr(r.gross)}</td><td class="r muted">${inr(r.cost, 2)}</td><td class="r ${cls(r.net)}">${inr(r.net)}</td><td class="r">${pct(r.pct)}</td></tr>`).join('')}
    <tr><td>Stop-loss</td><td class="r mono">${num(s.stop)}</td><td class="r">—</td><td class="r dn">${inr(-plan.risk)}</td><td class="r muted">${inr(plan.lossCost, 2)}</td><td class="r dn">${inr(-plan.lossNet)}</td><td class="r dn">-${s.riskPct.toFixed(2)}%</td></tr></tbody></table></div>
  <div class="tiny muted" style="margin:6px 0">Sized for ${inr(S.settings.capital)} capital at ${S.settings.riskPct}% risk → <b>${plan.qty}</b> shares (risk ${inr(plan.risk)}, ${plan.riskPct.toFixed(2)}% of capital; ${inr(plan.capitalUsed)} deployed). All figures are <b>estimates, not guaranteed profits</b>.</div>
  <div class="tiny"><b>Trigger:</b> ${esc(s.trigger)}<br><b>Est. holding:</b> ${esc(s.holding)} ${s.nextLevel ? `<br><b>Note:</b> ${esc(s.nextLevel)} may slow the move.` : ''}<br><b>Generated:</b> ${ist(s.generatedAt)} · signal bar ${ist(s.barT)} · valid ${s.validBars} bars</div>
  <details style="margin-top:8px"><summary>Why this signal (measured evidence)</summary>
    ${s.evidence.map((e) => { const agree = e.val * (s.direction === 'BUY' ? 1 : -1); return `<div class="ev"><span>${agree > 0 ? '✅' : agree < 0 ? '❌' : '➖'} ${esc(e.name)} <span class="muted">(weight ${e.w})</span></span><span class="muted">${esc(e.detail)}</span></div>`; }).join('')}
    ${news.length ? `<h3 style="margin-top:10px">Company headlines (context only — not used in the score)</h3>${news.map((n) => { const q = sentiment(n.title); return `<div class="tiny"><span class="${q.score > 0 ? 'up' : q.score < 0 ? 'dn' : 'muted'}">${q.label}</span> · <a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer" style="color:#a8d0ff">${esc(n.title)}</a> <span class="muted">${esc(n.source)}</span></div>`; }).join('')}` : '<div class="tiny muted" style="margin-top:8px">No company headlines available for this symbol.</div>'}
  </details>
  <div class="row" style="margin-top:10px"><button data-act="chart" data-sym="${esc(s.sym)}" data-tf="${s.tf}">Open chart</button><button data-act="calc" data-id="${esc(s.id)}">Profit calculator</button></div></div>`;
}

function bindSignalActions(el) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    if (b.dataset.act === 'chart') go('charts', { sym: b.dataset.sym, tf: b.dataset.tf });
    if (b.dataset.act === 'calc') { const s = S.signals.find((x) => x.id === b.dataset.id); if (s) { S.calcPrefill = s; go('calc'); } }
  });
}

export const home = {
  live: true, title: 'Home Dashboard',
  render(el) {
    const syms = symbols();
    if (!syms.length) { el.innerHTML = `<h1>Home Dashboard</h1><p class="sub">Analysis-only. No broker connection, no real orders.</p>${noData()}`; return; }
    const idx = Object.entries(S.idx);
    const open = S.signals.filter((s) => !s.closed), buy = open.filter((s) => s.direction === 'BUY').length, sell = open.length - buy;
    const top = [...open].sort((a, b) => b.evidenceScore - a.evidenceScore).slice(0, 4);
    const ms = scanRows('D');
    const mini = (arr, f) => arr.slice(0, 5).map((m) => `<tr class="click" data-sym="${esc(m.sym)}"><td>${esc(shortSym(m.sym))}</td><td class="r mono">${num(m.ltp)}</td><td class="r ${cls(m.chg)}">${pct(m.chg)}</td><td class="r">${f(m)}</td></tr>`).join('');
    const bull = [...ms].filter((m) => m.score > 0).sort((a, b) => b.score - a.score), bear = [...ms].filter((m) => m.score < 0).sort((a, b) => a.score - b.score);
    const mk = S.news.filter((n) => n.symbol === 'MARKET'); const ag = aggregate(mk);
    const planRows = [...open].filter((x) => x.tf === 'D' && (x.status === 'pending' || x.status === 'active')).sort((a, b) => b.evidenceScore - a.evidenceScore).slice(0, 15);
    const planHtml = `<div class="card scroll" style="margin-bottom:14px"><div class="row between"><h3>Pre-market plan — next-session levels</h3><button class="btn" id="planCsv">Download CSV</button></div>
      <p class="tiny muted">Computed from the last completed daily candle (${S.m?.generatedAt ? 'data ' + ago(S.m.generatedAt) : ''}). Entry is a trigger: act only if price reaches it after the open, and skip if it gaps far beyond it. Rule-based setups, not predictions — no guarantee of profit.</p>
      ${planRows.length ? `<table><thead><tr><th>Stock</th><th>Side</th><th class="r">Entry</th><th class="r">Stop-loss</th><th class="r">T1</th><th class="r">T2</th><th class="r">T3</th><th class="r">Evidence</th></tr></thead><tbody>${planRows.map((x) => `<tr class="click" data-sym="${esc(x.sym)}"><td>${esc(shortSym(x.sym))}</td><td><span class="badge ${x.direction}">${x.direction}</span></td><td class="r mono">${num(x.entry)}</td><td class="r mono dn">${num(x.stop)}</td>${[0, 1, 2].map((i) => `<td class="r mono up">${num(x.targets[i])}</td>`).join('')}<td class="r">${x.evidenceScore}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">No pending daily signals right now.</div>'}</div>`;
    el.innerHTML = `<h1>Home Dashboard</h1><p class="sub">Analysis-only. Prices are delayed/end-of-day from a free unofficial source — never real-time. No orders are ever sent.</p>
    <div class="grid g4" style="margin-bottom:14px">${idx.length ? idx.map(([sym, v]) => { const c = v.candles, l = c[c.length - 1], p = c[c.length - 2]; const ch = p ? (l.c / p.c - 1) * 100 : 0; return `<div class="card"><div class="muted tiny">${esc(v.name)}</div><div class="metric mono">${num(l.c)}</div><div class="${cls(ch)}">${pct(ch)}</div><div class="tiny muted">${ist(l.t).slice(0, 10)} close</div></div>`; }).join('') : `<div class="card muted">No index data available.</div>`}</div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card"><div class="muted tiny">OPEN SIGNALS</div><div class="metric">${open.length}</div><div class="tiny"><span class="up">${buy} BUY</span> · <span class="dn">${sell} SELL</span></div></div>
      <div class="card"><div class="muted tiny">SYMBOLS SCANNED</div><div class="metric">${syms.length}</div><div class="tiny muted">${S.m?.universe ? `${S.m.universe.withIntraday} with 15-min data` : 'imported files'}</div></div>
      <div class="card"><div class="muted tiny">MARKET HEADLINE SENTIMENT</div><div class="metric ${cls(ag.net)}">${ag.n ? pct(ag.net * 100, 0) : '—'}</div><div class="tiny muted">${ag.pos} pos · ${ag.neg} neg · ${ag.neu} neutral (keyword heuristic)</div></div>
      <div class="card"><div class="muted tiny">LAST DATA REFRESH</div><div class="metric" style="font-size:17px">${S.m?.generatedAt ? ago(S.m.generatedAt) : 'imported only'}</div><div class="tiny">${S.m?.status === 'ok' ? chip('providers ok', 'ok') : S.m?.status ? chip(S.m.status, 'warn') : ''}</div></div></div>
    ${planHtml}
    <div class="grid g2"><div><h3>Top signals by evidence</h3><div class="grid">${top.length ? top.map(signalCard).join('') : '<div class="card muted">No open signals right now. A signal needs a weighted evidence score ≥ 4 — many days have none.</div>'}</div></div>
    <div class="grid" style="align-content:start"><div class="card"><h3 class="up">Top bullish (daily)</h3><table><tbody>${mini(bull, (m) => `${m.evidence}%`)}</tbody></table></div>
    <div class="card"><h3 class="dn">Top bearish (daily)</h3><table><tbody>${mini(bear, (m) => `${m.evidence}%`)}</tbody></table></div>
    <div class="card"><h3>Latest alerts</h3>${S.alerts.slice(0, 6).map((a) => `<div class="alertitem ${esc(a.type)}"><b>${esc(a.title)}</b><div class="tiny muted">${esc(a.body)} · ${ago(a.at)}</div></div>`).join('') || '<div class="muted tiny">No alerts yet.</div>'}</div></div></div>`;
    bindSignalActions(el);
    $('#planCsv', el)?.addEventListener('click', () => download('premarket-plan.csv', ['Stock,Side,Entry,StopLoss,T1,T2,T3,Evidence', ...planRows.map((x) => [shortSym(x.sym), x.direction, x.entry, x.stop, ...x.targets.slice(0, 3), x.evidenceScore].map(csvCell).join(','))].join('\n')));
    $$('tr[data-sym]', el).forEach((r) => r.addEventListener('click', () => go('charts', { sym: r.dataset.sym, tf: 'D' })));
  },
};

export const signals = {
  live: true, title: 'AI Trade Signals',
  render(el) {
    if (!symbols().length) { el.innerHTML = `<h1>AI Trade Signals</h1>${noData()}`; return; }
    const f = S.sigFilter || (S.sigFilter = { tf: 'all', dir: 'all', closed: false });
    const q = (f.q || '').toUpperCase();
    let list = S.signals.filter((s) => (f.tf === 'all' || s.tf === f.tf) && (f.dir === 'all' || s.direction === f.dir) && (f.closed ? true : !s.closed) && (!q || s.sym.includes(q) || meta(s.sym).name.toUpperCase().includes(q)));
    list.sort((a, b) => b.evidenceScore - a.evidenceScore || b.barT - a.barT);
    const total = list.length; list = list.slice(0, 40);
    el.innerHTML = `<h1>AI Trade Signals</h1><p class="sub">Rule-based (no LLM): each signal lists the measurable evidence behind it. Entries are triggers, not predictions. No guarantee of profit.</p>
    <div class="card row end" style="margin-bottom:14px">
      <label class="f">Capital ₹<input type="number" id="cap" value="${S.settings.capital}" min="1000" step="1000" style="width:120px"></label>
      <label class="f">Risk per trade %<input type="number" id="rsk" value="${S.settings.riskPct}" min="0.1" max="10" step="0.1" style="width:90px"></label>
      <label class="f">Timeframe<select id="ftf"><option value="all">All</option><option value="D" ${f.tf === 'D' ? 'selected' : ''}>Daily</option><option value="15m" ${f.tf === '15m' ? 'selected' : ''}>15-min</option></select></label>
      <label class="f">Direction<select id="fdir"><option value="all">All</option><option ${f.dir === 'BUY' ? 'selected' : ''}>BUY</option><option ${f.dir === 'SELL' ? 'selected' : ''}>SELL</option></select></label>
      <label class="f" style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="fcl" ${f.closed ? 'checked' : ''}> show closed/expired</label>
      <label class="f">Search<input id="fq" value="${esc(f.q || '')}" placeholder="symbol / company" style="width:150px"></label>
      <span class="muted tiny">showing top ${list.length} of ${total} by evidence · expired signals are removed automatically</span></div>
    <div class="grid g2">${list.length ? list.map(signalCard).join('') : '<div class="card muted">No signals match. That is normal — the engine only fires when enough independent evidence lines up.</div>'}</div>`;
    const sync = () => { S.settings.capital = Math.max(1000, +$('#cap', el).value || 100000); S.settings.riskPct = Math.min(10, Math.max(0.1, +$('#rsk', el).value || 1)); saveSettings(); S.sigFilter = { tf: $('#ftf', el).value, dir: $('#fdir', el).value, closed: $('#fcl', el).checked, q: $('#fq', el).value.trim() }; signals.render(el); };
    ['cap', 'rsk', 'ftf', 'fdir', 'fcl', 'fq'].forEach((id) => $('#' + id, el).addEventListener('change', sync));
    bindSignalActions(el);
  },
};

const SCAN = {
  bull: { name: 'Top bullish', note: 'Weighted evidence score ≥ +1, ranked by score.', pick: (m) => m.score > 0, sort: (a, b) => b.score - a.score },
  bear: { name: 'Top bearish', note: 'Weighted evidence score ≤ −1, ranked by |score|.', pick: (m) => m.score < 0, sort: (a, b) => a.score - b.score },
  brk: { name: 'Breakouts', note: 'Close above prior 20-bar high with volume ≥ 1.2× its 20-bar average.', pick: (m) => m.breakout, sort: (a, b) => b.vol - a.vol },
  brd: { name: 'Breakdowns', note: 'Close below prior 20-bar low with volume ≥ 1.2×.', pick: (m) => m.breakdown, sort: (a, b) => b.vol - a.vol },
  vol: { name: 'High volume', note: 'Latest bar volume ÷ 20-bar average ≥ 1.5.', pick: (m) => m.vol >= 1.5, sort: (a, b) => b.vol - a.vol },
  mom: { name: 'Momentum', note: '10-bar rate of change, ranked by |ROC| with RSI 55–75 (up) or 25–45 (down).', pick: (m) => (m.roc > 0 && m.rsi > 55 && m.rsi < 75) || (m.roc < 0 && m.rsi < 45 && m.rsi > 25), sort: (a, b) => Math.abs(b.roc) - Math.abs(a.roc) },
  rev: { name: 'Reversals', note: 'RSI ≤ 35 / ≥ 65 AND a liquidity sweep or CHoCH in the last 5 bars in the reversal direction.', pick: (m) => m.revBull || m.revBear, sort: (a, b) => Math.abs(b.rsi - 50) - Math.abs(a.rsi - 50) },
};
export const scanner = {
  live: true, title: 'Live Market Scanner',
  render(el) {
    if (!symbols().length) { el.innerHTML = `<h1>Market Scanner</h1>${noData()}`; return; }
    const st = S.scanUI || (S.scanUI = { cat: 'bull', tf: 'D' });
    const all = scanRows(st.tf);
    const cat = SCAN[st.cat]; const rows = all.filter(cat.pick).sort(cat.sort).slice(0, 25);
    el.innerHTML = `<h1>Market Scanner</h1><p class="sub">${all.length} companies scanned on ${st.tf === 'D' ? 'daily bars' : '15-min bars (intraday opportunities)'}. Rankings use only the transparent criteria shown below.</p>
    <div class="tabs">${Object.entries(SCAN).map(([k, v]) => `<button class="${k === st.cat ? 'on' : ''}" data-cat="${k}">${v.name}</button>`).join('')}<span style="flex:1"></span><select id="stf"><option value="D" ${st.tf === 'D' ? 'selected' : ''}>Daily</option><option value="15m" ${st.tf === '15m' ? 'selected' : ''}>15-min / intraday</option></select></div>
    <div class="notice info" style="margin-bottom:12px"><b>${cat.name}:</b> ${cat.note}</div>
    <div class="card scroll"><table><thead><tr><th>Symbol</th><th class="r">Last</th><th class="r">Chg</th><th class="r">Vol ×avg</th><th class="r">RSI</th><th class="r">ROC10</th><th>Structure</th><th>Evidence</th><th>Data</th></tr></thead><tbody>
    ${rows.map((m) => `<tr class="click" data-sym="${esc(m.sym)}"><td><b>${esc(shortSym(m.sym))}</b> <span class="muted tiny">${esc(meta(m.sym).exchange)}</span></td><td class="r mono">${num(m.ltp)}</td><td class="r ${cls(m.chg)}">${pct(m.chg)}</td><td class="r">${num(m.vol, 2)}×</td><td class="r">${num(m.rsi, 0)}</td><td class="r ${cls(m.roc)}">${pct(m.roc, 1)}</td><td>${m.trend > 0 ? '<span class="up">Bullish</span>' : m.trend < 0 ? '<span class="dn">Bearish</span>' : '<span class="muted">Undefined</span>'}</td><td>${m.dir ? `<span class="badge ${m.dir}">${m.dir}</span> ` : ''}${m.evidence}%</td><td>${freshChip(fresh(m.sym, st.tf))}</td></tr>`).join('') || `<tr><td colspan="9" class="muted">Nothing meets this criterion on the latest bar.</td></tr>`}</tbody></table></div>`;
    $$('button[data-cat]', el).forEach((b) => b.addEventListener('click', () => { st.cat = b.dataset.cat; scanner.render(el); }));
    $('#stf', el).addEventListener('change', (e) => { st.tf = e.target.value; scanner.render(el); });
    $$('tr[data-sym]', el).forEach((r) => r.addEventListener('click', () => go('charts', { sym: r.dataset.sym, tf: st.tf })));
  },
};

export function chartData(sym, tf, follow = false) {
  const x = ctx(sym, tf); if (!x) return null;
  const i = x.c.length - 1, st = stateAt(x.res, i);
  const sig = S.signals.filter((s) => s.sym === sym && s.tf === tf && !s.closed).sort((a, b) => b.barT - a.barT)[0];
  const levels = [], markers = [];
  if (sig) {
    const idx = x.c.findIndex((c) => c.t === sig.barT);
    levels.push({ price: sig.entry, label: 'ENTRY', color: '#e8edf3', range: true }, { price: sig.stop, label: 'SL', color: '#ef4444', range: true });
    sig.targets.forEach((t, k) => levels.push({ price: t, label: `T${k + 1}`, color: '#22c55e', range: k === 0 }));
    if (idx >= 0) markers.push({ i: idx, price: sig.direction === 'BUY' ? x.c[idx].l : x.c[idx].h, up: sig.direction === 'BUY', color: sig.direction === 'BUY' ? '#22c55e' : '#ef4444', label: sig.direction });
  }
  return { candles: x.c, res: x.res, ind: x.ind, intraday: tf !== 'D', range: dealingRange(st), sr: supportResistance(x.res, i), levels, markers, st, sig, follow };
}

function chartPanel(el, mode) {
  if (!symbols().length) { el.innerHTML = `<h1>${mode === 'ob' ? 'Order Block Intelligence' : 'Advanced Charts'}</h1>${noData()}`; return; }
  const sel = S.sel; if (!sel.sym || !symbols().includes(sel.sym)) sel.sym = (S.scan.D[0]?.sym && symbols().includes(S.scan.D[0].sym) ? topFirst() : symbols().sort()[0]);
  if (!hasTf(sel.sym, sel.tf)) sel.tf = hasTf(sel.sym, 'D') ? 'D' : '15m';
  if (needData(el, [[sel.sym, sel.tf]], () => chartPanel(el, mode))) return;
  const d = chartData(sel.sym, sel.tf);
  const toggles = [['ob', 'Order blocks'], ['fvg', 'FVG'], ['structure', 'BOS/CHoCH'], ['sweeps', 'Liquidity sweeps'], ['pd', 'Premium/Discount'], ['sr', 'Support/Resistance'], ['ema', 'EMA 20/50'], ['vwap', 'VWAP'], ['vol', 'Volume'], ['mitigated', 'Show mitigated/filled']];
  el.innerHTML = `<h1>${mode === 'ob' ? 'Order Block Intelligence' : 'Advanced Charts'}</h1><p class="sub">Scroll to zoom, drag to pan. SMC labels are heuristics and can be wrong. ${d ? freshChip(fresh(sel.sym, sel.tf)) : ''}</p>
  <div class="card row end" style="margin-bottom:12px"><label class="f">Symbol${symSelect('csym', sel.sym)}</label><label class="f">Timeframe${tfSelect('ctf', sel.tf)}</label>
    <div class="row">${toggles.map(([k, n]) => `<label class="tiny"><input type="checkbox" data-ov="${k}"> ${n}</label>`).join('')}</div></div>
  ${d ? `<div class="chartbox"><canvas id="cv"></canvas><div class="tip" id="tip"></div></div>` : '<div class="card muted">Not enough bars for this symbol/timeframe (need 60+).</div>'}
  <div id="obinfo"></div>`;
  $('#csym', el).addEventListener('change', (e) => { const v = pickSym(e.target.value); if (v) { sel.sym = v; chartPanel(el, mode); } });
  $('#ctf', el).addEventListener('change', (e) => { sel.tf = e.target.value; chartPanel(el, mode); });
  if (!d) return;
  const ch = new Chart($('#cv', el), $('#tip', el));
  if (mode === 'ob') Object.assign(ch.ov, { ema: false, vwap: false });
  $$('input[data-ov]', el).forEach((cb) => { cb.checked = !!ch.ov[cb.dataset.ov]; cb.addEventListener('change', () => { ch.ov[cb.dataset.ov] = cb.checked; ch.draw(); }); });
  ch.setData(d);
  if (mode === 'ob') {
    const last = d.candles[d.candles.length - 1].c; const st = d.st;
    const dist = (o) => (((o.top + o.bottom) / 2 - last) / last) * 100;
    $('#obinfo', el).innerHTML = `<div class="grid g3" style="margin-top:14px">
      <div class="card"><h3>Market structure</h3><div class="metric ${st.trend > 0 ? 'up' : st.trend < 0 ? 'dn' : ''}">${st.trend > 0 ? 'Bullish' : st.trend < 0 ? 'Bearish' : 'Undefined'}</div>
        <div class="tiny muted">Dealing range ${d.range ? `${num(d.range.lo)} – ${num(d.range.hi)} (EQ ${num(d.range.eq)})` : '—'}<br>Price is in ${d.range ? (last > d.range.eq ? '<b class="dn">PREMIUM</b> (favours sells)' : '<b class="up">DISCOUNT</b> (favours buys)') : '—'}</div>
        <h3 style="margin-top:12px">Support / resistance</h3>${d.sr.map((l) => `<div class="tiny mono">${num(l.price)} <span class="muted">×${l.touches} touches · ${l.price > last ? 'resistance' : 'support'}</span></div>`).join('') || '<div class="tiny muted">None clustered</div>'}</div>
      <div class="card scroll"><h3>Active order blocks (unmitigated)</h3><table><thead><tr><th>Type</th><th class="r">Zone</th><th class="r">Dist</th></tr></thead><tbody>${st.obs.slice(-8).reverse().map((o) => `<tr><td class="${o.dir === 'bull' ? 'up' : 'dn'}">${o.dir === 'bull' ? 'Bullish (demand)' : 'Bearish (supply)'}</td><td class="r mono">${num(o.bottom)}–${num(o.top)}</td><td class="r">${pct(dist(o), 1)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">None</td></tr>'}</tbody></table>
        <h3 style="margin-top:12px">Unfilled FVGs</h3><table><tbody>${st.fvgs.slice(-5).reverse().map((f) => `<tr><td class="${f.dir === 'bull' ? 'up' : 'dn'}">${f.dir === 'bull' ? 'Bullish' : 'Bearish'}</td><td class="r mono">${num(f.bottom)}–${num(f.top)}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</tbody></table></div>
      <div class="card scroll"><h3>Recent structure events</h3><table><tbody>${st.events.slice(-8).reverse().map((e) => `<tr><td class="${e.dir === 'bull' ? 'up' : 'dn'}"><b>${e.kind}</b> ${e.dir}</td><td class="r mono">${num(e.level)}</td><td class="r muted tiny">${fmtT(d.candles[e.at].t, d.intraday)}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</tbody></table>
        <h3 style="margin-top:12px">Liquidity sweeps</h3><table><tbody>${st.sweeps.slice(-5).reverse().map((e) => `<tr><td class="${e.dir === 'bull' ? 'up' : 'dn'}">${e.dir === 'bull' ? 'Sell-side swept' : 'Buy-side swept'}</td><td class="r mono">${num(e.level)}</td><td class="r muted tiny">${fmtT(d.candles[e.at].t, d.intraday)}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</tbody></table></div></div>`;
  }
}
const topFirst = () => { const t = Object.values(S.index).sort((a, b) => b.turn - a.turn)[0]; return t ? t.s : symbols().sort()[0]; };
export const charts = { title: 'Advanced Charts', render: (el) => chartPanel(el, 'chart') };
export const orderblocks = { title: 'Order Block Intelligence', render: (el) => chartPanel(el, 'ob') };
