import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYahoo, parseRss } from '../scripts/fetch_data.mjs';

// Parser tests use small hand-made payloads in the providers' documented response shapes (not market data).
test('parseYahoo: converts, validates and drops null/inconsistent rows', () => {
  const j = { chart: { result: [{ meta: { currency: 'INR', exchangeName: 'NSI' }, timestamp: [1, 2, 3, 4], indicators: { quote: [{ open: [10, 10, null, 10], high: [12, 9, null, 12], low: [9, 9, null, 9], close: [11, 10, null, 11], volume: [5, 5, null, 5] }] } }] } };
  const p = parseYahoo(j);
  assert.equal(p.candles.length, 2); // row 2 inconsistent (high<open), row 3 null
  assert.equal(p.candles[0][0], 1000); assert.equal(p.dropped, 1);
});
test('parseYahoo: provider error is surfaced, not swallowed', () => {
  assert.throws(() => parseYahoo({ chart: { result: null, error: { description: 'No data found' } } }), /No data found/);
});
test('parseRss: extracts https items only and decodes entities', () => {
  const xml = '<rss><channel><item><title>A &amp; B <![CDATA[x]]></title><link>https://e.com/1</link><pubDate>Mon, 14 Dec 2026 05:00:00 GMT</pubDate><source url="x">Src</source></item><item><title>bad</title><link>javascript:alert(1)</link></item></channel></rss>';
  const it = parseRss(xml);
  assert.equal(it.length, 1); assert.equal(it[0].title, 'A & B x'); assert.equal(it[0].source, 'Src'); assert.ok(it[0].t > 0);
});
