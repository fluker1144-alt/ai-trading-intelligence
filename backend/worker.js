const PROVIDER = "https://stock.indianapi.in";
const ORIGIN = "https://fluker1144-alt.github.io";

function response(data, status=200, origin=ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "content-type",
      "vary": "Origin"
    }
  });
}
function num(v) { const n=Number(String(v ?? "").replace(/,/g,"")); return Number.isFinite(n)?n:null; }
function arr(v) { return Array.isArray(v)?v:[]; }
function mean(a) { return a.length?a.reduce((s,x)=>s+x,0)/a.length:null; }
function sma(a,n) { return a.length>=n?mean(a.slice(-n)):null; }
function rsi(a,n=14) {
  if(a.length<n+1)return null;
  let gain=0,loss=0;
  for(let i=a.length-n;i<a.length;i++){const d=a[i]-a[i-1];if(d>0)gain+=d;else loss-=d;}
  if(loss===0)return 100;
  return 100-(100/(1+gain/loss));
}
function analyze(row, history, exchange) {
  const ds=arr(history?.datasets);
  const priceSet=ds.find(d=>/price/i.test(String(d.metric||"")+" "+String(d.label||"")));
  const closes=arr(priceSet?.values).map(x=>num(Array.isArray(x)?x[1]:null)).filter(x=>x!==null&&x>0);
  if(closes.length<55)return null;
  const last=closes.at(-1), prev=closes.at(-2);
  const s50=sma(closes,50),s200=sma(closes,200),strength=rsi(closes);
  if(s50===null||s200===null||strength===null)return null;
  const recent=closes.slice(-21,-1),hi=Math.max(...recent),lo=Math.min(...recent);
  const returns=[];
  for(let i=Math.max(1,closes.length-15);i<closes.length;i++)returns.push(Math.abs((closes[i]-closes[i-1])/closes[i-1]));
  const risk=Math.max(last*(mean(returns)||0.012)*1.5,last*0.008);
  const isBuy=last>hi&&last>s50&&s50>s200&&strength>=50&&strength<=72&&last>prev;
  const isSell=last<lo&&last<s50&&s50<s200&&strength<=50&&strength>=28&&last<prev;
  if(!isBuy&&!isSell)return null;
  const entry=last;
  const stop=isBuy?entry-risk:entry+risk;
  const target1=isBuy?entry+risk:entry-risk;
  const target2=isBuy?entry+2*risk:entry-2*risk;
  // Estimated support/resistance bands from recent daily closes only.
  // These are not order-book levels or evidence of institutional orders.
  const zoneWidth=Math.max((hi-lo)*0.12,last*0.003);
  const demand={low:Number(lo.toFixed(2)),high:Number((lo+zoneWidth).toFixed(2))};
  const supply={low:Number((hi-zoneWidth).toFixed(2)),high:Number(hi.toFixed(2))};
  const sessionHigh=num(row.high),sessionLow=num(row.low),livePrice=num(row.price);
  let liquiditySweep="unavailable; provider OHLC fields missing";
  if(sessionHigh!==null&&livePrice!==null&&sessionHigh>hi&&livePrice<hi)liquiditySweep="possible upper sweep; current price returned below prior closing-range high";
  else if(sessionLow!==null&&livePrice!==null&&sessionLow<lo&&livePrice>lo)liquiditySweep="possible lower sweep; current price returned above prior closing-range low";
  else if(sessionHigh!==null&&sessionLow!==null&&livePrice!==null)liquiditySweep="no sweep condition identified in the latest provider snapshot";
  const symbol=String(row.ticker_id||row.ticker||row.ric||"").replace(/\.(NS|BO)$/i,"");
  return {
    symbol, name:row.company_name||row.company||symbol, exchange,
    direction:isBuy?"BULLISH":"BEARISH", close:last,
    change_pct:num(row.percent_change??row.percent_change)??0,
    date:row.date||row.time||"Latest provider update",
    score:Math.round(Math.abs((last/s50-1)*100)*10+Math.abs(strength-50)),
    rsi14:Number(strength.toFixed(1)),
    long:isBuy?{trigger:entry,stop,target1,target2}:null,
    bearish:isSell?{trigger:entry,stop,target1,target2}:null,
    indicators:{sma50:Number(s50.toFixed(2)),sma200:Number(s200.toFixed(2)),rsi14:Number(strength.toFixed(1)),breakout:isBuy?"20-session closing high":"20-session closing low"},
    structure:{
      demand,supply,
      structure:isBuy?"Close above prior 20-session closing range": "Close below prior 20-session closing range",
      basis:"20-session daily closing prices",
      liquidity_sweep:liquiditySweep
    },
    source:"Indian API historical price series"
  };
}
async function provider(path,key,mode,workerUrl) {
  const url=PROVIDER+path;
  const cacheKey=new Request(new URL("/__igris_cache/"+mode+"/"+encodeURIComponent(path),workerUrl).toString(),{method:"GET"});
  const cache=caches.default;
  const cached=await cache.match(cacheKey);
  if(cached)return cached.json();
  const res=await fetch(url,{headers:{"X-Api-Key":key,"Accept":"application/json"}});
  const body=await res.text();
  if(!res.ok)throw new Error("Market provider returned HTTP "+res.status);
  let parsed;try{parsed=JSON.parse(body)}catch{throw new Error("Market provider returned invalid JSON")}
  await cache.put(cacheKey,new Response(body,{headers:{"content-type":"application/json","cache-control":"public, max-age=300"}}));
  return parsed;
}
function normalizeIndexList(raw) {
  const rows=arr(raw?.indices||raw?.data||raw?.market_indices||raw);
  const find=(test)=>{
    const row=rows.find(x=>test(String(x.name||x.indexName||x.index_name||"").toUpperCase()));
    if(!row)return null;
    const last=num(row.price??row.last??row.lastPrice??row.currentValue);
    const pct=num(row.percentChange??row.percent_change??row.change_pct);
    if(last===null||pct===null)return null;
    return {last,change_pct:pct,bias:pct>0?"BULLISH":pct<0?"BEARISH":"NEUTRAL",net_change:num(row.netChange??row.net_change)};
  };
  return {
    nifty:find(n=>n.includes("NIFTY 50")&&!n.includes("NEXT")),
    banknifty:find(n=>n.includes("NIFTY BANK")||n.includes("BANK NIFTY"))
  };
}
function modeKey(url,env) {
  const mode=url.searchParams.get("mode")==="personal"?"personal":"public";
  if(mode==="personal")return {mode,key:env.INDIANAPI_PERSONAL_KEY||"",enabled:!!env.INDIANAPI_PERSONAL_KEY};
  const enabled=env.PUBLIC_DISPLAY_APPROVED==="true"&&!!env.INDIANAPI_PUBLIC_KEY;
  return {mode,key:enabled?env.INDIANAPI_PUBLIC_KEY:"",enabled};
}
export default {
 async fetch(request,env) {
  const url=new URL(request.url);
  const origin=request.headers.get("Origin")||ORIGIN;
  const allowed=(origin===ORIGIN||origin==="http://localhost:8788"||origin===env.EXTRA_ALLOWED_ORIGIN);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-origin":allowed?origin:"null","access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"content-type, authorization","vary":"Origin"}});
  if(!allowed)return response({error:"Origin not allowed"},403,"null");
  if(url.pathname==="/health")return response({service:"IGRIS market API",personalEnabled:!!env.INDIANAPI_PERSONAL_KEY,publicEnabled:env.PUBLIC_DISPLAY_APPROVED==="true"&&!!env.INDIANAPI_PUBLIC_KEY,publicApprovalRequired:true,provider:"Indian API"},200,origin);
  if(!url.pathname.startsWith("/api/"))return response({error:"Not found"},404,origin);
  const access=modeKey(url,env);
  if(access.mode==="personal"&&(!env.PERSONAL_ACCESS_TOKEN||request.headers.get("Authorization")!=="Bearer "+env.PERSONAL_ACCESS_TOKEN))return response({error:"Personal mode requires your private IGRIS access token.",code:"PERSONAL_AUTH_REQUIRED"},401,origin);
  if(!access.enabled)return response({error:access.mode==="public"?"Public market data is disabled until the provider confirms public display rights and the public key is configured.":"Personal market-data key is not configured on the server.",code:"DATA_ACCESS_NOT_CONFIGURED",mode:access.mode},503,origin);
  try {
   if(url.pathname==="/api/market"){
    const [raw,rawIndices,rawNseActive,rawBseActive]=await Promise.all([
      provider("/trending",access.key,access.mode,request.url),
      provider("/indices",access.key,access.mode,request.url).catch(()=>null),
      provider("/NSE_most_active",access.key,access.mode,request.url).catch(()=>[]),
      provider("/BSE_most_active",access.key,access.mode,request.url).catch(()=>[])
    ]);
    const indices=normalizeIndexList(rawIndices);
    const trend=raw.trending_stocks||raw;
    const gainers=arr(trend.top_gainers),losers=arr(trend.top_losers);
    const nseActive=arr(rawNseActive?.NSE_most_active||rawNseActive?.data||rawNseActive);
    const bseActive=arr(rawBseActive?.BSE_most_active||rawBseActive?.data||rawBseActive);
    const candidates=[...gainers.slice(0,5).map(x=>({...x,_exchange:String(x.exchange_type||"NSE").toUpperCase().includes("BSE")?"BSE":"NSE"})),...losers.slice(0,5).map(x=>({...x,_exchange:String(x.exchange_type||"NSE").toUpperCase().includes("BSE")?"BSE":"NSE"}))];
    const setups=[];
    for(const row of candidates.slice(0,Number(env.MAX_TECHNICAL_SCAN||10))){
      const symbol=String(row.ric||row.ticker||row.ticker_id||row.company_name||"");
      if(!symbol)continue;
      try{
       const h=await provider("/historical_data?stock_name="+encodeURIComponent(row.company_name||row.company||symbol)+"&symbol="+encodeURIComponent(symbol)+"&period=1yr&filter=price",access.key,access.mode,request.url);
       const signal=analyze(row,h,row._exchange);
       if(signal)setups.push(signal);
      }catch(e){/* one missing history series must not break the entire market response */}
    }
    const marketRows=[
      ...gainers,...losers,
      ...nseActive.map(x=>({...x,exchange_type:"NSE"})),
      ...bseActive.map(x=>({...x,exchange_type:"BSE"}))
    ];
    const stockMap=new Map();
    for(const x of marketRows){
      const exchange=String(x.exchange_type||"NSE").toUpperCase().includes("BSE")?"BSE":"NSE";
      const symbol=String(x.ticker_id||x.ticker||x.ric||"").replace(/\.(NS|BO)$/i,"");
      if(!symbol)continue;
      const key=exchange+":"+symbol;
      const row={
        symbol,name:x.company_name||x.company||x.name||symbol,exchange,
        close:num(x.price??x.ltp??x.close),change_pct:num(x.percent_change??x.percent_change??x.day_change_percent??x.change_percent)??0,
        volume:num(x.volume)||0,turnover:num(x.turnover)||0,date:x.date||x.time||x.timestamp||"",
        overall_rating:x.overall_rating||"",short_term_trends:x.short_term_trends||x.short_term_trend||"",
        long_term_trends:x.long_term_trends||x.long_term_trend||"",series:x.series||""
      };
      const previous=stockMap.get(key);
      stockMap.set(key,previous?{...previous,...Object.fromEntries(Object.entries(row).filter(([,v])=>v!==null&&v!==""&&v!==0))}:row);
    }
    const stocks=[...stockMap.values()].sort((a,b)=>a.exchange.localeCompare(b.exchange)||a.symbol.localeCompare(b.symbol));
    const bullish=setups.filter(x=>x.direction==="BULLISH"),bearish=setups.filter(x=>x.direction==="BEARISH");
    const advances=stocks.filter(x=>x.change_pct>0).length,declines=stocks.filter(x=>x.change_pct<0).length;
    return response({mode:access.mode,provider:"Indian API",updated_at:new Date().toISOString(),data_type:"provider live snapshot; delayed/availability depends on plan",market:{breadth:advances>declines?"BULLISH":declines>advances?"BEARISH":"NEUTRAL",advances,declines,stocks_covered:stocks.length,nse_covered:stocks.filter(x=>x.exchange==="NSE").length,bse_covered:stocks.filter(x=>x.exchange==="BSE").length,technical_stocks_covered:candidates.length,nse_active_records:nseActive.length,bse_active_records:bseActive.length},stocks,bullish,bearish,top_gainers:stocks.filter(x=>x.change_pct>0).sort((a,b)=>b.change_pct-a.change_pct).slice(0,10),top_losers:stocks.filter(x=>x.change_pct<0).sort((a,b)=>a.change_pct-b.change_pct).slice(0,10),indices,limitations:["Coverage merges provider gainers, losers and NSE/BSE most-active lists; it is broader than trending alone but is not a complete NSE+BSE security master.","Signals require sufficient historical prices and use a transparent rule-based breakout model, not machine-learning probability.","Quotes can be delayed, stale or unavailable. Exchange-list metadata and full-universe historical scanning are not included in this endpoint."]},200,origin);
   }
   if(url.pathname==="/api/news"){
    const raw=await provider("/news",access.key,access.mode,request.url);
    return response({mode:access.mode,updated_at:new Date().toISOString(),items:arr(raw.news||raw.items||raw).slice(0,30)},200,origin);
   }
   if(url.pathname==="/api/company"){
    const symbol=(url.searchParams.get("symbol")||"").trim();
    if(!symbol||symbol.length>40||!/^[A-Za-z0-9&._ -]+$/.test(symbol))return response({error:"A valid stock symbol is required"},400,origin);
    const raw=await provider("/stock?name="+encodeURIComponent(symbol),access.key,access.mode,request.url);
    return response({mode:access.mode,symbol,company:raw.companyName||symbol,currentPrice:raw.currentPrice||null,percentChange:raw.percentChange??null,recentNews:arr(raw.recentNews).slice(0,20)},200,origin);
   }
   return response({error:"Not found"},404,origin);
  }catch(error){return response({error:error.message||"Provider request failed",mode:access.mode},502,origin)}
 }
};
