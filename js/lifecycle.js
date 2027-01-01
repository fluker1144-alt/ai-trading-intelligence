import { dayKey, IST } from './indicators.js';

// Deterministic signal lifecycle derived from candles AFTER the signal bar (conservative: stop first).
export function advance(sig, candles) {
  const events = [];
  let status = 'pending', reached = 0, trigAt = null;
  const buy = sig.direction === 'BUY';
  const after = candles.filter((x) => x.t > sig.barT);
  for (let k = 0; k < after.length; k++) {
    const x = after[k];
    if (status === 'pending') {
      const hit = buy ? x.h >= sig.entry : x.l <= sig.entry;
      if (!hit) { if (k + 1 >= sig.validBars) { status = 'expired'; events.push({ type: 'expired', t: x.t }); break; } continue; }
      status = 'active'; trigAt = x.t; events.push({ type: 'entry', t: x.t, price: sig.entry });
    } else if (status === 'active' || status.startsWith('t')) {
      // fall through to exit checks below
    }
    if (status === 'active' || status === 't1' || status === 't2') {
      const stopHit = buy ? x.l <= sig.stop : x.h >= sig.stop;
      if (stopHit) { status = 'stopped'; events.push({ type: 'stop', t: x.t, price: sig.stop, afterTarget: reached }); break; }
      for (let q = reached; q < sig.targets.length; q++) {
        const th = buy ? x.h >= sig.targets[q] : x.l <= sig.targets[q];
        if (th) { reached = q + 1; events.push({ type: `target${q + 1}`, t: x.t, price: sig.targets[q] }); } else break;
      }
      if (reached) status = `t${reached}`;
      if (reached === sig.targets.length) break;
    }
  }
  return { ...sig, status, reached, triggeredAt: trigAt, events, closed: ['stopped', 'expired', 't3'].includes(status) };
}

// Merge freshly generated signals into stored ones. Duplicates (same id) are never re-added.
export function upsert(stored, incoming) {
  const map = new Map(stored.map((s) => [s.id, s]));
  const added = [];
  for (const s of incoming) if (!map.has(s.id)) { map.set(s.id, s); added.push(s); }
  return { list: [...map.values()], added };
}

// At most ONE open signal per symbol+timeframe+direction: later bars that re-fire the same idea are dropped.
export function dedupeOpen(stored, incoming) {
  const key = (s) => `${s.sym}|${s.tf}|${s.direction}`;
  const open = new Set(stored.filter((s) => !s.closed).map(key));
  const known = new Set(stored.map((s) => s.id));
  const out = [];
  for (const s of [...incoming].sort((a, b) => a.barT - b.barT)) {
    if (known.has(s.id)) { out.push(s); continue; }
    if (open.has(key(s))) continue;
    open.add(key(s)); out.push(s);
  }
  return out;
}

export function prune(list, maxAgeMs = 14 * 86400000, now = Date.now()) {
  return list.filter((s) => !(s.closed && now - s.generatedAt > maxAgeMs));
}

// ---- data freshness (never label anything LIVE) ----
export function marketOpenIST(now = Date.now()) {
  const d = new Date(now + IST);
  const dow = d.getUTCDay(); const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return dow >= 1 && dow <= 5 && m >= 555 && m <= 930; // 09:15–15:30 IST
}
export function freshness(lastT, interval, now = Date.now()) {
  if (!lastT) return { label: 'NO DATA', level: 'bad', ageMin: null };
  const ageMin = (now - lastT) / 60000;
  if (interval === 'D') {
    const days = ageMin / 1440;
    return days <= 4 ? { label: 'END-OF-DAY', level: 'ok', ageMin } : { label: 'STALE', level: 'bad', ageMin };
  }
  if (ageMin <= 40) return { label: 'DELAYED (~15 min, unofficial)', level: 'ok', ageMin };
  if (!marketOpenIST(now) && ageMin <= 4 * 1440) return { label: 'LAST SESSION (market closed)', level: 'ok', ageMin };
  return { label: 'STALE', level: 'bad', ageMin };
}
export { dayKey };
