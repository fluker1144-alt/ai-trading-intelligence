import { $, $$, esc, num, pct, cls, inr, ist, ago, chip, freshChip, symSelect, noData, download, csvCell, S, symbols, meta, shortSym, candles, fresh, go } from './ui.js';
import { reload, addImported, journalAdd, journalSave, saveSettings, enableNotifications, datasetFresh } from './state.js';
import { parseCSV, safeUrl, lsSet } from './store.js';
import { tradePlan, sideCharges, DEFAULT_COSTS } from './costs.js';
import { sentiment, aggregate } from './news.js';

const badge = (q) => `<span class="${q.score > 0 ? 'up' : q.score < 0 ? 'dn' : 'muted'}">${q.label}</span>`;
const newsRow = (n) => { const q = sentiment(n.title); return `<div class="ev" style="grid-template-columns:1fr auto"><span>${badge(q)} ${q.important ? '<span class="pill amber">important</span>' : ''} <a href="${esc(safeUrl(n.link))}" target="_blank" rel="noopener noreferrer" style="color:#a8d0ff">${esc(n.title)}</a><div class="tiny muted">${esc(n.source || 'source n/a')} ${n.symbol && n.symbol !== 'MARKET' ? '· ' + esc(shortSym(n.symbol)) : ''}</div></span><span class="tiny muted">${n.t ? ago(n.t) : ''}</span></div>`; };

export const news = {
  live: true, title: 'Market News',
  render(el) {
    const st = S.newsTab || (S.newsTab = 'market');
    const mk = S.news.filter((n) => n.symbol === 'MARKET').sort((a, b) => (b.t || 0) - (a.t || 0)), co = S.news.filter((n) => n.symbol !== 'MARKET').sort((a, b) => (b.t || 0) - (a.t || 0));
    const ag = aggregate(mk);
    const stale = S.newsGen && Date.now() - S.newsGen > 6 * 3600000;
    el.innerHTML = `<h1>Market News</h1><p class="sub">Headlines from Google News RSS and corporate announcements from BSE (public APIs). Sentiment is a transparent keyword count — a rough guide only. ${S.newsGen ? 'News fetched ' + ago(S.newsGen) + '.' : ''}</p>
    ${!S.news.length && !S.ann.length ? `<div class="notice">No news available. ${S.m?.status === 'empty' ? 'Run the data workflow first.' : 'The news provider returned nothing on the last run — see System Health for the error. Nothing is substituted.'}</div>` : ''}
    ${stale ? '<div class="notice bad" style="margin-bottom:10px">News is more than 6 hours old — the provider may be failing. Check System Health.</div>' : ''}
    <div class="tabs">${[['market', 'Market'], ['company', 'Company'], ['ann', 'Announcements (BSE)']].map(([k, n]) => `<button data-t="${k}" class="${k === st ? 'on' : ''}">${n}</button>`).join('')}</div>
    ${st === 'market' ? `<div class="card"><div class="row between"><h3>Market headlines</h3><div class="tiny">${ag.n ? `Sentiment: <span class="up">${ag.pos} positive</span> · <span class="dn">${ag.neg} negative</span> · ${ag.neu} neutral` : ''}</div></div>${mk.map(newsRow).join('') || '<div class="muted">No market headlines.</div>'}</div>` : ''}
    ${st === 'company' ? `<div class="card"><h3>Company headlines</h3>${co.slice(0, 80).map(newsRow).join('') || '<div class="muted">No company headlines.</div>'}</div>` : ''}
    ${st === 'ann' ? `<div class="card"><h3>Corporate announcements (last 3 days)</h3>${S.ann.map((a) => `<div class="ev"><span><b>${esc(a.company)}</b> <span class="muted tiny">(${esc(a.code)})</span><div>${a.link ? `<a href="${esc(safeUrl(a.link))}" target="_blank" rel="noopener noreferrer" style="color:#a8d0ff">${esc(a.subject)}</a>` : esc(a.subject)}</div></span><span class="tiny muted">${a.t ? ago(a.t) : ''}</span></div>`).join('') || '<div class="muted">No announcements available (the BSE endpoint may block automated access — see System Health).</div>'}</div>` : ''}`;
    $$('button[data-t]', el).forEach((b) => b.addEventListener('click', () => { S.newsTab = b.dataset.t; news.render(el); }));
  },
};

