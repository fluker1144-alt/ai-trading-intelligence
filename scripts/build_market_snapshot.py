#!/usr/bin/env python3
"""Build a transparent, best-effort NSE/BSE end-of-day snapshot.
This script is validated by the scheduled GitHub Actions refresh pipeline; commits are rebased to preserve concurrent app fixes.
Source: unofficial Yahoo Finance historical chart data. Never fabricate missing values.
"""
import json
import math
import os
import time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pandas as pd
import yfinance as yf

NSE = """RELIANCE TCS HDFCBANK ICICIBANK INFY ITC SBIN BHARTIARTL LT AXISBANK KOTAKBANK
HINDUNILVR BAJFINANCE MARUTI SUNPHARMA TATAMOTORS TATASTEEL WIPRO HCLTECH
ASIANPAINT TITAN ULTRACEMCO NTPC POWERGRID ONGC COALINDIA JSWSTEEL ADANIENT
ADANIPORTS M&M BAJAJFINSV INDUSINDBK TECHM DRREDDY CIPLA EICHERMOT GRASIM
NESTLEIND DIVISLAB APOLLOHOSP HEROMOTOCO TATACONSUM BPCL IOC SBILIFE HDFCLIFE
TRENT BEL HAL IRCTC ETERNAL JIOFIN DLF GODREJCP PIDILITIND CANBK PNB UNIONBANK
BANKBARODA IDFCFIRSTB FEDERALBNK BHEL RVNL IRFC PFC RECLTD NHPC SJVN TMPV
""".split()
BSE = ["HINDPETRO", "VEDL", "SUZLON", "YESBANK", "IDEA",
       "RPOWER", "UCOBANK", "CENTRALBK"]
SYMBOLS = [s + ".NS" for s in NSE] + [s + ".BO" for s in BSE] + ["^NSEI", "^NSEBANK"]


def finite(value):
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def round2(value):
    number = finite(value)
    return round(number, 2) if number is not None else None


def download_data(symbols):
    """Download in small batches and retry transient provider failures."""
    frames = {}
    for offset in range(0, len(symbols), 10):
        batch = symbols[offset:offset + 10]
        for attempt in range(3):
            try:
                raw = yf.download(
                    tickers=batch, period="1y", interval="1d",
                    group_by="ticker", auto_adjust=True,
                    progress=False, threads=False, timeout=25
                )
                if raw is None or raw.empty:
                    raise RuntimeError("provider returned an empty batch")
                for symbol in batch:
                    try:
                        if isinstance(raw.columns, pd.MultiIndex):
                            if symbol in raw.columns.get_level_values(0):
                                frame = raw[symbol].copy()
                            elif symbol in raw.columns.get_level_values(-1):
                                frame = raw.xs(symbol, axis=1, level=-1).copy()
                            else:
                                continue
                        else:
                            if len(batch) != 1:
                                continue
                            frame = raw.copy()
                        if "Close" in frame.columns:
                            frame = frame.dropna(subset=["Close"])
                            # Do not label an in-progress Indian trading session as end-of-day.
                            # Before 16:00 IST, discard today's unfinished daily candle if present.
                            local_now = datetime.now(ZoneInfo("Asia/Kolkata"))
                            if local_now.hour < 16 and not frame.empty:
                                last_day = frame.index[-1].date()
                                if last_day >= local_now.date():
                                    frame = frame.iloc[:-1]
                            if not frame.empty:
                                frames[symbol] = frame
                    except (KeyError, ValueError, TypeError):
                        continue
                break
            except Exception as exc:
                print(f"Download attempt {attempt + 1}/3 failed for {batch}: {str(exc)[:180]}")
                if attempt < 2:
                    time.sleep(2 ** attempt)
        time.sleep(1)
    return frames


def rsi(values, period=14):
    if len(values) < period + 1:
        return None
    changes = [values[i] - values[i - 1] for i in range(len(values) - period, len(values))]
    gains = sum(max(change, 0) for change in changes) / period
    losses = sum(max(-change, 0) for change in changes) / period
    return 100.0 if losses == 0 else 100 - 100 / (1 + gains / losses)


def series_values(frame, column):
    if column not in frame.columns:
        return []
    return [v for v in (finite(x) for x in frame[column].tolist()) if v is not None]


