#!/usr/bin/env python3
"""Build a transparent, end-of-day NSE technical-intelligence snapshot."""
import json, math, time
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlencode, quote
from urllib.error import HTTPError, URLError

BASE = "https://api.tejhq.dev"
SYMBOLS = [
 "RELIANCE","HDFCBANK","ICICIBANK","SBIN","AXISBANK","KOTAKBANK","INFY","TCS",
 "HCLTECH","WIPRO","TECHM","LT","BHARTIARTL","ITC","HINDUNILVR","TATAMOTORS",
 "M&M","MARUTI","SUNPHARMA","CIPLA","NTPC","POWERGRID","TATASTEEL","JSWSTEEL",
 "ADANIPORTS","BAJFINANCE","BAJAJFINSV","ASIANPAINT","ULTRACEMCO","TITAN"
]
def get_json(url):
    last_error = None
    for attempt in range(4):
        try:
            req = Request(url, headers={"User-Agent":"IGRIS-market-research/1.0","Accept":"application/json"})
            with urlopen(req, timeout=25) as r:
                return json.loads(r.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_error = exc
            if attempt == 3:
                break
            time.sleep((1, 2, 4)[attempt])
    raise RuntimeError(f"Market data request failed after retries: {last_error}")
def rows_for(symbol):
    start=(datetime.now(timezone.utc)-timedelta(days=180)).date().isoformat()
    url=BASE+"/v1/ohlcv/nse/"+quote(symbol, safe="")+"?"+urlencode({"from":start})
    payload=get_json(url)
    rows=payload.get("data",payload) if isinstance(payload,dict) else payload
    out=[]
    for x in rows:
        try:
            out.append({k:float(x[k]) for k in ("open","high","low","close","volume")}|{"date":str(x["date"])})
        except (KeyError,TypeError,ValueError):
            continue
    return sorted(out,key=lambda x:x["date"])
def ema(values, period):
    if len(values)<period:return None
    a=2/(period+1);v=sum(values[:period])/period
    for x in values[period:]:v=x*a+v*(1-a)
    return v
def rsi(values, period=14):
    if len(values)<=period:return None
    dif=[values[i]-values[i-1] for i in range(1,len(values))]
    gains=[max(0,x) for x in dif[-period:]]
    losses=[max(0,-x) for x in dif[-period:]]
    ag=sum(gains)/period;al=sum(losses)/period
    if al==0:return 100.0
    return 100-100/(1+ag/al)
def analyse(symbol, rows):
    if len(rows)<55:return None
    closes=[x["close"] for x in rows]; highs=[x["high"] for x in rows]; lows=[x["low"] for x in rows]
    last,prev=rows[-1],rows[-2]
    tr=[]
    for i in range(1,len(rows)):
        tr.append(max(rows[i]["high"]-rows[i]["low"],abs(rows[i]["high"]-rows[i-1]["close"]),abs(rows[i]["low"]-rows[i-1]["close"])))
    atr=sum(tr[-14:])/14
    e20,e50=ema(closes,20),ema(closes,50);rv=rsi(closes)
    avgvol=sum(x["volume"] for x in rows[-21:-1])/20
    relvol=(last["volume"]/avgvol) if avgvol else 0
    ret5=(last["close"]/closes[-6]-1)*100
    ret20=(last["close"]/closes[-21]-1)*100
    score=0;reasons=[]
    if last["close"]>e20:score+=1;reasons.append("Close above 20-day EMA")
    else:score-=1;reasons.append("Close below 20-day EMA")
    if e20>e50:score+=2;reasons.append("20-day EMA above 50-day EMA")
    else:score-=2;reasons.append("20-day EMA below 50-day EMA")
    if rv is not None:
        if 52<=rv<=70:score+=1;reasons.append("RSI supports positive momentum")
        elif rv<45:score-=1;reasons.append("RSI shows weak momentum")
        elif rv>75:reasons.append("RSI is stretched; avoid chasing")
    if ret5>0:score+=1
    elif ret5<0:score-=1
    if relvol>=1.2:score+=1 if ret5>0 else -1;reasons.append("Volume above 20-day average")
    direction="BULLISH" if score>=3 else "BEARISH" if score<=-3 else "MIXED"
    swing_high=max(highs[-21:-1]);swing_low=min(lows[-21:-1])
    support=round(min(lows[-20:]),2);resistance=round(max(highs[-20:]),2)
    prior_high=max(highs[-6:-1]);prior_low=min(lows[-6:-1])
    liquidity_sweep="BUY-SIDE SWEEP" if last["high"]>prior_high and last["close"]<prior_high else "SELL-SIDE SWEEP" if last["low"]<prior_low and last["close"]>prior_low else "NONE"
    structure="BULLISH BOS" if last["close"]>swing_high else "BEARISH BOS" if last["close"]<swing_low else "RANGE / NO BREAK"
    pivot=round((last["high"]+last["low"]+last["close"])/3,2)
    buffer=max(0.0015*last["close"],0.15*atr)
    entry_long=round(last["high"]+buffer,2);entry_short=round(max(0.05,last["low"]-buffer),2)
    risk=max(0.01,1.2*atr)
    long_sl=round(entry_long-risk,2);short_sl=round(entry_short+risk,2)
    return {
      "symbol":symbol,"date":last["date"],"close":round(last["close"],2),
      "change_pct":round((last["close"]/prev["close"]-1)*100,2),
      "ema20":round(e20,2),"ema50":round(e50,2),"rsi14":round(rv,1) if rv is not None else None,
      "atr14":round(atr,2),"relative_volume":round(relvol,2),"return5d":round(ret5,2),
      "return20d":round(ret20,2),"score":score,"direction":direction,"reasons":reasons,
      "long":{"trigger":entry_long,"stop":long_sl,"target1":round(entry_long+risk*1.5,2),"target2":round(entry_long+risk*2.5,2)},
      "bearish":{"trigger":entry_short,"stop":short_sl,"target1":round(entry_short-risk*1.5,2),"target2":round(entry_short-risk*2.5,2)},
      "setup_strength":min(85, max(25, 40+abs(score)*9)),
      "structure":structure,"liquidity_sweep":liquidity_sweep,"support":support,"resistance":resistance,"pivot":pivot,
      "history":[{"date":x["date"],"close":round(x["close"],2)} for x in rows[-30:]]
    }
def index_chart(ticker):
    try:
        url="https://query1.finance.yahoo.com/v8/finance/chart/"+ticker+"?range=3mo&interval=1d"
        p=get_json(url)["chart"]["result"][0];q=p["indicators"]["quote"][0]
        closes=[x for x in q["close"] if x is not None]
        if len(closes)<25:return None
        return {"last":round(closes[-1],2),"change_pct":round((closes[-1]/closes[-2]-1)*100,2),
                "ema20":round(ema(closes,20),2),"ema50":round(ema(closes,50),2),
                "bias":"BULLISH" if closes[-1]>ema(closes,20)>ema(closes,50) else "BEARISH" if closes[-1]<ema(closes,20)<ema(closes,50) else "MIXED"}
    except Exception:return None
def main():
    analysed=[];errors=[]
    for sym in SYMBOLS:
        try:
            item=analyse(sym,rows_for(sym))
            if item:analysed.append(item)
            else:errors.append(sym+": insufficient history")
        except Exception as e:errors.append(sym+": "+str(e)[:120])
        time.sleep(0.15)
    analysed.sort(key=lambda x:abs(x["score"]),reverse=True)
    bullish=[x for x in analysed if x["direction"]=="BULLISH"]
    bearish=[x for x in analysed if x["direction"]=="BEARISH"]
    advances=sum(1 for x in analysed if x["change_pct"]>0);declines=sum(1 for x in analysed if x["change_pct"]<0)
    breadth="BULLISH" if advances>declines*1.25 else "BEARISH" if declines>advances*1.25 else "MIXED"
    data={
      "generated_at":datetime.now(timezone.utc).isoformat(),"timezone":"Asia/Kolkata",
      "as_of":max([x["date"] for x in analysed],default=None),
      "source":"TejHQ public NSE end-of-day OHLCV API; Yahoo Finance index chart where available",
      "data_type":"END_OF_DAY","disclaimer":"Signals are transparent technical rules, not machine-learning forecasts or guaranteed outcomes. Verify prices and corporate actions before trading.",
      "market":{"breadth":breadth,"advances":advances,"declines":declines,"stocks_covered":len(analysed),
        "nifty":index_chart("%5ENSEI"),"banknifty":index_chart("%5ENSEBANK")},
      "bullish":bullish[:12],"bearish":bearish[:12],"stocks":analysed,"errors":errors[:12]
    }
    with open("market-data.json","w",encoding="utf-8") as f:json.dump(data,f,ensure_ascii=False)
    print("IGRIS snapshot:",len(analysed),"of",len(SYMBOLS),"configured symbols; breadth",breadth,"as of",data["as_of"])
    if errors:
        print("DATA ERRORS:", json.dumps(errors, ensure_ascii=False))
    if len(analysed) < max(20, int(len(SYMBOLS) * 0.8)):
        raise RuntimeError(f"Insufficient market-data coverage: {len(analysed)}/{len(SYMBOLS)}. Refusing to publish an incomplete snapshot.")
if __name__=="__main__":main()
