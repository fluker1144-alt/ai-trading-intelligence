import { validateCandles } from './indicators.js';

export const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeUrl = (u) => (/^https:\/\//.test(u || '') ? u : '#');

// ---- CSV import (user's own OHLCV files; Yahoo / NSE bhavcopy-style headers) ----
export function parseCSV(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { candles: [], dropped: 0, error: 'File has no data rows' };
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const head = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const find = (...names) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
  const iT = find('datetime', 'timestamp', 'date', 'time'), iO = find('open'), iH = find('high'), iL = find('low'), iC = find('close'), iV = find('volume', 'vol');
  if ([iT, iO, iH, iL, iC].some((x) => x < 0)) return { candles: [], dropped: 0, error: 'Need columns: date/time, open, high, low, close (volume optional)' };
  const rows = [];
  for (const line of lines.slice(1)) {
    const f = line.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
    let ts = f[iT]; let t;
    if (/^\d{9,13}$/.test(ts)) t = ts.length <= 10 ? +ts * 1000 : +ts;
    else {
      const dm = ts.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(.*)$/);
      if (dm) ts = `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}${dm[4]}`;
      ts = ts.trim().replace(' ', 'T');
      if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) ts += 'T00:00:00';
      if (!/(Z|[+-]\d{2}:?\d{2})$/.test(ts)) ts += '+05:30'; // assume IST when no timezone is given
      t = Date.parse(ts);
    }
    rows.push({ t, o: +f[iO], h: +f[iH], l: +f[iL], c: +f[iC], v: iV >= 0 ? +f[iV] : 0 });
  }
  rows.sort((a, b) => a.t - b.t);
  const v = validateCandles(rows);
  return { candles: v.candles, dropped: v.dropped, reasons: v.reasons };
}

// ---- data loading: static JSON produced by the GitHub Action ----
// Data lives next to the app (gh-pages site) OR, when the app is served from `main` and has no data of its own,
// on the gh-pages branch via raw.githubusercontent.com (public repo, CORS-enabled). ?data=<url> overrides for dev.
let BASE = 'data/', ROOT = '';
export const dataBase = () => BASE;
function guessRaw() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/); const repo = location.pathname.split('/').filter(Boolean)[0];
  return m && repo ? `https://raw.githubusercontent.com/${m[1]}/${repo}/gh-pages/` : null;
}
async function okManifest(url) { try { const r = await fetch(url + 'data/manifest.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null; const j = await r.json(); return j.status && j.status !== 'empty' ? j : null; } catch { return null; } }
export async function initBase() {
  const override = new URLSearchParams(location.search).get('data');
  const cand = [override, '', guessRaw()].filter((x) => x !== null && x !== undefined);
  for (const c of cand) { if (await okManifest(c)) { ROOT = c; BASE = c + 'data/'; return c || 'local'; } }
  ROOT = ''; BASE = 'data/'; return null;
}
export async function getJson(name) {
  const res = await fetch(`${BASE}${name}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}
export async function getVersion() { const r = await fetch(`${ROOT}version.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); }
function toCandles(obj) {
  const out = {};
  for (const [sym, v] of Object.entries(obj?.symbols || {})) {
    const r = validateCandles(v.candles || []);
    if (r.candles.length) out[sym] = { ...v, candles: r.candles };
  }
  return out;
}
// Price history is loaded lazily per symbol (the universe has 2,000+ companies).
export async function loadCandleFile(kind, key, v) {
  const res = await fetch(`${BASE}${kind}/${encodeURIComponent(key)}.json?v=${v || 0}`);
  if (!res.ok) throw new Error(`${kind}/${key}: HTTP ${res.status}`);
  const j = await res.json(); const val = validateCandles(j.candles || []);
  return { candles: val.candles, dropped: val.dropped, fetchedAt: j.fetchedAt };
}

export async function loadAll() {
  const result = { errors: [] };
  await initBase();
  try { result.manifest = await getJson('manifest.json'); } catch (e) { result.manifest = { status: 'error', providers: [] }; result.errors.push(String(e.message)); return result; }
  if (result.manifest.status === 'empty') return result;
  const safe = async (name) => { try { return await getJson(name); } catch (e) { result.errors.push(String(e.message)); return null; } };
  const [ix, sc, sg, ind, n, a] = await Promise.all([safe('index.json'), safe('scan.json'), safe('signals.json'), safe('indices.json'), safe('news.json'), safe('announcements.json')]);
  result.index = ix; result.scan = sc; result.sigs = sg; result.idx = toCandles(ind);
  result.news = n || { items: [] }; result.ann = a || { items: [] };
  return result;
}