def main():
    frames = download_data(SYMBOLS)
    stocks, bullish, bearish = [], [], []

    for symbol in SYMBOLS:
        frame = frames.get(symbol)
        if frame is None:
            print("Skipped", symbol, "no usable provider data")
            continue
        closes = series_values(frame, "Close")
        if len(closes) < 2:
            continue

        last, previous = closes[-1], closes[-2]
        if last <= 0 or previous <= 0:
            continue
        change_pct = (last / previous - 1) * 100
        exchange = "NSE" if symbol.endswith(".NS") else "BSE"
        code = symbol.rsplit(".", 1)[0]
        volumes = series_values(frame, "Volume")
        volume = int(volumes[-1]) if volumes else None
        market_date = str(frame.index[-1].date())
        row = {
            "symbol": code, "name": code, "exchange": exchange,
            "close": round2(last), "change_pct": round2(change_pct),
            "date": market_date, "volume": volume
        }
        # Indices are kept in the index section, not counted as stocks.
        if symbol.startswith("^"):
            continue
        stocks.append(row)

        if len(closes) < 200:
            continue
        sma50 = sum(closes[-50:]) / 50
        sma200 = sum(closes[-200:]) / 200
        strength = rsi(closes)
        if strength is None:
            continue
        prior = closes[-21:-1]
        if len(prior) != 20:
            continue
        prior_high, prior_low = max(prior), min(prior)
        moves = [abs(closes[i] / closes[i - 1] - 1)
                 for i in range(max(1, len(closes) - 14), len(closes))]
        avg_move = sum(moves) / len(moves) if moves else 0
        risk = max(last * avg_move * 1.5, last * 0.008)

        buy = last > prior_high and last > sma50 and sma50 > sma200 and 50 <= strength <= 72 and last > previous
        sell = last < prior_low and last < sma50 and sma50 < sma200 and 28 <= strength <= 50 and last < previous
        if not (buy or sell):
            continue

        zone_width = max((prior_high - prior_low) * 0.12, last * 0.003)
        demand = {"low": round2(prior_low), "high": round2(prior_low + zone_width)}
        supply = {"low": round2(prior_high - zone_width), "high": round2(prior_high)}
        trade = {
            "trigger": round2(last),
            "stop": round2(last - risk if buy else last + risk),
            "target1": round2(last + risk if buy else last - risk),
            "target2": round2(last + 2 * risk if buy else last - 2 * risk)
        }
        signal = {
            "symbol": code, "name": code, "exchange": exchange,
            "direction": "BULLISH" if buy else "BEARISH",
            "close": round2(last), "change_pct": round2(change_pct),
            "date": market_date,
            "score": round(abs((last / sma50 - 1) * 100) * 10 + abs(strength - 50)),
            "rsi14": round2(strength),
            "indicators": {
                "sma50": round2(sma50), "sma200": round2(sma200),
                "rsi14": round2(strength),
                "breakout": "20-session closing high" if buy else "20-session closing low"
            },
            "structure": {
                "demand": demand, "supply": supply,
                "structure": "Close above prior 20-session closing range" if buy else "Close below prior 20-session closing range",
                "basis": "20-session daily closing prices",
                "liquidity_sweep": "not assessed in free EOD snapshot"
            },
            "source": "Yahoo Finance daily historical prices",
            "long": trade if buy else None,
            "bearish": trade if sell else None
        }
        (bullish if buy else bearish).append(signal)

    stocks.sort(key=lambda item: (item["exchange"], item["symbol"]))
    # Refuse to publish a partial/empty batch that is too small to be useful.
    if len(stocks) < 10:
        raise SystemExit(f"Only {len(stocks)} stock rows were returned; refusing to publish an incomplete snapshot.")

    advances = sum(item["change_pct"] > 0 for item in stocks)
    declines = sum(item["change_pct"] < 0 for item in stocks)

    def index_for(symbol):
        frame = frames.get(symbol)
        if frame is None:
            return None
        closes = series_values(frame, "Close")
        if len(closes) < 2:
            return None
        change = (closes[-1] / closes[-2] - 1) * 100
        return {
            "last": round2(closes[-1]), "change_pct": round2(change),
            "bias": "BULLISH" if change > 0 else "BEARISH" if change < 0 else "NEUTRAL",
            "net_change": round2(closes[-1] - closes[-2]),
            "date": str(frame.index[-1].date())
        }

    nifty, banknifty = index_for("^NSEI"), index_for("^NSEBANK")
    if nifty is None:
        print("Warning: NIFTY index data is unavailable in this provider response.")

    payload = {
        "mode": "free-eod",
        "provider": "Yahoo Finance chart data (unofficial)",
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "data_type": "END-OF-DAY DAILY SNAPSHOT · not intraday/live",
        "market": {
            "breadth": "BULLISH" if advances > declines else "BEARISH" if declines > advances else "NEUTRAL",
            "advances": advances, "declines": declines,
            "stocks_covered": len(stocks),
            "nse_covered": sum(item["exchange"] == "NSE" for item in stocks),
            "bse_covered": sum(item["exchange"] == "BSE" for item in stocks),
            "technical_stocks_covered": len(bullish) + len(bearish)
        },
        "stocks": stocks,
        "bullish": sorted(bullish, key=lambda item: item["score"], reverse=True),
        "bearish": sorted(bearish, key=lambda item: item["score"], reverse=True),
        "top_gainers": sorted(stocks, key=lambda item: item["change_pct"], reverse=True)[:10],
        "top_losers": sorted(stocks, key=lambda item: item["change_pct"])[:10],
        "indices": {"nifty": nifty, "banknifty": banknifty},
        "limitations": [
            "Unofficial free Yahoo Finance source; may throttle, omit symbols or change access without notice.",
            "Daily end-of-day prices only; not live or intraday quotes.",
            "Curated symbol list, not every NSE/BSE listing.",
            "Volume may be null when the source does not provide it; missing volume is never replaced with a made-up value.",
            "Rule-based technical candidates are not forecasts, calibrated probabilities or guaranteed returns.",
            "No verified news feed is included in this free fallback."
        ]
    }
    os.makedirs("public-data", exist_ok=True)
    output = "public-data/market-snapshot.json"
    with open(output, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, separators=(",", ":"), allow_nan=False)
    print(
        f"Published {len(stocks)} verified EOD rows; "
        f"{len(bullish)} BUY candidates, {len(bearish)} SELL candidates; "
        f"NIFTY {'available' if nifty else 'unavailable'}."
    )


if __name__ == "__main__":
    main()
