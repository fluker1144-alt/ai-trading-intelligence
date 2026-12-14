#!/usr/bin/env python3
"""Build a transparent end-of-day NSE/BSE snapshot from Yahoo Finance public chart data.
This is an unofficial, best-effort free source; availability and symbols can change.
"""
import json, math, os
from datetime import datetime, timezone
import yfinance as yf

NSE = """RELIANCE TCS HDFCBANK ICICIBANK INFY ITC SBIN BHARTIARTL LT AXISBANK KOTAKBANK
HINDUNILVR BAJFINANCE MARUTI SUNPHARMA TATAMOTORS TATASTEEL WIPRO HCLTECH
ASIANPAINT TITAN ULTRACEMCO NTPC POWERGRID ONGC COALINDIA JSWSTEEL ADANIENT
ADANIPORTS M&M BAJAJFINSV INDUSINDBK TECHM DRREDDY CIPLA EICHERMOT GRASIM
NESTLEIND DIVISLAB APOLLOHOSP HEROMOTOCO TATACONSUM BPCL IOC SBILIFE HDFCLIFE
TRENT BEL HAL IRCTC ZOMATO JIOFIN DLF GODREJCP PIDILITIND CANBK PNB UNIONBANK
BANKBARODA IDFCFIRSTB FEDERALBNK BHEL RVNL IRFC PFC RECLTD NHPC SJVN
""".split()
BSE = ["SENSEX","BANK","HINDPETRO","VEDL","SUZLON","YESBANK","IDEA","RPOWER","UCOBANK","CENTRALBK"]
symbols = [s+".NS" for s in NSE] + [s+".BO" for s in BSE]
symbols += ["^NSEI","^NSEBANK"]
raw = yf.download(symbols, period="1y", interval="1d", group_by="ticker", auto_adjust=True, progress=False, threads=True)
stocks=[]; bullish=[]; bearish=[]
def rsi(vals, n=14):
    if len(vals)<n+1:return None
    diffs=[vals[i]-vals[i-1] for i in range(len(vals)-n,len(vals))]
    gains=sum(max(x,0) for x in diffs)/n; losses=sum(max(-x,0) for x in diffs)/n
    return 100 if losses==0 else 100-100/(1+gains/losses)
def round2(x): return round(float(x),2)
for sym in symbols:
    try:
        frame=raw[sym].dropna(subset=["Close"])
        closes=[float(x) for x in frame["Close"].tolist() if math.isfinite(float(x))]
        if len(closes)<55: continue
        last,prev=closes[-1],closes[-2]
        pct=(last/prev-1)*100 if prev else 0
        exch="NSE" if sym.endswith(".NS") else "BSE"
        code=sym.rsplit(".",1)[0]
        row={"symbol":code,"name":code,"exchange":exch,"close":round2(last),"change_pct":round2(pct),"date":str(frame.index[-1].date()),"volume":int(float(frame["Volume"].iloc[-1])) if math.isfinite(float(frame["Volume"].iloc[-1])) else 0}
        stocks.append(row)
        s50=sum(closes[-50:])/50
        s200=sum(closes[-200:])/200 if len(closes)>=200 else None
        strength=rsi(closes)
        hi=max(closes[-21:-1]); lo=min(closes[-21:-1])
        if s200 is None or strength is None: continue
        avg_move=sum(abs(closes[i]/closes[i-1]-1) for i in range(max(1,len(closes)-15),len(closes)))/max(1,min(14,len(closes)-1))
        risk=max(last*avg_move*1.5,last*.008)
        buy=last>hi and last>s50 and s50>s200 and 50<=strength<=72 and last>prev
        sell=last<lo and last<s50 and s50<s200 and 28<=strength<=50 and last<prev
        if not (buy or sell): continue
        demand={"low":round2(lo),"high":round2(lo+max((hi-lo)*.12,last*.003))}
        supply={"low":round2(hi-max((hi-lo)*.12,last*.003)),"high":round2(hi)}
        signal={"symbol":code,"name":code,"exchange":exch,"direction":"BULLISH" if buy else "BEARISH","close":round2(last),"change_pct":round2(pct),"date":row["date"],"score":round(abs((last/s50-1)*100)*10+abs(strength-50)),"rsi14":round2(strength),"indicators":{"sma50":round2(s50),"sma200":round2(s200),"rsi14":round2(strength),"breakout":"20-session closing high" if buy else "20-session closing low"},"structure":{"demand":demand,"supply":supply,"structure":"Close above prior 20-session closing range" if buy else "Close below prior 20-session closing range","basis":"20-session daily closing prices","liquidity_sweep":"not assessed in free EOD snapshot"},"source":"Yahoo Finance daily historical prices","long":None,"bearish":None}
        trade={"trigger":round2(last),"stop":round2(last-risk if buy else last+risk),"target1":round2(last+risk if buy else last-risk),"target2":round2(last+2*risk if buy else last-2*risk)}
        signal["long"]=trade if buy else None; signal["bearish"]=trade if sell else None
        (bullish if buy else bearish).append(signal)
    except Exception as e:
        print("Skipped",sym, str(e)[:160])
stocks.sort(key=lambda x:(x["exchange"],x["symbol"]))
adv=sum(x["change_pct"]>0 for x in stocks); dec=sum(x["change_pct"]<0 for x in stocks)
def index_for(sym):
    try:
        f=raw[sym].dropna(subset=["Close"]); c=[float(x) for x in f["Close"].tolist()]
        if len(c)<2:return None
        p=(c[-1]/c[-2]-1)*100
        return {"last":round2(c[-1]),"change_pct":round2(p),"bias":"BULLISH" if p>0 else "BEARISH" if p<0 else "NEUTRAL","net_change":round2(c[-1]-c[-2])}
    except:return None
payload={"mode":"free-eod","provider":"Yahoo Finance chart data (unofficial)","updated_at":datetime.now(timezone.utc).isoformat(),"data_type":"END-OF-DAY DAILY SNAPSHOT · not intraday/live","market":{"breadth":"BULLISH" if adv>dec else "BEARISH" if dec>adv else "NEUTRAL","advances":adv,"declines":dec,"stocks_covered":len(stocks),"nse_covered":sum(x["exchange"]=="NSE" for x in stocks),"bse_covered":sum(x["exchange"]=="BSE" for x in stocks),"technical_stocks_covered":len(bullish)+len(bearish)},"stocks":stocks,"bullish":sorted(bullish,key=lambda x:x["score"],reverse=True),"bearish":sorted(bearish,key=lambda x:x["score"],reverse=True),"top_gainers":sorted(stocks,key=lambda x:x["change_pct"],reverse=True)[:10],"top_losers":sorted(stocks,key=lambda x:x["change_pct"])[:10],"indices":{"nifty":index_for("^NSEI"),"banknifty":index_for("^NSEBANK")},"limitations":["Unofficial free Yahoo Finance source; may throttle, omit symbols or change access without notice.","Daily end-of-day prices only; not live or intraday quotes.","Curated symbol list, not every NSE/BSE listing.","Rule-based technical candidates are not forecasts, calibrated probabilities or guaranteed returns.","No verified news feed is included in this free fallback."]}
if not stocks: raise SystemExit("No verified market data returned; refusing to publish an empty or fabricated snapshot.")
os.makedirs("public-data",exist_ok=True)
with open("public-data/market-snapshot.json","w",encoding="utf-8") as f: json.dump(payload,f,separators=(",",":"))
print(f"Published {len(stocks)} verified EOD rows; {len(bullish)} BUY candidates, {len(bearish)} SELL candidates.")
