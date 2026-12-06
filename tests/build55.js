/* Build 55: imports preview what will be applied. */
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
 persona:'p1',provs:[],models:[],cfg:{auto:false,mem:{on:false},sys:''},
 look:{effect:'instant',speed:'instant'}
};
const dom=new JSDOM(html,{url:'http://localhost:8080/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
 w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder;
 w.matchMedia=w.matchMedia||(q=>({matches:false,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
 w.Element.prototype.scrollIntoView=()=>{};
 const readText=function(){return new Promise((res,rej)=>{const r=new w.FileReader();r.onload=()=>res(String(r.result));r.onerror=()=>rej(r.error);r.readAsText(this)})};
 w.File.prototype.text=readText;w.Blob.prototype.text=readText;
 Object.defineProperty(w.navigator,'storage',{value:{persisted:async()=>false,persist:async()=>true},configurable:true});
 try{w.localStorage.setItem('hearth',JSON.stringify(seed))}catch(e){}
 w.fetch=async()=>({status:404,ok:false,headers:{get:()=>null},text:async()=>'no',json:async()=>({})});
}});
const d=dom.window.document,W=dom.window;
const click=el=>{if(!el)throw new Error('missing click target');el.dispatchEvent(new W.MouseEvent('click',{bubbles:true,cancelable:true}))};
const ev=code=>W.eval(code);
const set=(id,val)=>{const e=d.querySelector('#'+id);if(e)e.checked=val;return !!e};
const file=(obj,name)=>new W.File([JSON.stringify(obj)],name,{type:'application/json'});

(async()=>{
 ok('build 55 shipped',W.eval('VER')>=55&&/v:55,when/.test(html));
 ok('release notes describe selective imports',/Import only what you need/.test(html)&&/Restore a backup section by section/.test(html));

 await wait(1200);
 W.resolve=()=>({url:'http://offline',key:'',fmt:'openai',model:'test-model',temp:.8,top:1,max:200,stop:[]});

 // Character cards: the preview offers portrait, greetings and lorebook.
 const card={spec:'chara_card_v2',data:{name:'Selective',description:'A card.',first_mes:'Hello there.',alternate_greetings:['Again.'],character_book:{name:'Sel book',entries:[{keys:['x'],content:'Lore text'}]},extensions:{hearth:{img}}}};
 await W.importFiles([file(card,'selective.json')]);
 await wait(120);
 ok('a card opens a preview',ev("V.tab")==='prev'&&!!d.querySelector('[data-a="pimp"]'));
 ok('the preview can toggle the portrait',!!d.querySelector('#p_img'));
 ok('the preview can toggle the opening messages',!!d.querySelector('#p_first'));
 ok('the preview can toggle the lorebook',!!d.querySelector('#p_lore'));

 set('p_img',false);set('p_first',false);set('p_lore',false);
 click(d.querySelector('[data-a="pimp"]'));
 await wait(220);
 const sc=ev('S.chars');
 ok('the card is still imported',sc.length===2&&sc[1].name==='Selective');
 ok('an unchecked portrait is left out',sc[1].img==='');
 ok('unchecked greetings are left out',sc[1].first===''&&sc[1].alts.length===0);
 ok('an unchecked lorebook is left out',ev('S.books').length===0&&!ev('S.links')[sc[1].id]);

 // A second card with everything checked keeps every selected piece.
 const full={spec:'chara_card_v2',data:{name:'Complete',first_mes:'Welcome.',character_book:{name:'Full book',entries:[{keys:['y'],content:'More lore'}]},extensions:{hearth:{img}}}};
 await W.importFiles([file(full,'complete.json')]);
 await wait(120);
 click(d.querySelector('[data-a="pimp"]'));
 await wait(220);
 const fc=ev('S.chars')[2];
 ok('checked greetings are imported',fc.first==='Welcome.');
 ok('a checked portrait is imported',fc.img===img);
 ok('a checked lorebook is imported',ev('S.books').length===1&&ev('S.books')[0].name==='Full book');

 // Backups: restore only the chosen sections.
 const backup={ts:Date.now(),chars:[{id:'bc1',name:'Backup Char',desc:'',pers:'',scen:'',first:'',alts:[],tags:[],ex:'',sys:'',rag:'',img:'',banner:'',created:1,updated:1}],books:[{id:'bb1',name:'Backup Book',desc:'',tags:[],entries:[]}],links:{bc1:['bb1']},personas:[{id:'bp1',name:'Backup Persona'}],chats:{bc1:[{r:'u',t:'Backup hello'}]},old:{},title:{},memo:{bc1:['Backup memory']},cp:{},act:{},provs:[{id:'oldprov',name:'Old',url:'http://old',key:'secret'}],models:[],look:{theme:'day'},themes:[],cfg:{sys:'Backup instructions'}};
 await W.importFiles([file(backup,'backup.json')]);
 await wait(150);
 ok('a backup opens a section preview',ev("V.sheet?.t")==='bakprev'&&!!d.querySelector('[data-a="bakgo"]'));
 ok('backup sections are listed',!!d.querySelector('#b_chars')&&!!d.querySelector('#b_books')&&!!d.querySelector('#b_chats')&&!!d.querySelector('#b_pers')&&!!d.querySelector('#b_look')&&!!d.querySelector('#b_cfg'));
 const charsBefore=ev('S.chars.length'),booksBefore=ev('S.books.length');
 set('b_chars',false);set('b_books',false);set('b_chats',false);set('b_memo',false);set('b_provs',false);set('b_look',false);set('b_cfg',false);
 click(d.querySelector('[data-a="bakgo"]'));
 await wait(180);
 ok('unchecked backup sections stay untouched',ev('S.chars.length')===charsBefore&&ev('S.books.length')===booksBefore);
 ok('the selected persona section is restored',ev("S.personas.length===1&&S.personas[0].name==='Backup Persona'"));
 ok('the backup is no longer pending',ev('V.bak')==null&&ev('V.sheet')==null);

 // Chat archives: messages can arrive without branches, memories or metadata.
 ev("openChat('c1')");
 await wait(160);
 const archive={spec:'hearth_chat',version:1,messages:[{r:'u',t:'Imported hello'}],branches:[{title:'Imported branch',msgs:[{r:'c',t:'branch reply'}]}],memories:['Imported memory'],title:'Imported title',persona:'Wanderer'};
 await W.importChatFile(file(archive,'chat.json'),ev('S.chars.find(c=>c.id==="c1")'));
 await wait(140);
 ok('a chat archive opens a preview',ev("V.sheet?.t")==='cimp'&&!!d.querySelector('#c_br')&&!!d.querySelector('#c_mem')&&!!d.querySelector('#c_meta'));
 const oldBefore=ev('(S.old.c1||[]).length');
 set('c_br',false);set('c_mem',false);set('c_meta',false);
 click(d.querySelector('[data-a="cimpnew"]'));
 await wait(220);
 ok('the imported messages replace the chat',ev("S.chats.c1.length")===1&&ev("S.chats.c1[0].t")==='Imported hello');
 ok('unchecked branches are left out',ev('(S.old.c1||[]).length')===oldBefore+1&&ev("(S.old.c1||[]).every(x=>x.title!=='Imported branch')"));
 ok('unchecked memories are left out',ev('(S.memo.c1||[]).length')===0);
 ok('an unchecked title is left alone',ev("S.title.c1")==='A story');

 // With every toggle on, the same archive brings its extras.
 const archive2={spec:'hearth_chat',version:1,messages:[{r:'u',t:'Second hello'}],branches:[{title:'Second branch',msgs:[{r:'c',t:'second branch'}]}],memories:['Second memory'],title:'Second title',persona:'Wanderer'};
 await W.importChatFile(file(archive2,'chat2.json'),ev('S.chars.find(c=>c.id==="c1")'));
 await wait(140);
 click(d.querySelector('[data-a="cimpappend"]'));
 await wait(220);
 ok('checked branches are imported',ev("(S.old.c1||[]).some(x=>x.title==='Second branch')"));
 ok('checked memories are imported',ev("(S.memo.c1||[]).includes('Second memory')"));

 // LLAI exports: each category is independent.
 const llai={user:{username:'tester',ai_instructions:'Be kind'},characters:[{id:'lc1',name:'LL Char',description:'LL desc',greetings:['LL hello']}],personas:[{id:'lp1',name:'LL Persona'}],lorebooks:[{id:'lb1',name:'LL Book',entries:[{title:'Entry',keywords:['k'],content:'LL lore'}]}],chats:[]};
 await W.importFiles([file(llai,'llai.json')]);
 await wait(150);
 ok('an LLAI export opens category toggles',ev("V.sheet?.t")==='llai'&&!!d.querySelector('#l_chars')&&!!d.querySelector('#l_pers')&&!!d.querySelector('#l_books'));
 set('l_chars',false);set('l_books',false);
 click(d.querySelector('[data-a="llaigo"]'));
 await wait(260);
 ok('an unchecked LLAI character is left out',!ev("S.chars.some(c=>c.name==='LL Char')"));
 ok('an unchecked LLAI lorebook is left out',!ev("S.books.some(b=>b.name==='LL Book')"));
 ok('a checked LLAI persona is imported',ev("S.personas.some(p=>p.name==='LL Persona')"));
 ok('checked LLAI instructions are applied',ev("S.cfg.sys")==='Be kind');

 ok('no runtime errors',errors.length===0);
 if(errors.length)console.log(errors.join('\n'));
 console.log(out.join('\n'));
 console.log('\n'+out.filter(x=>x.startsWith('PASS')).length+'/'+out.length+' checks passed');
 setTimeout(()=>process.exit(out.some(x=>x.startsWith('FAIL'))?1:0),50);
})().catch(e=>{console.error('SUITE ERROR',e);process.exit(1)});
