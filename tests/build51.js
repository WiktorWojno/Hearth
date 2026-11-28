/* Build 51: characters leave Hearth as standard JSON or PNG cards. */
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
 chars:[{id:'c1',name:'Aria / Night',desc:'A forest spirit.',pers:'Quiet and watchful.',scen:'A moonlit glade.',first:'Hello, traveller.',alts:['The lanterns are lit.'],creator:'Mira',about:'A spirit of the old wood.',tags:['fantasy','forest'],ex:'Aria: Stay close.',sys:'Stay in character.',rag:'The wood remembers every promise.',img,banner:img,bgimg:img,bg:'img',fp:'mira/aria',site:'chub',created:1,updated:2}],
 books:[
  {id:'b1',name:'World',desc:'The old wood.',entries:[{name:'Lantern',keys:['lantern'],content:'Lanterns glow at dusk.',on:true,constant:false,sticky:1,delay:2,cooldown:3}]},
  {id:'b2',name:'Sea',entries:[{name:'Tide',keys:['tide'],content:'The tide turns at midnight.',on:false}]}
 ],
 links:{c1:['b1','b2']},personas:[{id:'p1',name:'Wanderer'}],
 chats:{c1:[{r:'c',t:'Hello, traveller.',ts:1}]},old:{},persona:'p1',provs:[],models:[],cfg:{auto:false}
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
const decodePng=arr=>{W.__out=Array.from(arr);return W.eval('b64json(pngText(Uint8Array.from(__out).buffer).chara)')};