export const calc = {
  title: 'Profit Calculator',
  render(el) {
    const pre = S.calcPrefill; S.calcPrefill = null;
    const v = S.calcVals = pre ? { name: shortSym(pre.sym), dir: pre.direction, entry: pre.entry, stop: pre.stop, t1: pre.targets[0], t2: pre.targets[1], t3: pre.targets[2], example: false } : S.calcVals || { name: 'XYZ', dir: 'BUY', entry: 1000, stop: 980, t1: 1030, t2: 1050, t3: '', example: true };
    const field = (id, l, val, w = 100) => `<label class="f">${l}<input id="${id}" value="${esc(val)}" style="width:${w}px"></label>`;
    el.innerHTML = `<h1>Profit Calculator</h1><p class="sub">Every figure is an <b>estimate</b> using approximate Indian intraday equity charges. Not a guarantee of profit; check your broker's actual charges.</p>
    ${v.example ? '<div class="notice info" style="margin-bottom:12px">These are example inputs (a hypothetical “XYZ”), not a real stock or a signal. Change them or open a real signal from AI Trade Signals.</div>' : ''}
    <div class="card row end">${field('cn', 'Stock', v.name, 90)}<label class="f">Direction<select id="cd"><option ${v.dir === 'BUY' ? 'selected' : ''}>BUY</option><option ${v.dir === 'SELL' ? 'selected' : ''}>SELL</option></select></label>${field('ce', 'Entry ₹', v.entry)}${field('cs', 'Stop-loss ₹', v.stop)}${field('c1', 'Target 1 ₹', v.t1)}${field('c2', 'Target 2 ₹', v.t2)}${field('c3', 'Target 3 ₹ (opt.)', v.t3)}
      ${field('ccap', 'Capital ₹', S.settings.capital, 110)}${field('crk', 'Risk %', S.settings.riskPct, 70)}${field('clv', 'Leverage ×', 1, 70)}</div><div id="cout" style="margin-top:14px"></div>`;
    const run = () => {
      const g = (id) => $('#' + id, el).value;
      const entry = +g('ce'), stop = +g('cs'), dir = g('cd'), targets = [g('c1'), g('c2'), g('c3')].filter((x) => x !== '' && +x > 0).map(Number);
      Object.assign(S.calcVals, { name: g('cn'), dir, entry, stop, t1: g('c1'), t2: g('c2'), t3: g('c3'), example: false });
      const bad = !(entry > 0 && stop > 0 && targets.length) || (dir === 'BUY' ? !(stop < entry && targets.every((t) => t > entry)) : !(stop > entry && targets.every((t) => t < entry)));
      if (bad) { $('#cout', el).innerHTML = `<div class="notice bad">Check your levels: for a ${dir}, stop-loss must be ${dir === 'BUY' ? 'below' : 'above'} entry and targets ${dir === 'BUY' ? 'above' : 'below'} entry.</div>`; return; }
      const cap = +g('ccap') || 100000, rp = +g('crk') || 1, lv = +g('clv') || 1;
      S.settings.capital = cap; S.settings.riskPct = rp; saveSettings();
      const p = tradePlan({ dir, entry, stop, targets, capital: cap, riskPct: rp, leverage: lv });
      const q = sideCharges(entry * p.qty, dir === 'BUY' ? 'BUY' : 'SELL'), q2 = sideCharges(targets[0] * p.qty, dir === 'BUY' ? 'SELL' : 'BUY');
      $('#cout', el).innerHTML = `<div class="grid g4"><div class="card"><div class="muted tiny">POSITION SIZE</div><div class="metric">${p.qty} sh</div><div class="tiny muted">limited by ${p.limitedBy}; deploys ${inr(p.capitalUsed)}</div></div>
        <div class="card"><div class="muted tiny">RISK IF STOPPED (est.)</div><div class="metric dn">${inr(p.lossNet)}</div><div class="tiny muted">${inr(p.risk)} price risk + ${inr(p.lossCost, 2)} charges · ${p.riskPct.toFixed(2)}% of capital</div></div>
        <div class="card"><div class="muted tiny">RISK PER SHARE</div><div class="metric mono">${num(p.rps)}</div><div class="tiny muted">${num(p.rps / entry * 100)}% of entry</div></div>
        <div class="card"><div class="muted tiny">BEST CASE (T${targets.length}, est. net)</div><div class="metric up">${inr(p.rows[p.rows.length - 1].net)}</div><div class="tiny muted">not guaranteed</div></div></div>
      <div class="card scroll" style="margin-top:14px"><h3>Estimated outcome by target</h3><table><thead><tr><th>Level</th><th class="r">Price</th><th class="r">% move</th><th class="r">R:R</th><th class="r">Gross</th><th class="r">Charges</th><th class="r">Net after charges</th></tr></thead><tbody>
        ${p.rows.map((r) => `<tr><td>${r.label}</td><td class="r mono">${num(r.price)}</td><td class="r">${pct(r.pct)}</td><td class="r">1:${r.rr.toFixed(2)}</td><td class="r ${cls(r.gross)}">${inr(r.gross)}</td><td class="r muted">${inr(r.cost, 2)}</td><td class="r ${cls(r.net)}">${inr(r.net)}</td></tr>`).join('')}
        <tr><td>Stop-loss</td><td class="r mono">${num(stop)}</td><td class="r dn">-${num(Math.abs(entry - stop) / entry * 100)}%</td><td class="r">—</td><td class="r dn">${inr(-p.risk)}</td><td class="r muted">${inr(p.lossCost, 2)}</td><td class="r dn">${inr(-p.lossNet)}</td></tr></tbody></table></div>
      <div class="card" style="margin-top:14px"><h3>Charge breakdown (entry + exit at Target 1)</h3><div class="tiny mono">Brokerage ${inr(q.brokerage + q2.brokerage, 2)} · STT ${inr(q.stt + q2.stt, 2)} · Exchange ${inr(q.exch + q2.exch, 2)} · SEBI ${inr(q.sebi + q2.sebi, 2)} · Stamp ${inr(q.stamp + q2.stamp, 2)} · GST ${inr(q.gst + q2.gst, 2)}</div>
        <div class="tiny muted" style="margin-top:6px">Assumed rates: brokerage min(₹${DEFAULT_COSTS.brokerageFlat}, ${DEFAULT_COSTS.brokeragePct}%) per order, STT ${DEFAULT_COSTS.sttSellPct}% on sell, exchange ${DEFAULT_COSTS.exchangePct}%, SEBI ${DEFAULT_COSTS.sebiPct}%, stamp ${DEFAULT_COSTS.stampBuyPct}% on buy, GST ${DEFAULT_COSTS.gstPct}% on brokerage+fees. Rates change — verify with your broker. Taxes on profits are not included.</div></div>`;
    };
    $$('input,select', el).forEach((i) => i.addEventListener('input', run)); run();
  },
};

