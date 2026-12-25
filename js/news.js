// Transparent keyword-based headline sentiment. A rough heuristic, NOT a prediction and not an LLM.
const POS = ['surge', 'jump', 'rally', 'gain', 'profit', 'beat', 'upgrade', 'record', 'growth', 'order win', 'bags', 'wins', 'strong', 'soars', 'outperform', 'dividend', 'bonus', 'buyback', 'rises', 'higher'];
const NEG = ['fall', 'drop', 'plunge', 'loss', 'miss', 'downgrade', 'fraud', 'probe', 'penalty', 'default', 'slump', 'weak', 'cuts', 'decline', 'crash', 'raid', 'resigns', 'ban', 'lawsuit', 'lower', 'slashes'];
const IMPORTANT = ['results', 'earnings', 'merger', 'acquisition', 'sebi', 'rbi', 'fraud', 'default', 'rating', 'block deal', 'buyback', 'bonus', 'dividend', 'order win', 'probe', 'penalty', 'resigns', 'guidance', 'ipo', 'rate cut', 'rate hike'];

export function sentiment(title) {
  const t = ' ' + String(title).toLowerCase() + ' ';
  const hits = (list) => list.filter((w) => t.includes(w));
  const p = hits(POS), n = hits(NEG), imp = hits(IMPORTANT);
  const score = p.length - n.length;
  return { score, label: score > 0 ? 'Positive' : score < 0 ? 'Negative' : 'Neutral', pos: p, neg: n, important: imp.length > 0, keywords: imp };
}

export function aggregate(items) {
  const s = items.map((i) => sentiment(i.title).score);
  const pos = s.filter((x) => x > 0).length, neg = s.filter((x) => x < 0).length;
  return { n: s.length, pos, neg, neu: s.length - pos - neg, net: s.length ? (pos - neg) / s.length : 0 };
}
