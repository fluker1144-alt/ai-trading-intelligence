#!/usr/bin/env python3
"""Build full NSE+BSE daily snapshots and a transparent liquid-stock technical scan."""
import json
import math
import time
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlencode, quote
from urllib.error import HTTPError, URLError

BASE = "https://api.tejhq.dev"
LAST_TEJ_CALL = 0.0
HISTORICAL_SCAN_PER_EXCHANGE = 15
SCAN_DAYS = 180


def get_json(url):
    """Fetch JSON with TejHQ's documented keyless rate limit respected."""
    global LAST_TEJ_CALL
    last_error = None
    for attempt in range(2):
        try:
            if url.startswith(BASE):
                wait = 2.1 - (time.monotonic() - LAST_TEJ_CALL)
                if wait > 0:
                    time.sleep(wait)
                LAST_TEJ_CALL = time.monotonic()
            req = Request(url, headers={
                "User-Agent": "IGRIS-Trade-Intelligence/3.0",
                "Accept": "application/json",
            })
            with urlopen(req, timeout=12) as response:
                return json.loads(response.read().decode("utf-8"))
        except HTTPError as exc:
            last_error = exc
            if exc.code == 429 and attempt < 1:
                time.sleep(10.5)
            elif exc.code >= 500 and attempt < 1:
                time.sleep(2)
            else:
                raise
        except (URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_error = exc
            if attempt < 3:
                time.sleep((1, 2, 4)[attempt])
    raise RuntimeError(f"Request failed after retries: {last_error}")


def payload_rows(payload):
    if isinstance(payload, dict):
        rows = payload.get("data", [])
        return rows if isinstance(rows, list) else []
    return payload if isinstance(payload, list) else []


def snapshot_for(exchange):
    """Fetch every page of the latest available daily exchange snapshot."""
    today = datetime.now(timezone.utc).astimezone(
        timezone(timedelta(hours=5, minutes=30))
    ).date()
    last_error = None
    for offset_days in range(8):
        day = (today - timedelta(days=offset_days)).isoformat()
        first_url = f"{BASE}/v1/snapshot/{exchange}?{urlencode({'date': day, 'limit': 200, 'offset': 0})}"
        try:
            first_payload = get_json(first_url)
            all_rows = payload_rows(first_payload)
            meta = first_payload.get("meta", {}) if isinstance(first_payload, dict) else {}
            total = int(meta.get("total", len(all_rows)) or len(all_rows))
            page_offset = meta.get("next_offset")
            if page_offset is None and len(all_rows) < total:
                page_offset = len(all_rows)
            while page_offset is not None and len(all_rows) < total:
                page_url = f"{BASE}/v1/snapshot/{exchange}?{urlencode({'date': day, 'limit': 200, 'offset': int(page_offset)})}"
                page_payload = get_json(page_url)
                page_rows = payload_rows(page_payload)
                if not page_rows:
                    break
                all_rows.extend(page_rows)
                page_meta = page_payload.get("meta", {}) if isinstance(page_payload, dict) else {}
                next_offset = page_meta.get("next_offset")
                page_offset = next_offset if next_offset is not None else (
                    len(all_rows) if len(all_rows) < total else None
                )
            clean = []
            for row in all_rows:
                if not isinstance(row, dict):
                    continue
                symbol = str(row.get("symbol") or row.get("ticker") or "").strip()
                close = number(row.get("close", row.get("last")))
                prev = number(row.get("prev_close", row.get("previous_close")))
                if not symbol or close <= 0:
                    continue
                change = number(row.get("change_pct"))
                if change == 0 and prev > 0:
                    change = (close / prev - 1) * 100
                clean.append({
                    "exchange": exchange.upper(),
                    "symbol": symbol,
                    "name": str(row.get("name") or row.get("company") or ""),
                    "series": str(row.get("series") or ""),
                    "date": str(row.get("date") or day),
                    "open": number(row.get("open")),
                    "high": number(row.get("high")),
                    "low": number(row.get("low")),
                    "close": round(close, 2),
                    "prev_close": round(prev, 2) if prev > 0 else None,
                    "change_pct": round(change, 2),
                    "volume": int(number(row.get("volume"))),
                    "turnover": round(number(row.get("turnover")), 2),
                    "trades": int(number(row.get("trades"))),
                })
            if clean:
                return day, clean
        except HTTPError as exc:
            if exc.code == 404:
                last_error = exc
                continue
            raise RuntimeError(f"{exchange.upper()} snapshot request failed: {exc}") from exc
        except Exception as exc:
            raise RuntimeError(f"{exchange.upper()} snapshot provider unavailable: {exc}") from exc
    raise RuntimeError(f"No {exchange.upper()} daily snapshot found in the last 8 days: {last_error}")

def number(value):
    try:
        result = float(value)
        return result if math.isfinite(result) else 0.0
    except (TypeError, ValueError):
        return 0.0


def rows_for(symbol, exchange):
    start = (datetime.now(timezone.utc) - timedelta(days=SCAN_DAYS)).date().isoformat()
    url = f"{BASE}/v1/ohlcv/{exchange}/{quote(symbol, safe='')}?{urlencode({'from': start})}"
    payload = get_json(url)
    out = []
    for row in payload_rows(payload):
        try:
            item = {
                key: number(row[key])
                for key in ("open", "high", "low", "close", "volume")
            }
            item["date"] = str(row["date"])
            if item["close"] > 0:
                out.append(item)
        except (KeyError, TypeError, ValueError):
            continue
    return sorted(out, key=lambda item: item["date"])


def ema(values, period):
    if len(values) < period:
        return None
    alpha = 2 / (period + 1)
    value = sum(values[:period]) / period
    for item in values[period:]:
        value = item * alpha + value * (1 - alpha)
    return value


def rsi(values, period=14):
    if len(values) <= period:
        return None
    changes = [values[i] - values[i - 1] for i in range(1, len(values))]
    gains = [max(0, item) for item in changes[-period:]]
    losses = [max(0, -item) for item in changes[-period:]]
    average_gain = sum(gains) / period
    average_loss = sum(losses) / period
    if average_loss == 0 and average_gain == 0:
        return 50.0
    if average_loss == 0:
        return 100.0
    return 100 - 100 / (1 + average_gain / average_loss)


def analyse(symbol, exchange, rows):
    if len(rows) < 55:
        return None
    closes = [row["close"] for row in rows]
    highs = [row["high"] for row in rows]
    lows = [row["low"] for row in rows]
    last, previous = rows[-1], rows[-2]
    true_ranges = []
    for index in range(1, len(rows)):
        true_ranges.append(max(
            rows[index]["high"] - rows[index]["low"],
            abs(rows[index]["high"] - rows[index - 1]["close"]),
            abs(rows[index]["low"] - rows[index - 1]["close"]),
        ))
    atr = sum(true_ranges[-14:]) / 14
    ema20, ema50 = ema(closes, 20), ema(closes, 50)
    rsi14 = rsi(closes)
    average_volume = sum(row["volume"] for row in rows[-21:-1]) / 20
    relative_volume = last["volume"] / average_volume if average_volume else 0
    return5 = (last["close"] / closes[-6] - 1) * 100
    return20 = (last["close"] / closes[-21] - 1) * 100
    score, reasons = 0, []
    if last["close"] > ema20:
        score += 1
        reasons.append("Close above 20-day EMA")
    else:
        score -= 1
        reasons.append("Close below 20-day EMA")
    if ema20 > ema50:
        score += 2
        reasons.append("20-day EMA above 50-day EMA")
    else:
        score -= 2
        reasons.append("20-day EMA below 50-day EMA")
    if rsi14 is not None:
        if 52 <= rsi14 <= 70:
            score += 1
            reasons.append("RSI supports positive momentum")
        elif rsi14 < 45:
            score -= 1
            reasons.append("RSI shows weak momentum")
        elif rsi14 > 75:
            reasons.append("RSI is stretched; avoid chasing")
    if return5 > 0:
        score += 1
    elif return5 < 0:
        score -= 1
    if relative_volume >= 1.2:
        score += 1 if return5 > 0 else -1
        reasons.append("Volume above 20-day average")
    direction = "BULLISH" if score >= 3 else "BEARISH" if score <= -3 else "MIXED"
    swing_high, swing_low = max(highs[-21:-1]), min(lows[-21:-1])
    support, resistance = round(min(lows[-20:]), 2), round(max(highs[-20:]), 2)
    prior_high, prior_low = max(highs[-6:-1]), min(lows[-6:-1])
    sweep = (
        "BUY-SIDE SWEEP" if last["high"] > prior_high and last["close"] < prior_high
        else "SELL-SIDE SWEEP" if last["low"] < prior_low and last["close"] > prior_low
        else "NONE"
    )
    structure = (
        "BULLISH BOS" if last["close"] > swing_high
        else "BEARISH BOS" if last["close"] < swing_low
        else "RANGE / NO BREAK"
    )
    buffer = max(0.0015 * last["close"], 0.15 * atr)
    long_entry = round(last["high"] + buffer, 2)
    short_entry = round(max(0.05, last["low"] - buffer), 2)
    risk = max(0.01, 1.2 * atr)
    return {
        "exchange": exchange.upper(),
        "symbol": symbol,
        "date": last["date"],
        "close": round(last["close"], 2),
        "change_pct": round((last["close"] / previous["close"] - 1) * 100, 2),
        "ema20": round(ema20, 2),
        "ema50": round(ema50, 2),
        "rsi14": round(rsi14, 1) if rsi14 is not None else None,
        "atr14": round(atr, 2),
        "relative_volume": round(relative_volume, 2),
        "return5d": round(return5, 2),
        "return20d": round(return20, 2),
        "score": score,
        "direction": direction,
        "reasons": reasons,
        "long": {
            "trigger": long_entry,
            "stop": round(long_entry - risk, 2),
            "target1": round(long_entry + risk * 1.5, 2),
            "target2": round(long_entry + risk * 2.5, 2),
        },
        "bearish": {
            "trigger": short_entry,
            "stop": round(short_entry + risk, 2),
            "target1": round(short_entry - risk * 1.5, 2),
            "target2": round(short_entry - risk * 2.5, 2),
        },
        "setup_strength": min(85, max(25, 40 + abs(score) * 9)),
        "structure": structure,
        "liquidity_sweep": sweep,
        "support": support,
        "resistance": resistance,
    }


def index_chart(ticker):
    try:
        url = "https://query1.finance.yahoo.com/v8/finance/chart/" + ticker + "?range=3mo&interval=1d"
        payload = get_json(url)["chart"]["result"][0]
        closes = [item for item in payload["indicators"]["quote"][0]["close"] if item is not None]
        if len(closes) < 50:
            return None
        short, long = ema(closes, 20), ema(closes, 50)
        return {
            "last": round(closes[-1], 2),
            "change_pct": round((closes[-1] / closes[-2] - 1) * 100, 2),
            "ema20": round(short, 2),
            "ema50": round(long, 2),
            "bias": "BULLISH" if closes[-1] > short > long else "BEARISH" if closes[-1] < short < long else "MIXED",
        }
    except Exception:
        return None


def main():
    exchange_rows = {}
    exchange_dates = {}
    for exchange in ("nse", "bse"):
        day, rows = snapshot_for(exchange)
        exchange_dates[exchange.upper()] = day
        exchange_rows[exchange.upper()] = rows
        print(f"{exchange.upper()} snapshot: {len(rows)} instruments on {day}")

    # Raw exchange rows remain in memory only. The public Pages artifact contains
    # derived indicators and summaries, not a mirror of the provider's dataset.
    all_rows = exchange_rows["NSE"] + exchange_rows["BSE"]
    advances = sum(1 for row in all_rows if row["change_pct"] > 0)
    declines = sum(1 for row in all_rows if row["change_pct"] < 0)
    unchanged = len(all_rows) - advances - declines
    breadth = "BULLISH" if advances > declines * 1.15 else "BEARISH" if declines > advances * 1.15 else "MIXED"

    def mover(row, label):
        return {
            "exchange": row["exchange"],
            "symbol": row["symbol"],
            "close": row["close"],
            "change_pct": row["change_pct"],
            "direction": "BULLISH" if row["change_pct"] > 0 else "BEARISH" if row["change_pct"] < 0 else "MIXED",
            "structure": label,
        }

    top_gainers = [mover(row, "Daily top gainer") for row in sorted(all_rows, key=lambda row: row["change_pct"], reverse=True) if row["change_pct"] > 0][:10]
    top_losers = [mover(row, "Daily top loser") for row in sorted(all_rows, key=lambda row: row["change_pct"]) if row["change_pct"] < 0][:10]

    scan_candidates = []
    for exchange in ("NSE", "BSE"):
        candidates = [
            row for row in exchange_rows[exchange]
            if row["symbol"] and row["close"] > 0
        ]
        candidates.sort(key=lambda row: (row["turnover"], row["volume"]), reverse=True)
        scan_candidates.extend((exchange.lower(), row["symbol"]) for row in candidates[:HISTORICAL_SCAN_PER_EXCHANGE])

    analysed, scan_errors = [], []
    for exchange, symbol in scan_candidates:
        try:
            result = analyse(symbol, exchange, rows_for(symbol, exchange))
            if result:
                analysed.append(result)
            else:
                scan_errors.append(f"{exchange.upper()}:{symbol}: insufficient history")
        except Exception as exc:
            scan_errors.append(f"{exchange.upper()}:{symbol}: {str(exc)[:120]}")
    analysed.sort(key=lambda row: abs(row["score"]), reverse=True)
    bullish = [row for row in analysed if row["direction"] == "BULLISH"]
    bearish = [row for row in analysed if row["direction"] == "BEARISH"]

    data = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "timezone": "Asia/Kolkata",
        "as_of": max(exchange_dates.values()),
        "exchange_as_of": exchange_dates,
        "source": "TejHQ keyless NSE/BSE daily snapshots and OHLCV; Yahoo Finance index charts where available",
        "data_type": "END_OF_DAY",
        "data_policy": "Only derived market statistics and technical research are published. Raw exchange snapshots and historical OHLCV are not included in this public artifact.",
        "disclaimer": "Daily exchange snapshots are not live quotes. Technical scores are deterministic research heuristics, not trained forecasts or calibrated win probabilities. Verify current prices and corporate actions independently.",
        "market": {
            "breadth": breadth,
            "advances": advances,
            "declines": declines,
            "unchanged": unchanged,
            "stocks_covered": len(all_rows),
            "technical_stocks_covered": len(analysed),
            "nse_covered": len(exchange_rows["NSE"]),
            "bse_covered": len(exchange_rows["BSE"]),
            "nifty": index_chart("%5ENSEI"),
            "banknifty": index_chart("%5ENSEBANK"),
        },
        "exchange_coverage": {
            exchange: {
                "as_of": exchange_dates[exchange],
                "count": len(exchange_rows[exchange]),
            } for exchange in ("NSE", "BSE")
        },
        "top_gainers": top_gainers,
        "top_losers": top_losers,
        "bullish": bullish[:10],
        "bearish": bearish[:10],
        "stocks": analysed,
        "scan_errors": scan_errors[:30],
    }
    with open("market-data.json", "w", encoding="utf-8") as output:
        json.dump(data, output, ensure_ascii=False, separators=(",", ":"))
    print(
        f"IGRIS: {len(all_rows)} NSE+BSE snapshot rows; "
        f"{len(analysed)}/{len(scan_candidates)} technical scans; "
        f"breadth {breadth}; as of {data['as_of']}"
    )
    if not exchange_rows["NSE"] or not exchange_rows["BSE"]:
        raise RuntimeError("Both NSE and BSE snapshots are required; refusing incomplete exchange publication.")
    if len(all_rows) < 1000:
        raise RuntimeError(f"Unexpectedly small exchange universe ({len(all_rows)}); refusing to publish.")
    if not analysed:
        raise RuntimeError("No technical stock analysis succeeded; refusing to publish an empty scan.")

if __name__ == "__main__":
    main()
