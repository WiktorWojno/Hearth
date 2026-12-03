/* Build 54: continuing a reply starts its own bubble. */
const fs=require('fs');
const path=require('path');
const {JSDOM,VirtualConsole}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'..','www','index.html'),'utf8');
const out=[];const ok=(n,c)=>{out.push((c?'PASS ':'FAIL ')+n);if(!c)process.exitCode=1};
const wait=ms=>new Promise(r=>setTimeout(r,ms));

const errors=[];const vc=new VirtualConsole();
vc.on('jsdomError',e=>errors.push('jsdomError: '+e.message));
vc.on('error',(...a)=>errors.push('console.error: '+a.map(x=>x&&x.stack?x.stack:x).join(' ')));
const tiny='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const img='data:image/png;base64,'+tiny;
const seed={
 chars:[{id:'c1',name:'Aria',desc:'A forest spirit.',pers:'Quiet.',scen:'A glade.',first:'Hello, traveller.',alts:[],creator:'Mira',about:'A spirit.',tags:[],ex:'',sys:'',rag:'',img,banner:'',created:1,updated:2}],
 books:[],links:{c1:[]},personas:[{id:'p1',name:'Wanderer'}],
 chats:{c1:[
  {r:'u',t:'Tell me a story.',ts:1000},
  {r:'c',t:'Once upon a time,',ts:2000,s:['Once upon a time,'],i:0}
 ]},
 old:{},title:{c1:'A story'},memo:{c1:[]},cp:{c1:'p1'},act:{c1:3000},
 persona:'p1',provs:[],models:[],cfg:{auto:false,mem:{on:false}},
 look:{effect:'instant',speed:'instant'}
};
const dom=new JSDOM(html,{url:'http://localhost:8080/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
 w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder;
 w.matchMedia=w.matchMedia||(q=>({matches:false,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
 w.Element.prototype.scrollIntoView=()=>{};
 Object.defineProperty(w.navigator,'storage',{value:{persisted:async()=>false,persist:async()=>true},configurable:true});
 try{w.localStorage.setItem('hearth',JSON.stringify(seed))}catch(e){}
 w.fetch=async()=>({status:404,ok:false,headers:{get:()=>null},text:async()=>'no',json:async()=>({})});
}});
const d=dom.window.document,W=dom.window;
const click=el=>{if(!el)throw new Error('missing click target');el.dispatchEvent(new W.MouseEvent('click',{bubbles:true,cancelable:true}))};

(async()=>{
 ok('build 54 shipped',W.eval('VER')>=54&&/v:54,when/.test(html));
 ok('release notes describe separate continuations',/opens a new reply bubble/.test(html)&&/own New reply, Continue and Delete/.test(html));

 await wait(1200);
 // Keep generation deterministic and offline.
 W.resolve=()=>({url:'http://offline',key:'',fmt:'openai',model:'test-model',temp:.8,top:1,max:200,stop:[]});
 W.sem=async()=>null;
 const calls=[];
 W.llm=async(sys,msgs,on)=>{
  calls.push(msgs);
  const text=calls.length===1?' and they lived happily.':' and they lived even better.';
  on(text);
  return text;
 };
 W.eval("openChat('c1')");
 await wait(160);
 const first=W.eval("S.chats.c1[1].t");
 ok('the old reply starts in one bubble',W.eval('S.chats.c1.length')===2&&first==='Once upon a time,');

 // The Continue button starts a new reply bubble.
 click(d.querySelector('[data-a="cont"]'));
 await wait(300);
 ok('Continue adds a separate reply bubble',W.eval('S.chats.c1.length')===3);
 ok('the original reply is left alone',W.eval("S.chats.c1[1].t")==='Once upon a time,');
 ok('the new bubble holds only the continuation',W.eval("S.chats.c1[2].t")===' and they lived happily.');
 ok('the new bubble is marked as a continuation',W.eval('S.chats.c1[2].ct')===1);
 ok('the continuation has its own reply controls',!!d.querySelector('[data-a="cont"]')&&!!d.querySelector('[data-a="regen"]'));
 ok('the continuation keeps the message menu',!!d.querySelector('.msg[data-i="2"] .message-menu'));
 ok('continuation asks the model to carry on',/^\[Continue Aria’s last message/.test(calls[0]?.[calls[0].length-1]?.content||''));

 // New reply on that bubble produces another continuation version in place.
 click(d.querySelector('[data-a="regen"]'));
 await wait(300);
 ok('New reply keeps the same bubble',W.eval('S.chats.c1.length')===3);
 ok('New reply adds a swipe version',W.eval('S.chats.c1[2].s.length')===2&&W.eval('S.chats.c1[2].i')===1);
 ok('the regenerated version is a continuation',W.eval("S.chats.c1[2].t")===' and they lived even better.'&&W.eval('S.chats.c1[2].ct')===1);
 ok('regenerating a continuation asks the model to carry on',/^\[Continue Aria’s last message/.test(calls[1]?.[calls[1].length-1]?.content||''));
 const round=W.normalizeChatData(JSON.parse(JSON.stringify(W.chatArchive(W.eval('S.chars[0]')))));
 ok('chat archives keep continuation bubbles',round.msgs.length===3&&round.msgs[2].ct===1&&round.msgs[2].s.length===2);

 // The new bubble can be deleted on its own.
 click(d.querySelector('.msg[data-i="2"] .message-menu'));
 await wait(80);
 const del=d.querySelector('[data-a="del"][data-i="2"]');
 ok('the continuation menu offers Delete',!!del);
 click(del);
 await wait(120);
 ok('deleting the continuation leaves the reply before it',W.eval('S.chats.c1.length')===2&&W.eval("S.chats.c1[1].t")==='Once upon a time,');

 ok('no runtime errors',errors.length===0);
 if(errors.length)console.log(errors.join('\n'));
 console.log(out.join('\n'));
 console.log('\n'+out.filter(x=>x.startsWith('PASS')).length+'/'+out.length+' checks passed');
 setTimeout(()=>process.exit(out.some(x=>x.startsWith('FAIL'))?1:0),50);
})().catch(e=>{console.error('SUITE ERROR',e);process.exit(1)});