export const journal = {
  live: false, title: 'Trading Journal',
  render(el) {
    const j = S.journal, wins = j.filter((x) => x.net > 0).length, tot = j.filter((x) => Number.isFinite(x.net)).length, net = j.reduce((s, x) => s + (Number.isFinite(x.net) ? x.net : 0), 0);
    el.innerHTML = `<h1>Trading Journal</h1><p class="sub">Stored only in this browser (localStorage). Export CSV to keep a backup. Practice trades from the Time Machine are added automatically.</p>
    <div class="grid g3" style="margin-bottom:14px"><div class="card"><div class="muted tiny">ENTRIES</div><div class="metric">${j.length}</div></div><div class="card"><div class="muted tiny">WIN RATE (with P&L)</div><div class="metric">${tot ? (wins / tot * 100).toFixed(0) + '%' : '—'}</div></div><div class="card"><div class="muted tiny">NET P&L</div><div class="metric ${cls(net)}">${inr(net)}</div></div></div>
    <div class="card row end" style="margin-bottom:14px"><label class="f">Symbol<input id="jsym" style="width:100px"></label><label class="f">Direction<select id="jdir"><option>BUY</option><option>SELL</option></select></label><label class="f">Entry<input id="jen" type="number" step="0.05" style="width:90px"></label><label class="f">Exit<input id="jex" type="number" step="0.05" style="width:90px"></label><label class="f">Qty<input id="jq" type="number" style="width:80px"></label><label class="f" style="flex:1;min-width:180px">Notes / lesson<input id="jn"></label><button class="pri" id="jadd">Add entry</button><button id="jcsv">Export CSV</button></div>
    <div class="card scroll"><table><thead><tr><th>When</th><th>Source</th><th>Symbol</th><th>Dir</th><th class="r">Entry</th><th class="r">Exit</th><th class="r">Qty</th><th class="r">Net P&L</th><th>Notes</th><th></th></tr></thead><tbody>${j.map((x) => `<tr><td>${ist(x.at)}</td><td class="muted tiny">${esc(x.source || 'manual')}</td><td>${esc(shortSym(x.sym || ''))}</td><td>${x.dir ? `<span class="badge ${esc(x.dir)}">${esc(x.dir)}</span>` : ''}</td><td class="r mono">${num(x.entry)}</td><td class="r mono">${num(x.exit)}</td><td class="r">${x.qty ?? '—'}</td><td class="r ${cls(x.net)}">${Number.isFinite(x.net) ? inr(x.net) : '—'}</td><td class="tiny">${esc(x.note)}</td><td><button data-del="${x.id}">✕</button></td></tr>`).join('') || '<tr><td colspan="10" class="muted">No entries yet.</td></tr>'}</tbody></table></div>`;
    $('#jadd', el).addEventListener('click', () => {
      const g = (i) => $('#' + i, el).value; const entry = +g('jen'), exit = g('jex') === '' ? null : +g('jex'), qty = +g('jq') || null, dir = g('jdir');
      const net = exit != null && entry && qty ? (exit - entry) * qty * (dir === 'BUY' ? 1 : -1) : null;
      journalAdd({ source: 'manual', sym: g('jsym').toUpperCase(), dir, entry: entry || null, exit, qty, net, note: g('jn') }); journal.render(el);
    });
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => { S.journal = S.journal.filter((x) => String(x.id) !== b.dataset.del); journalSave(); journal.render(el); }));
    $('#jcsv', el).addEventListener('click', () => download('time-machine-journal.csv', ['when,source,symbol,direction,entry,exit,qty,net_pnl,notes', ...S.journal.map((x) => [ist(x.at), x.source, x.sym, x.dir, x.entry, x.exit, x.qty, x.net, x.note].map(csvCell).join(','))].join('\n')));
  },
};

