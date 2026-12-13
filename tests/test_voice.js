'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const scriptStart = html.indexOf('<script>');
const scriptEnd = html.indexOf('</script>', scriptStart);
assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, 'inline application script exists');
const script = html.slice(scriptStart + 8, scriptEnd);

class Element {
  constructor(id) {
    this.id=id; this.value=''; this.textContent=''; this.innerHTML='';
    this.className=''; this.hidden=false; this.disabled=false;
    this.style={}; this.handlers={};
    const classes=new Set(); this.classList={add:x=>classes.add(x),remove:x=>classes.delete(x),toggle:(x,force)=>{if(force===undefined)force=!classes.has(x);if(force)classes.add(x);else classes.delete(x);return force},contains:x=>classes.has(x)};
  }
  addEventListener(name, fn) { this.handlers[name]=fn; }
  fire(name, event={}) { if(this.handlers[name]) this.handlers[name](event); }
}
const elements=new Map();
const getElementById=id=>{if(!elements.has(id))elements.set(id,new Element(id));return elements.get(id)};
const recognitions=[];
class MockRecognition {
  constructor(){this.started=false;this.stopped=false;recognitions.push(this);}
  start(){this.started=true;}
  stop(){this.stopped=true;}
}
class MockUtterance { constructor(text){this.text=text;this.rate=1;this.pitch=1;this.volume=1;} }
const utterances=[];
const speech={getVoices:()=>[],cancel:()=>{},resume:()=>{},speak:u=>utterances.push(u)};
const marketData={
  generated_at:'2026-12-13T00:00:00Z',as_of:'2026-12-11',exchange_as_of:{NSE:'2026-12-11',BSE:'2026-12-11'},
  market:{breadth:'BEARISH',advances:10,declines:20,unchanged:2,stocks_covered:32,nse_covered:20,bse_covered:12,technical_stocks_covered:1,nifty:{last:26000,change_pct:-0.5,bias:'BEARISH'},banknifty:{last:59000,change_pct:-0.4,bias:'MIXED'}},
  stocks:[{exchange:'NSE',symbol:'RELIANCE',close:1500,change_pct:1.2,direction:'BULLISH',rsi14:60,score:3,long:{trigger:1510,stop:1490,target1:1540,target2:1560},bearish:{trigger:1490,stop:1510,target1:1460,target2:1440},support:1480,resistance:1520,setup_strength:67,relative_volume:1.3,atr14:20,reasons:[]}],
  top_gainers:[{symbol:'RELIANCE',change_pct:1.2,direction:'BULLISH'}],top_losers:[{symbol:'TCS',change_pct:-2.2,direction:'BEARISH'}],
  bullish:[],bearish:[]
};
const context={
  console,Date,Math,Number,String,Array,Object,RegExp,JSON,Promise,
  document:{visibilityState:'visible',getElementById,querySelectorAll:()=>[],addEventListener:()=>{}},
  window:{SpeechRecognition:MockRecognition,speechSynthesis:speech,localStorage:{getItem:key=>'false',setItem:()=>{}},addEventListener:()=>{}},
  SpeechRecognition:MockRecognition,SpeechSynthesisUtterance:MockUtterance,speechSynthesis:speech,
  fetch:async url=>({ok:true,json:async()=>url.includes('market-data')?marketData:{items:[]}}),
  setInterval:()=>0,setTimeout:()=>1,clearTimeout:()=>{},
};
vm.createContext(context);
vm.runInContext(script,context,{timeout:3000});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const speechResult=transcript=>({resultIndex:0,results:[Object.assign([{transcript}],{isFinal:true})]});

(async()=>{
  await tick();
  assert.equal(utterances.length,0,'page load does not attempt autoplay speech without a user gesture');
  assert.equal(recognitions.length,0,'microphone waits for explicit user activation');
  getElementById('voiceEnable').fire('click');
  assert.equal(utterances[0].text,'IGRIS online. Voice output is ready, Boss.','explicit voice activation primes phone audio');
  utterances[0].onend();
  assert.equal(recognitions.length,1,'saved voice preference auto-starts wake listener after voice priming');
  assert.equal(getElementById('igrisDock').classList.contains('active'),true,'compact red IGRIS orb appears in standby');
  recognitions[0].onresult(speechResult('IGRIS BRO'));
  assert.equal(utterances.length,1,'speech waits until the microphone session ends naturally');
  recognitions[0].onend();
  assert.equal(utterances.at(-1).text,'At your service, Boss. What do you need?','IGRIS BRO wake phrase gets acknowledgement');
  assert.equal(recognitions[0].stopped,false,'recognition is not forcibly stopped before speech playback');
  assert.equal(utterances.at(-1).volume,1,'speech playback uses full phone output volume');
  assert.equal(utterances.at(-1).rate,1.02,'speech playback uses a clearer, faster voice rate');
  assert.equal(getElementById('igrisOverlay').classList.contains('active'),true,'IGRIS popup appears after wake phrase');
  utterances.at(-1).onend();
  assert.equal(recognitions.length,2,'assistant listens for a question after wake acknowledgement');
  recognitions[1].onresult(speechResult('what is NIFTY trend'));
  assert.equal(utterances.length,2,'answer waits for natural microphone session end');
  recognitions[1].onend();
  await tick();
  assert.match(utterances.at(-1).text,/BEARISH/,'assistant answers from loaded market data');
  utterances.at(-1).onend();
  assert.equal(recognitions.length,3,'assistant returns to wake-word standby after speaking');
  assert.equal(getElementById('voiceEnable').hidden,true,'microphone remains enabled in standby');
  assert.equal(getElementById('igrisDock').classList.contains('active'),true,'IGRIS orb returns to standby after answer');
  getElementById('igrisClose').fire('click');
  assert.equal(getElementById('voiceEnable').hidden,false,'manual stop returns the enable control');
  console.log('Voice smoke test passed: user activation -> audio priming -> wake phrase -> natural microphone end -> spoken answer -> standby orb.');
})().catch(error=>{console.error(error);process.exitCode=1;});
