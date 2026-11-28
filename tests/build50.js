/* Build 50: Chat, Reader and Notebook views, reading spacing and composer shortcuts. */
const fs=require('fs');
const path=require('path');
const {JSDOM,VirtualConsole}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'..','www','index.html'),'utf8');
const out=[];const ok=(n,c)=>{out.push((c?'PASS ':'FAIL ')+n);if(!c)process.exitCode=1};
const wait=ms=>new Promise(r=>setTimeout(r,ms));

const errors=[];const vc=new VirtualConsole();
vc.on('jsdomError',e=>errors.push('jsdomError: '+e.message));
vc.on('error',(...a)=>errors.push('console.error: '+a.map(x=>x&&x.stack?x.stack:x).join(' ')));
const seed={
 chars:[{id:'c1',name:'Aria',desc:'A forest spirit.',first:'Hello.',alts:[],tags:[],img:''}],
 books:[],personas:[{id:'p1',name:'Wanderer'}],
 chats:{c1:[{r:'u',t:'I found the lantern.',ts:1},{r:'c',t:'Then the wood is awake.',s:['Then the wood is awake.','The lanterns answer you.'],i:0,ts:2}]},
 memo:{c1:['A promise kept.']},old:{},links:{c1:[]},persona:'p1',provs:[],models:[],cfg:{auto:false}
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
 // Static wiring.
 ok('build 50 shipped',W.eval('VER')>=50&&/v:50,when/.test(html));
 ok('release notes describe the three views',/v:50,when/.test(html)&&/Chat, Reader and Notebook/.test(html));
 ok('the three conversation views are defined',/const chatViews = \[/.test(html)&&/id:'chat'/.test(html)&&/id:'reader'/.test(html)&&/id:'notebook'/.test(html));
 ok('reader has adjustable spacing',/function readerBody/.test(html)&&/id="reader-spacing"/.test(html)&&/readerSpacing/.test(html));
 ok('notebook gathers memories and branches',/function notebookBody/.test(html)&&/Story notebook/.test(html)&&/notebook-summary/.test(html));
 ok('composer shortcuts are wired',/function composerActions/.test(html)&&/composerShortcut/.test(html)&&/Generate another reply/.test(html));
 ok('replies can be generated explicitly',/data-a="regen">New reply/.test(html)&&/if\(mode==='new'\)\{m=\{r:'c'/.test(html));

 await wait(1200);
 W.eval("openChat('c1')");await wait(120);
 ok('chat opens on the Chat view',W.eval("V.chatView")==='chat'&&d.querySelector('#tab-chat')?.getAttribute('aria-selected')==='true'&&!!d.querySelector('main .msg'));
 ok('all three tabs are visible',!!d.querySelector('#tab-chat')&&!!d.querySelector('#tab-reader')&&!!d.querySelector('#tab-notebook'));

 // Reader.
 click(d.querySelector('#tab-reader'));await wait(80);
 ok('Reader shows the conversation as passages',W.eval("V.chatView")==='reader'&&d.querySelectorAll('.reader-passage').length===2);
 const spacing=d.querySelector('#reader-spacing');
 ok('Reader offers line spacing',!!spacing&&spacing.value==='relaxed');
 spacing.value='airy';spacing.dispatchEvent(new W.Event('change',{bubbles:true}));await wait(80);
 ok('Reader remembers spacing',W.eval("S.look.readerSpacing")==='airy'&&d.querySelector('#reader-spacing')?.value==='airy');
 ok('Reader applies spacing',d.querySelector('#chat-panel').style.getPropertyValue('--reader-leading')==='2');

 // Notebook.
 click(d.querySelector('#tab-notebook'));await wait(80);
 ok('Notebook opens',W.eval("V.chatView")==='notebook'&&/Story notebook/.test(d.querySelector('main').textContent));
 ok('Notebook shows memories',/A promise kept\./.test(d.querySelector('main').textContent)&&!!d.querySelector('.notebook-summary [data-a="mems"]'));
 ok('Notebook shows branches and export',!!d.querySelector('.notebook-summary [data-a="chats"]')&&!!d.querySelector('[data-a="exp"]'));

 // Keyboard tab navigation wraps back to Chat.
 d.querySelector('#tab-notebook').dispatchEvent(new W.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await wait(80);
 ok('arrow keys move between views',W.eval("V.chatView")==='chat'&&d.querySelector('#tab-chat')?.getAttribute('aria-selected')==='true');

 // Reply versions and explicit generation controls.
 ok('reply versions show New reply and Continue',/New reply/.test(d.querySelector('.reply-versions')?.textContent||'')&&/Continue/.test(d.querySelector('.reply-versions')?.textContent||''));
 click(d.querySelector('.reply-versions [data-a="sr"]'));await wait(60);
 ok('the next reply version can be chosen',W.eval('S.chats.c1[1].i')===1&&/lanterns answer you/.test(d.querySelector('main .msg.c .bub')?.textContent||''));

 // Composer shortcuts.
 W.eval("S.look.composerShortcut='mine';render()");
 ok('Write my line can sit in the composer',!!d.querySelector('.comp [data-a="mine"]')&&/Write my line/.test(d.querySelector('.comp [data-a="mine"]').getAttribute('title')||''));
 W.eval("S.look.composerShortcut='regen';render()");
 ok('New reply can sit in the composer',!!d.querySelector('.comp [data-a="regen"]')&&/Generate another reply/.test(d.querySelector('.comp [data-a="regen"]').getAttribute('title')||''));
 W.eval("S.look.composerShortcut='none';render()");
 ok('the shortcut can be turned off',!d.querySelector('.comp [data-a="mine"]')&&!d.querySelector('.comp [data-a="regen"]'));

 ok('no runtime errors',errors.length===0);
 if(errors.length)console.log(errors.join('\n'));
 console.log(out.join('\n'));
 console.log('\n'+out.filter(x=>x.startsWith('PASS')).length+'/'+out.length+' checks passed');
 setTimeout(()=>process.exit(out.some(x=>x.startsWith('FAIL'))?1:0),50);
})().catch(e=>{console.error('SUITE ERROR',e);process.exit(1)});
