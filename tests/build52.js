/* Build 52: chats leave and return as text transcripts or Hearth archives. */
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
 books:[],links:{c1:[]},personas:[{id:'p1',name:'Wanderer'},{id:'p2',name:'Mira'}],
 chats:{c1:[
  {r:'c',t:'Hello, traveller.',ts:1000,s:['Hello, traveller.','Greetings, traveller.'],i:0},
  {r:'u',t:'I need a guide.',ts:2000},
  {r:'c',t:'Then follow me.',ts:3000,mt:'Aria agreed to guide you.'}
 ]},
 old:{c1:[{id:'o1',t:1500,title:'Old path',pid:'p1',at:1,msgs:[{r:'c',t:'The old path.'},{r:'u',t:'Where?'}]}]},
 title:{c1:'The glade'},memo:{c1:['Aria knows the north gate.']},cp:{c1:'p1'},act:{c1:5000},
 persona:'p2',provs:[],models:[],cfg:{auto:false}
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
 // Static wiring and documentation.
 ok('build 52 shipped',W.eval('VER')>=52&&/v:52,when/.test(html));
 ok('release notes describe chat archives',/Export a chat as a readable text transcript/.test(html)&&/Import a transcript or archive/.test(html));
 ok('chat options offer import',/tool\('impchat'/.test(html)&&/impchat:\(\)=>\$\('#fc'\)\.click\(\)/.test(html));
 ok('chat exports offer both formats',/data-a="chexptxt"/.test(html)&&/data-a="chexpjson"/.test(html));
 ok('the import page offers chat archives',/Hearth chat archive/.test(html));
 ok('chat import has its own file picker',/id="fc" accept="\.txt,\.json,text\/plain,application\/json"/.test(html));

 await wait(1200);
 const char=W.eval('S.chars[0]');
 const archive=W.chatArchive(char);

 // Archive shape.
 ok('archive has its envelope',archive.spec==='hearth_chat'&&archive.version===1&&archive.character.name==='Aria');
 ok('archive keeps every message and its swipes',archive.messages.length===3&&archive.messages[0].s.length===2&&archive.messages[0].i===0);
 ok('archive keeps branches',archive.branches.length===1&&archive.branches[0].title==='Old path'&&archive.branches[0].msgs.length===2);
 ok('archive keeps memories, title and persona',archive.memories[0]==='Aria knows the north gate.'&&archive.title==='The glade'&&archive.persona.name==='Wanderer');
 ok('archive keeps the character timestamp',archive.act===5000);
 ok('transcript uses the visible reply',W.eval('chatTranscript(S.chars[0])')==='Aria: Hello, traveller.\n\nWanderer: I need a guide.\n\nAria: Then follow me.');

 // Round trips.
 const round=W.normalizeChatData(JSON.parse(JSON.stringify(archive)));
 ok('archive round-trip keeps messages and swipes',round.msgs.length===3&&round.msgs[0].s.length===2&&round.msgs[2].mt==='Aria agreed to guide you.');
 ok('archive round-trip keeps branches and memories',round.branches.length===1&&round.branches[0].title==='Old path'&&round.memories[0]==='Aria knows the north gate.');
 const txt='Aria: Hello, traveller.\n\nWanderer: I need a guide.\n\nAria: Then follow me.';
 const parsed=W.normalizeChatText(txt,char);
 ok('text transcript separates speakers',parsed.msgs.length===3&&parsed.msgs.map(m=>m.r).join('')==='cuc'&&parsed.msgs[1].t==='I need a guide.');
 const multi=W.normalizeChatText('Aria: First line\n\nsecond paragraph\n\nWanderer: Reply',char);
 ok('text transcript keeps paragraphs',multi.msgs[0].t==='First line\n\nsecond paragraph'&&multi.msgs[1].r==='u');
 ok('empty transcripts are rejected',(()=>{try{W.normalizeChatText('   ',char);return false}catch(e){return /No messages/.test(e.message)}})());
 ok('foreign JSON is rejected',(()=>{try{W.normalizeChatData({messages:[]});return false}catch(e){return /Hearth chat archive/.test(e.message)}})());

 // Text import preview and new branch.
 let saved=[];W.dl=async(n,t,m)=>{saved.push({n,t,m})};
 await W.importChatFile({name:'Aria chat.txt',text:async()=>txt},char);
 ok('text import opens a preview',W.eval('V.sheet.t')==='cimp'&&W.eval('V.cimp.d.msgs.length')===3&&!!d.querySelector('[data-a="cimpnew"]')&&!!d.querySelector('[data-a="cimpappend"]'));
 W.eval("S.chats.c1=[{r:'c',t:'Current opener.',ts:1}];S.old.c1=[];S.title.c1='Current chat';S.memo.c1=[];V.cimp=null;V.sheet=null;V.chat='c1';render()");
 await W.importChatFile({name:'Aria chat.txt',text:async()=>txt},char);
 click(d.querySelector('[data-a="cimpnew"]'));await wait(220);
 ok('new branch installs the imported chat',W.eval("S.chats.c1.map(x=>x.t).join('|')")==='Hello, traveller.|I need a guide.|Then follow me.');
 ok('new branch archives the previous chat',W.eval("S.old.c1.some(x=>x.msgs?.[0]?.t==='Current opener.')"));
 click(d.querySelector('[data-a="undo"]'));await wait(220);
 ok('a chat import can be undone',W.eval("S.chats.c1[0]?.t")==='Current opener.');

 // Append mode.
 W.eval("V.cimp={d:normalizeChatText('Aria: Appended line.\\n\\nWanderer: Appended reply.',S.chars[0]),cid:'c1'};V.sheet=null;applyChatImport(S.chars[0],'append')");
 await wait(220);
 ok('append keeps the current chat and adds the import',W.eval('S.chats.c1.length')===3&&W.eval("S.chats.c1[2].t")==='Appended reply.');
 ok('append keeps the current title',W.eval('S.title.c1')==='Current chat');

 // JSON import from the Import page finds the character by name.
 await W.importChatFile({name:'Aria chat.json',text:async()=>JSON.stringify(archive)},null);
 ok('archive import finds the character by name',W.eval('V.cimp.cid')==='c1'&&W.eval('V.cimp.d.format')==='json'&&W.eval('V.cimp.d.branches.length')===1);
 click(d.querySelector('[data-a="cimpnew"]'));await wait(220);
 ok('archive import restores swipes',W.eval('S.chats.c1[0].s.length')===2&&W.eval('S.chats.c1[0].t')==='Hello, traveller.');
 ok('archive import restores branches and memories',W.eval("S.old.c1.some(x=>x.title==='Old path'&&x.msgs.length===2)")&&W.eval("S.memo.c1[0]")==='Aria knows the north gate.');
 ok('archive import restores the title and persona',W.eval('S.title.c1')==='The glade'&&W.eval("S.cp.c1")==='p1');

 // Export UI: both formats are reachable from chat options.
 saved=[];W.eval("openChat('c1')");await wait(140);
 click(d.querySelector('[data-a="set"]'));
 click(d.querySelector('[data-a="exp"]'));
 ok('chat export offers a text file',!!d.querySelector('[data-a="chexptxt"]')&&!!d.querySelector('[data-a="chexpjson"]'));
 click(d.querySelector('[data-a="chexptxt"]'));await wait(80);
 ok('text export is named and typed',saved[0]?.n==='Aria chat.txt'&&saved[0]?.m==='text/plain'&&/Aria: Hello, traveller\./.test(saved[0]?.t||''));
 click(d.querySelector('[data-a="set"]'));click(d.querySelector('[data-a="exp"]'));
 click(d.querySelector('[data-a="chexpjson"]'));await wait(80);
 ok('JSON export is named and typed',saved[1]?.n==='Aria chat.json'&&saved[1]?.m==='application/json');
 ok('JSON export parses back',JSON.parse(saved[1].t).spec==='hearth_chat'&&JSON.parse(saved[1].t).messages.length===3);

 ok('no runtime errors',errors.length===0);
 if(errors.length)console.log(errors.join('\n'));
 console.log(out.join('\n'));
 console.log('\n'+out.filter(x=>x.startsWith('PASS')).length+'/'+out.length+' checks passed');
 setTimeout(()=>process.exit(out.some(x=>x.startsWith('FAIL'))?1:0),50);
})().catch(e=>{console.error('SUITE ERROR',e);process.exit(1)});
