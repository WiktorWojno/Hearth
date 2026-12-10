/* Build 56: lorebooks export as World Info JSON or readable text. */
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
 books:[{id:'b1',name:'World',desc:'The old wood.',tags:['fantasy','forest'],cover:img,entries:[
  {name:'Lantern',keys:['lantern','glow'],content:'Lanterns glow at dusk.',on:true,constant:false,sticky:1,delay:2,cooldown:3},
  {name:'Tide',keys:['tide'],content:'The tide turns at midnight.',on:false,constant:true,sticky:0,delay:0,cooldown:0},
  {name:'Empty',keys:['none'],content:'',on:true,constant:false,sticky:0,delay:0,cooldown:0}
 ]}],
 links:{c1:['b1']},personas:[{id:'p1',name:'Wanderer'}],
 chats:{c1:[{r:'u',t:'Tell me a story.',ts:1000}]},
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
const ev=code=>W.eval(code);

(async()=>{
 ok('build 56 shipped',W.eval('VER')>=56&&/v:56,when/.test(html));
 ok('release notes describe lorebook export',/Lorebooks you can share/.test(html)&&/World Info JSON file/.test(html));
 ok('lorebook pages offer export',/data-a="bexp"/.test(html)&&/data-a="bexpjson"/.test(html)&&/data-a="bextxt"/.test(html));

 await wait(1200);
 W.resolve=()=>({url:'http://offline',key:'',fmt:'openai',model:'test-model',temp:.8,top:1,max:200,stop:[]});
 ev("V.bk='b1';V.tab='book';render()");
 await wait(120);
 ok('the lorebook page shows the export button',!!d.querySelector('[data-a="bexp"]'));
 click(d.querySelector('[data-a="bexp"]'));
 await wait(120);
 ok('export opens a format sheet',ev("V.sheet?.t")==='bexp'&&!!d.querySelector('[data-a="bexpjson"]')&&!!d.querySelector('[data-a="bextxt"]'));

 const json=JSON.parse(ev('JSON.stringify(bookJson(S.books[0]))'));
 ok('the JSON carries the book details',json.name==='World'&&json.description==='The old wood.'&&json.tags.join(',')==='fantasy,forest');
 ok('the JSON carries the entries and skips empty ones',json.entries.length===2&&json.entries[0].name==='Lantern'&&json.entries[1].name==='Tide');
 ok('keywords and content travel',json.entries[0].keys.join(',')==='lantern,glow'&&json.entries[0].content==='Lanterns glow at dusk.');
 ok('on/off and always-on switches travel',json.entries[0].enabled===true&&json.entries[1].enabled===false&&json.entries[1].constant===true);
 ok('Hearth timing travels',json.entries[0].sticky===1&&json.entries[0].delay===2&&json.entries[0].cooldown===3&&json.entries[0].extensions.hearth.cooldown===3);
 ok('the cover travels with the book',json.extensions.hearth.cover===img&&json.extensions.hearth.build===W.eval('VER'));

 // The same JSON imports back into a Hearth lorebook.
 W.__book=JSON.stringify(json);
 const rt=JSON.parse(ev("JSON.stringify(normBook(JSON.parse(__book),'World'))"));
 ok('the exported JSON imports back',rt.name==='World'&&rt.desc==='The old wood.'&&rt.tags.join(',')==='fantasy,forest');
 ok('a round trip keeps entries and timing',rt.entries.length===2&&rt.entries[0].content==='Lanterns glow at dusk.'&&
  rt.entries[0].sticky===1&&rt.entries[0].delay===2&&rt.entries[0].cooldown===3&&rt.entries[1].on===false);
 ok('a round trip keeps the cover',rt.cover===img);

 const text=ev('bookText(S.books[0])');
 ok('the text copy names the book',/^World\n/.test(text)&&/The old wood\./.test(text)&&/Tags: fantasy, forest/.test(text));
 ok('the text copy shows entries and keys',/1\. Lantern\nKeys: lantern, glow · On/.test(text)&&/Lanterns glow at dusk\./.test(text));
 ok('the text copy shows timing',/sticky 1 · delay 2 · cooldown 3/.test(text));
 ok('the text copy shows disabled entries',/2\. Tide\nKeys: Always on · Off/.test(text)&&/The tide turns at midnight\./.test(text));

 let saved=[];
 W.dl=async(n,t,m)=>{saved.push({n,t,m})};
 click(d.querySelector('[data-a="bexpjson"]'));
 await wait(120);
 ok('the JSON export is named and typed',saved.length===1&&saved[0].n==='World.json'&&saved[0].m==='application/json');
 ok('the saved JSON parses back',JSON.parse(saved[0].t).entries.length===2&&JSON.parse(saved[0].t).entries[0].content==='Lanterns glow at dusk.');

 click(d.querySelector('[data-a="bexp"]'));
 await wait(100);
 click(d.querySelector('[data-a="bextxt"]'));
 await wait(120);
 ok('the text export is named and typed',saved.length===2&&saved[1].n==='World notes.txt'&&saved[1].m==='text/plain');
 ok('the saved text is readable',/^World\n/.test(saved[1].t)&&/Lanterns glow at dusk\./.test(saved[1].t));

 ok('no runtime errors',errors.length===0);
 if(errors.length)console.log(errors.join('\n'));
 console.log(out.join('\n'));
 console.log('\n'+out.filter(x=>x.startsWith('PASS')).length+'/'+out.length+' checks passed');
 setTimeout(()=>process.exit(out.some(x=>x.startsWith('FAIL'))?1:0),50);
})().catch(e=>{console.error('SUITE ERROR',e);process.exit(1)});