(async()=>{
 // Static wiring.
 ok('build 51 shipped',W.eval('VER')>=51&&/v:51,when/.test(html));
 ok('release notes mention character export',/v:51,when/.test(html)&&/Export any character as a PNG card/.test(html));
 ok('character pages offer export',/data-a="cexp"/.test(html)&&/data-a="cexpjson"/.test(html)&&/data-a="cexppng"/.test(html));
 ok('export uses a standard V2 card',/spec:'chara_card_v2'/.test(html)&&/spec_version:'2.0'/.test(html));
 ok('PNG export embeds a character chunk',/pngSetText/.test(html)&&/'chara'/.test(html));
 ok('binary export writes base64 to Android storage',/data:bytesB64\(bytes\)/.test(html)&&/directory:'DOCUMENTS'/.test(html));
 ok('text and binary exports share the right data',/new File\(\[t\],n,\{type:mime\}\)/.test(html)&&/new File\(\[bytes\],n,\{type:mime\}\)/.test(html));

 await wait(1200);

 // Card shape and linked lorebooks.
 const card=JSON.parse(W.eval('JSON.stringify(charCard(S.chars[0]))'));
 ok('card has the V2 envelope',card.spec==='chara_card_v2'&&card.spec_version==='2.0');
 ok('card carries the character text',card.data.name==='Aria / Night'&&card.data.description==='A forest spirit.'&&
  card.data.personality==='Quiet and watchful.'&&card.data.scenario==='A moonlit glade.'&&
  card.data.first_mes==='Hello, traveller.'&&card.data.mes_example==='Aria: Stay close.'&&
  card.data.creator_notes==='A spirit of the old wood.'&&card.data.system_prompt==='Stay in character.');
 ok('card carries alternate greetings and tags',card.data.alternate_greetings[0]==='The lanterns are lit.'&&
  card.data.tags.includes('fantasy')&&card.data.creator==='Mira');
 ok('linked lorebooks are merged',card.data.character_book.entries.length===2&&
  card.data.character_book.entries[0].content==='Lanterns glow at dusk.'&&
  card.data.character_book.entries[1].content==='The tide turns at midnight.');
 ok('lorebook switches survive',card.data.character_book.entries[0].enabled===true&&
  card.data.character_book.entries[1].enabled===false);
 ok('lorebook timing survives',card.data.character_book.entries[0].extensions.hearth.sticky===1&&
  card.data.character_book.entries[0].extensions.hearth.delay===2&&
  card.data.character_book.entries[0].extensions.hearth.cooldown===3);
 ok('Hearth extras travel too',card.data.extensions.hearth.rag==='The wood remembers every promise.'&&
  card.data.extensions.hearth.bg==='img'&&card.data.extensions.hearth.fp==='mira/aria'&&
  card.data.extensions.hearth.img===img);
 ok('characters without books omit the book',W.eval("(()=>{const old=S.links.c1;S.links.c1=[];const c=charCard(S.chars[0]);S.links.c1=old;return !c.data.character_book})()"));

 // Filenames.
 const fn=W.safeFile('A/B\\C:*?"<>|','json');
 ok('filenames are safe',fn==='A-B-C-.json'&&!/[\\/:*?"<>|]/.test(fn));

 // PNG chunk injection and replacement.
 const png=Buffer.from(tiny,'base64');
 W.__png=Array.from(png);W.__card=JSON.stringify(card);
 const pngCard=Buffer.from(W.eval('Array.from(pngSetText(Uint8Array.from(__png),"chara",b64text(__card)))'));
 ok('PNG card contains its character data',decodePng(pngCard).data.name==='Aria / Night');
 ok('PNG card has one character chunk',(pngCard.toString('latin1').match(/chara/g)||[]).length===1);
 const newer={...card,data:{...card.data,name:'Aria at Dawn'}};
 W.__new=JSON.stringify(newer);
 const replaced=Buffer.from(W.eval('Array.from(pngSetText(Uint8Array.from(__out),"chara",b64text(__new)))'));
 ok('re-export replaces old PNG data',decodePng(replaced).data.name==='Aria at Dawn'&&
  (replaced.toString('latin1').match(/chara/g)||[]).length===1);

 // Export paths.
 let saved=[];
 W.dl=async(n,t,m)=>{saved.push({n,t,m})};
 W.dlBin=async(n,b,m)=>{saved.push({n,b,m})};
 await W.exportChar(W.eval('S.chars[0]'),'json');
 ok('JSON export is named and typed',saved[0]?.n==='Aria - Night.json'&&saved[0]?.m==='application/json');
 ok('JSON export parses back',JSON.parse(saved[0].t).data.name==='Aria / Night'&&
  JSON.parse(saved[0].t).data.character_book.entries.length===2);
 W.charPngBase=async()=>Uint8Array.from(png);
 await W.exportChar(W.eval('S.chars[0]'),'png');
 ok('PNG export is named and typed',saved[1]?.n==='Aria - Night.png'&&saved[1]?.m==='image/png');
 ok('PNG export contains the card',decodePng(saved[1].b).data.name==='Aria / Night');

 // The character page and chat options expose the same sheet.
 W.eval("V.tab='char';V.cd='c1';render()");
 const header=d.querySelector('header [data-a="cexp"]');
 ok('character page has an export button',!!header);
 click(header);
 ok('export sheet offers both formats',!!d.querySelector('[data-a="cexpjson"]')&&!!d.querySelector('[data-a="cexppng"]'));
 saved=[];click(d.querySelector('[data-a="cexpjson"]'));await wait(80);
 ok('export sheet saves JSON',saved.length===1&&saved[0].n==='Aria - Night.json');
 click(d.querySelector('header [data-a="cexp"]'));click(d.querySelector('[data-a="cexppng"]'));await wait(80);
 ok('export sheet saves PNG',saved.length===2&&saved[1].n==='Aria - Night.png');
 W.eval("openChat('c1')");await wait(120);
 click(d.querySelector('header [data-a="set"]'));
 ok('chat options link to character export',!!d.querySelector('.sheet [data-a="cexp"]'));

 // A JSON card imported into Hearth keeps the app-only fields and lorebook.
 W.eval("S.chars=[];S.books=[];S.links={};");
 W.addChar(card,'','','');
 ok('JSON import restores Hearth fields',W.eval('S.chars[0].rag')==='The wood remembers every promise.'&&
  W.eval('S.chars[0].banner')===img&&W.eval('S.chars[0].bg')==='img'&&W.eval('S.chars[0].fp')==='mira/aria');
 ok('JSON import restores the lorebook',W.eval('S.books.length')===1&&W.eval('S.books[0].entries.length')===2);

 ok('no runtime errors',errors.length===0);
 if(errors.length)console.log(errors.join('\n'));
 console.log(out.join('\n'));
 console.log('\n'+out.filter(x=>x.startsWith('PASS')).length+'/'+out.length+' checks passed');
 setTimeout(()=>process.exit(out.some(x=>x.startsWith('FAIL'))?1:0),50);
})().catch(e=>{console.error('SUITE ERROR',e);process.exit(1)});
