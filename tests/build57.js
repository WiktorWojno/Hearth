/* Build 57: faster rendering, targeted message patches and a shared database connection. */
const fs=require('fs');
const path=require('path');
const {JSDOM,VirtualConsole}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'..','www','index.html'),'utf8');
const lan=fs.readFileSync(path.join(__dirname,'..','www','lan-sync.js'),'utf8');
const sw=fs.readFileSync(path.join(__dirname,'..','www','sw.js'),'utf8');
const pkg=fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8');
const out=[];const ok=(n,c)=>{out.push((c?'PASS ':'FAIL ')+n);if(!c)process.exitCode=1};
const wait=ms=>new Promise(r=>setTimeout(r,ms));

const errors=[];const vc=new VirtualConsole();
vc.on('jsdomError',e=>errors.push('jsdomError: '+e.message));
vc.on('error',(...a)=>errors.push('console.error: '+a.map(x=>x&&x.stack?x.stack:x).join(' ')));
const base=1700000000000;
const msgs=[];
for(let i=0;i<16;i++){
 if(i===3)msgs.push({r:'c',t:'We found the needle by the lantern.',ts:base+i*1000});
 else if(i%2===0)msgs.push({r:'u',t:'Tell me more about the forest '+i+'.',ts:base+i*1000});
 else msgs.push({r:'c',t:'The lanterns flicker softly '+i+'.',ts:base+i*1000,s:['The lanterns flicker softly '+i+'.','Another reply '+i],i:0});
}
msgs[15]={r:'c',t:'The lanterns flicker.',ts:base+15000,s:['The lanterns flicker.','Another flicker.'],i:0};
const seed={
 chars:[{id:'c1',name:'Aria',desc:'A forest spirit.',pers:'Quiet.',scen:'A glade.',first:'Hello, traveller.',alts:[],creator:'Mira',about:'A spirit.',tags:[],ex:'',sys:'',rag:'',img:'',banner:'',created:1,updated:2}],
 books:[],links:{c1:[]},personas:[{id:'p1',name:'Wanderer'}],
 chats:{c1:msgs},old:{},title:{c1:'A story'},memo:{c1:[]},cp:{c1:'p1'},act:{c1:3000},
 persona:'p1',provs:[],models:[],cfg:{auto:false,mem:{on:false},html:true},
 look:{effect:'instant',speed:'instant',times:true,whoOp:0}
};
const dom=new JSDOM(html,{url:'http://localhost:8080/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
 w.matchMedia=w.matchMedia||(q=>({matches:false,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
 w.Element.prototype.scrollIntoView=()=>{};
 Object.defineProperty(w.navigator,'storage',{value:{persisted:async()=>false,persist:async()=>true},configurable:true});
 try{w.localStorage.setItem('hearth',JSON.stringify(seed))}catch(e){}
 w.fetch=async()=>({status:404,ok:false,headers:{get:()=>null},text:async()=>'no',json:async()=>({})});
}});
const d=dom.window.document,W=dom.window;
const ev=code=>W.eval(code);
const click=el=>{if(!el)throw new Error('missing click target');el.dispatchEvent(new W.MouseEvent('click',{bubbles:true,cancelable:true}))};

(async()=>{
 ok('build 57 shipped',ev('VER')>=57&&/v:57,when/.test(html));
 ok('release notes describe the speed work',/A lighter, quicker Hearth/.test(html)&&/patch only the messages/i.test(html));
 ok('service worker cache is bumped',/const K='hearth-v8'/.test(sw));
 ok('the test chain runs build 57',/tests\/build57\.js/.test(pkg));

 await wait(1200);

 // Markdown cache and parser fast path.
 const RealDOMParser=W.DOMParser;let parses=0;
 W.DOMParser=class extends RealDOMParser{parseFromString(...args){parses++;return super.parseFromString(...args)}};
 ev("window.__rich=(t,keep)=>rich(t,keep);window.__richFull=t=>{const b=new DOMParser().parseFromString('<body>'+mdBlocks(t),'text/html').body;clean(b);md(b);return b.innerHTML}");
 ev('RICHC.clear()');parses=0;
 const a=W.__rich('**Cached bold**'),b=W.__rich('**Cached bold**');
 ok('rich markup is cached',a===b&&/<b>Cached bold<\/b>/.test(a)&&parses===1);
 W.__rich('**No store**',false);
 ok('streaming markup is not stored',parses===2&&ev("RICHC.has('**No store**')")===false);
 const c=W.__rich('**No store**');
 ok('uncached markup parses on demand',/<b>No store<\/b>/.test(c)&&parses===3);

 ev('S.cfg.html=false');
 const cacheSize=ev('RICHC.size'),off=W.__rich('**Off html**');
 ev('S.cfg.html=true');
 ok('HTML off bypasses and does not fill the cache',off==='**Off html**'&&ev('RICHC.size')===cacheSize&&ev("RICHC.has('**Off html**')")===false);

 ev('RICHC.clear()');parses=0;
 const plain='A quiet morning by the river.\nNo markup here.';
 const plainOut=W.__rich(plain,false);
 ok('plain prose skips the HTML parser',parses===0&&plainOut===plain+'\n');
 const safe=['plain words','quotes "double" \'single\'','line\nbreak\nend','emoji 😀 中文','{{user}} meets {{char}}'];
 ok('safe prose stays on the fast path',safe.every(t=>{parses=0;W.__rich(t,false);return parses===0}));
 const corpus=['plain words','spaced  words\tand tabs','quotes "double" \'single\'','line\nbreak\nend','a & b < c > d','nbsp\u00a0gap','carriage\r\nreturn','1. list item','- bullet item','+ plus item','# Heading','> quote','---','**bold** *italic*','~~strike~~','`code`','[label](https://example.com)','<b>raw html</b>','emoji 😀 中文','{{user}} meets {{char}}','#hash not heading'];
 ok('rich output matches the parser for plain and markdown',corpus.every(t=>W.__rich(t,false)===W.__richFull(t)));

 ev('RICHC.clear()');
 for(let i=0;i<340;i++)W.__rich('cache probe '+i);
 const sz=ev('RICHC.size');
 ok('rich cache stays bounded',sz<=300&&sz<340&&ev("RICHC.has('cache probe 339')")&&!ev("RICHC.has('cache probe 0')"));

 // Message time cache.
 ev('TIMEC.clear()');
 ok('timestamps are formatted once',ev('fmtTime(1700000000000)===fmtTime(1700000000000)')&&ev("fmtTime(1700000000000).t.length>0"));
 ok('invalid timestamps stay empty',ev("fmtTime('not-a-time')===null"));
 ev('for(let i=0;i<340;i++)fmtTime(1700000000000+i)');
 ok('timestamp cache stays bounded',ev('TIMEC.size<=300')&&ev('TIMEC.size<340'));

 // Chat rendering: reuse, patch changes and listener persistence.
 ev("openChat('c1')");await wait(120);
 const main=d.querySelector('main'),hd=d.querySelector('#hd'),cb=d.querySelector('#cb');
 const firstMsg=d.querySelector('.msg[data-i="0"]'),secondMsg=d.querySelector('.msg[data-i="1"]');
 ok('chat opens with its message window',d.querySelectorAll('main .msg').length===16);
 parses=0;ev('render()');
 ok('same-screen chat reuses header and message DOM',d.querySelector('#hd')===hd&&d.querySelector('#cb')===cb&&d.querySelector('main')===main&&d.querySelector('.msg[data-i="0"]')===firstMsg&&d.querySelector('.msg[data-i="1"]')===secondMsg);
 ok('unchanged chat redraw does no markup parsing',parses===0);

 const keep=d.querySelector('.msg[data-i="1"]');
 ev("S.chats.c1[2].t='A newly changed line.';render()");
 ok('direct message edits refresh only that message',/A newly changed line\./.test(d.querySelector('.msg[data-i="2"] .bub')?.textContent||'')&&d.querySelector('.msg[data-i="1"]')===keep&&parses===0);

 const lastIdx=ev('S.chats.c1.length-1');
 parses=0;ev(`V.edit=${lastIdx};render()`);
 ok('opening message actions patches only that message',!!d.querySelector(`.tools [data-a="branch"][data-i="${lastIdx}"]`)&&d.querySelector('.msg[data-i="1"]')===keep&&parses===0);
 const editedNode=d.querySelector(`.msg[data-i="${lastIdx}"]`);
 ev('V.edit=null;render()');
 ok('closing message actions patches back cleanly',!d.querySelector('[data-a="branch"]')&&d.querySelector(`.msg[data-i="${lastIdx}"]`)!==editedNode&&d.querySelector('.msg[data-i="1"]')===keep);

 ev('render()');
 click(d.querySelector('.msg[data-i="4"] .bub'));
 ok('message clicks still work after skipped redraws',ev('V.edit')===4&&!!d.querySelector('[data-a="branch"][data-i="4"]'));
 click(d.querySelector('.msg[data-i="4"] .bub'));
 ok('message actions close again',ev('V.edit')===null&&!d.querySelector('[data-a="branch"][data-i="4"]'));

 const oldFirst=d.querySelector('.msg[data-i="0"]');
 ev('S.look.times=false;render()');
 ok('hiding timestamps redraws the message list without metadata',!d.querySelector('.mmeta')&&d.querySelector('.msg[data-i="0"]')!==oldFirst);
 ev('S.look.times=true;render()');
 ok('timestamps return when shown again',d.querySelectorAll('.mmeta').length>0);

 ev("V.shown='Partial **stream** text';upd()");
 ok('streaming invalidates the chat cache',ev("document.querySelector('main')._r===null")&&/Partial/.test(d.querySelector(`.msg[data-i="${lastIdx}"] .bub`)?.textContent||''));
 ev('V.shown=null;render()');
 ok('the full message returns after streaming',/The lanterns flicker\./.test(d.querySelector(`.msg[data-i="${lastIdx}"] .bub`)?.textContent||''));

 ev("V.sheet={t:'find'};V.fq='needle';V.fcur=0;render()");
 ok('find highlights its match',d.querySelector('mark.fhit')?.textContent==='needle'&&d.querySelector('.msg.cur')?.dataset.i==='3');
 ev('render()');
 ok('find highlights survive a skipped chat redraw',d.querySelectorAll('mark.fhit').length===1&&d.querySelector('.msg.cur')?.dataset.i==='3');
 click(d.querySelector('#sh [data-a="close"]'));
 ok('closing find clears highlights',!d.querySelector('main mark.fhit')&&!d.querySelector('main .msg.cur')&&ev('V.fq')===''&&ev('V.findMarks')===false);

 // Non-chat views reuse DOM too.
 click(d.querySelector('header [data-a="back"]'));await wait(80);
 const homeMain=d.querySelector('#v main'),homeRow=d.querySelector('#v .row');
 ok('leaving chat returns home',ev('V.chat')===null&&!!homeRow);
 ev('render()');
 ok('unchanged home redraw reuses its DOM',d.querySelector('#v main')===homeMain&&d.querySelector('#v .row')===homeRow);
 ev("V.tab='chars';render()");
 ok('switching tabs draws the new screen',d.querySelector('#v main')!==homeMain&&ev('V.tab')==='chars');

 // Shared IndexedDB connection.
 const stores=new Map();let opens=0,lastDb=null,failNext=false;
 const fakeIDB={open(){
  opens++;
  const req={result:null,error:null,onupgradeneeded:null,onsuccess:null,onerror:null};
  setTimeout(()=>{
   const db={closed:false,onversionchange:null,onclose:null,
    objectStoreNames:{contains:n=>stores.has(n)},
    createObjectStore(n){if(!stores.has(n))stores.set(n,new Map())},
    close(){if(db.closed)return;db.closed=true;try{db.onclose?.()}catch(e){}},
    transaction(n){
     if(db.closed)throw Error('closed');
     if(failNext){failNext=false;throw Error('tx failed')}
     if(!stores.has(n))throw Error('missing store');
     const map=stores.get(n),tx={error:null,oncomplete:null,onerror:null,onabort:null,
      objectStore(){return{
       get(k){return{result:map.get(k)}},
       put(v,k){map.set(k,v);return{result:k}},
       delete(k){map.delete(k);return{result:undefined}}
      }}};
     setTimeout(()=>{try{tx.oncomplete?.()}catch(e){}},0);
     return tx;
    }};
   lastDb=db;req.result=db;
   try{req.onupgradeneeded?.()}catch(e){}
   req.onsuccess?.();
  },0);
  return req;
 }};
 Object.defineProperty(W,'indexedDB',{value:fakeIDB,configurable:true,writable:true});
 await W.eval("idbRaw('probe',42)");
 const firstRead=await W.eval("idbRaw('probe')"),secondRead=await W.eval("idbRaw('probe')");
 ok('database reads and writes share one connection',firstRead===42&&secondRead===42&&opens===1);
 lastDb.onversionchange?.();
 const afterVersion=await W.eval("idbRaw('probe')");
 ok('a version change resets the shared connection',afterVersion===42&&opens===2);
 failNext=true;let failed=false;
 try{await W.eval("idbRaw('bad',1)")}catch(e){failed=true}
 const afterFail=await W.eval("idbRaw('probe')");
 ok('a failed transaction resets the shared connection',failed&&afterFail===42&&opens===3);
 ok('LAN sync keeps the shared database connection open',/async function take\([\s\S]*?await idb\(\)/.test(lan)&&!/db\.close\(\)/.test(lan));

 ok('no runtime errors',errors.length===0);
 if(errors.length)console.log(errors.join('\n'));
 console.log(out.join('\n'));
 console.log('\n'+out.filter(x=>x.startsWith('PASS')).length+'/'+out.length+' checks passed');
 setTimeout(()=>process.exit(out.some(x=>x.startsWith('FAIL'))?1:0),50);
})().catch(e=>{console.error('SUITE ERROR',e);process.exit(1)});