export const health = {
  live: true, title: 'System Health',
  render(el) {
    const m = S.m || {}; const prov = m.providers || [];
    const df = datasetFresh(), ix = Object.values(S.index), u = m.universe || {};
    const staleSyms = ix.filter((e) => e.dT && Date.now() - e.dT > 4 * 86400000).length;
    const dsRows = `<tr><td>Daily candles (all NSE EQ companies)</td><td class="r">${ix.length}${u.requested ? ` / ${u.requested}` : ''}</td><td class="r">${staleSyms ? `<span class="amber">${staleSyms}</span>` : 0}</td><td>${ix.length ? chip(df.D.label, df.D.level) : chip('NO DATA', 'bad')}</td><td>${df.maxD ? ist(df.maxD) : '—'}</td></tr>
      <tr><td>Intraday 15-min (most-liquid names)</td><td class="r">${ix.filter((e) => e.iT).length}</td><td class="r">—</td><td>${df.maxI ? chip(df.I.label, df.I.level) : chip('NO DATA', 'bad')}</td><td>${df.maxI ? ist(df.maxI) : '—'}</td></tr>`;
    const imp = [...Object.keys(S.imp.D).map((k) => `${shortSym(k)} (D)`), ...Object.keys(S.imp['15m']).map((k) => `${shortSym(k)} (15m)`)];
    el.innerHTML = `<h1>System Health</h1><p class="sub">Provider status, data freshness and validation. If a provider fails the app keeps the last good data, flags it, and shows the error — it never fills gaps with invented numbers.</p>
    <div class="grid g4" style="margin-bottom:14px"><div class="card"><div class="muted tiny">OVERALL</div><div class="metric ${m.status === 'ok' ? 'up' : m.status === 'empty' ? 'amber' : 'dn'}">${esc((m.status || 'unknown').toUpperCase())}</div></div>
      <div class="card"><div class="muted tiny">LAST DATA RUN</div><div class="metric" style="font-size:17px">${m.generatedAt ? ist(m.generatedAt) : 'never'}</div><div class="tiny muted">${m.generatedAt ? ago(m.generatedAt) : 'run the workflow'}</div></div>
      <div class="card"><div class="muted tiny">APP LAST CHECKED DATA</div><div class="metric" style="font-size:17px">${S.lastLoad ? ago(S.lastLoad) : '—'}</div><div class="tiny muted">auto-checks every 5 min</div></div>
      <div class="card"><div class="muted tiny">APP VERSION</div><div class="metric" style="font-size:17px">${esc(S.version || '—')}</div><div class="tiny muted">${S.updateReady ? '<span class="amber">new version available</span>' : 'up to date'}</div></div></div>
    <div class="card scroll"><h3>Data providers</h3><table><thead><tr><th>Provider</th><th>Status</th><th class="r">OK / total</th><th>Last success</th><th>Errors</th></tr></thead><tbody>${prov.map((p) => `<tr><td>${esc(p.name)}</td><td>${chip(p.ok ? 'OK' : p.optional ? 'UNAVAILABLE' : 'FAILED', p.ok ? 'ok' : p.optional ? 'warn' : 'bad')}</td><td class="r">${p.okCount}/${p.total}</td><td>${p.lastSuccess ? ist(p.lastSuccess) : 'never'}</td><td class="tiny dn">${(p.errors || []).slice(0, 3).map((e) => esc((e.symbol || e.query || '') + ' ' + e.error)).join('<br>')}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${esc(m.notes || 'No provider runs recorded yet.')}</td></tr>`}</tbody></table></div>
    <div class="card scroll" style="margin-top:14px"><h3>Datasets (served by the data pipeline)</h3><table><thead><tr><th>Dataset</th><th class="r">Symbols</th><th class="r">Suspended / not trading (>4 d old)</th><th>Freshness</th><th>Newest candle</th></tr></thead><tbody>${dsRows}</tbody></table>
      <div class="tiny muted" style="margin-top:6px">Universe source: ${esc(u.source || '—')} · Price files opened this session: ${S.cd.size} · Rows dropped by validation: <b>${S.dropped}</b> · Imported CSV series: ${imp.length ? esc(imp.join(', ')) : 'none'} · Load errors: ${S.loadErrors.length ? `<span class="dn">${esc(S.loadErrors.join('; '))}</span>` : 'none'}</div></div>
    <div class="grid g2" style="margin-top:14px"><div class="card"><h3>Import your own OHLCV CSV</h3><p class="tiny muted">Columns: date/time, open, high, low, close, volume. Times without a timezone are treated as IST. Imported data is labelled USER and kept in memory for this session only.</p>
      <div class="row end"><label class="f">Symbol<input id="isym" value="MYDATA" style="width:110px"></label><label class="f">Timeframe<select id="itf"><option value="D">Daily</option><option value="15m">15-min</option></select></label><input type="file" id="ifile" accept=".csv,.txt,.tsv"></div><div id="imsg" class="tiny" style="margin-top:8px"></div></div>
      <div class="card"><h3>Alerts & refresh</h3><div class="row"><button id="bn">${S.settings.notif ? '🔔 Browser notifications ON' : 'Enable browser notifications'}</button><label class="tiny"><input type="checkbox" id="snd" ${S.settings.sound ? 'checked' : ''}> Sound alerts</label><button id="rf" class="pri">Check for new data now</button></div>
      <div class="tiny muted" style="margin-top:8px">Alerts fire for new BUY/SELL signals, entry triggers, stop-loss, targets, breakouts, liquidity sweeps and important news. They are computed in this browser from the latest data — the page must be open (browser alerts do not run in the background).</div>
      <h3 style="margin-top:12px">Engine tests</h3><div class="tiny muted">Unit tests (no-look-ahead, signals, costs, backtest, lifecycle, parsers) run in GitHub Actions on every push and before every data refresh: <code>npm test</code>.</div></div></div>`;
    $('#ifile', el).addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return; const r = parseCSV(await f.text()), tf = $('#itf', el).value, sym = ($('#isym', el).value || 'MYDATA').toUpperCase().replace(/[^A-Z0-9.&-]/g, '');
      if (r.error || r.candles.length < 60) { $('#imsg', el).innerHTML = `<span class="dn">${esc(r.error || `Only ${r.candles.length} valid rows — need at least 60.`)}</span>`; return; }
      addImported(sym, tf, r.candles, sym + ' (imported)'); $('#imsg', el).innerHTML = `<span class="up">Imported ${r.candles.length} bars for ${esc(sym)} (${tf}).</span> ${r.dropped ? `<span class="amber">${r.dropped} invalid rows dropped.</span>` : ''}`;
    });
    $('#bn', el).addEventListener('click', async () => { const p = await enableNotifications(); $('#bn', el).textContent = p === 'granted' ? '🔔 Browser notifications ON' : `Notifications: ${p}`; });
    $('#snd', el).addEventListener('change', (e) => { S.settings.sound = e.target.checked; saveSettings(); });
    $('#rf', el).addEventListener('click', async () => { $('#rf', el).textContent = 'Checking…'; await reload(); });
  },
};
