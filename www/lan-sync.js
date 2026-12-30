/* One paired account per desktop channel. The server's revision is the write precondition. */
(() => {
 const native = window.Capacitor?.isPluginAvailable?.('LanSync') ? window.Capacitor.Plugins.LanSync : null;
 const mobile = !!window.Capacitor?.isNativePlatform?.();
 const portable = ['chars','books','personas','chats','links','persona','old','cp','pin','title','act','memo','themes','look','llaiDone','disc','filter'];
 const options = ['temp','max','top','sys','hist','ctx','stop','anote','andepth','autoc'];
 const panels = new Map();
 let desktop = false, running = false, queued = false, timer, stageSequence = 0;
 const panel = id => {if(!panels.has(id))panels.set(id,{message:'Checking this device…'});return panels.get(id)};
 const key = id => 'lan-sync-v1:'+id;
 const live = (id,state) => id===ACCT_ID && state===S && idbOK && !V.loading && !V.locked && !V.picker;
 const idle = () => !V.busy && !V.chat && !V.form && !V.sheet && ['sync','home','me','settings'].includes(V.tab);
 const now = () => new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
 function redraw(){
  if(V.tab!=='sync'||V.chat||V.locked||V.picker)return;
  const el=document.querySelector('#sync-content');
  if(!el)return;
  const input=el.querySelector('textarea'),text=input?.value,focused=input===document.activeElement;
  const html=screen();
  if(el.dataset.last===html)return;
  el.innerHTML=html;el.dataset.last=html;
  const next=el.querySelector('textarea');if(next&&text){next.value=text;if(focused)next.focus();}
 }
 function notice(id,message){panel(id).message=message;redraw()}
 function snapshot(id){
  const data={};for(const field of portable){if(S[field]!==undefined)data[field]=S[field]}
  data.cfg={};for(const field of options){if(S.cfg[field]!==undefined)data.cfg[field]=S.cfg[field]}
  return JSON.stringify({format:1,name:ACCOUNTS.find(a=>a.id===id)?.name||'Default',data});
 }
 async function hash(text){
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 }
 function meaningful(){return !!(S.chars.length||S.books.length||S.personas.length||Object.keys(S.chats).length||S.themes?.length)}
 function unpack(text){
  const s=JSON.parse(text),d=s.data;
  if(s.format!==1||!d||typeof s.name!=='string'||!Array.isArray(d.chars)||!Array.isArray(d.books)||!Array.isArray(d.personas)||!d.chats||Array.isArray(d.chats)||typeof d.chats!=='object')throw Error('Unsupported account snapshot');
  return s;
 }
 async function request(b,action,body={}){
  body={...body,channel:b.channel};
  if(b.endpoint&&!desktop){
   if(!native)throw Error('Install the updated Android APK to pair this phone.');
   return native.request({endpoint:b.endpoint,pin:b.pin,token:b.token||'',action,body});
  }
  const target=b.endpoint?'/sync-peer':'/sync/'+action;
  const data=b.endpoint?{endpoint:b.endpoint,pin:b.pin,token:b.token||'',action,body}:body;
  const r=await fetch(target,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(b.token||'')},body:JSON.stringify(data),signal:tmo(90000)});
  if(!r.ok)throw Error('Sync '+r.status+': '+(await r.text()).trim());
  return r.json();
 }
 function linkFrom(text){
  const code=text.trim();if(!/^hearth1\.[A-Za-z0-9_-]+$/.test(code)||code.length>2048)throw Error('Paste the full pairing link from the desktop.');
  const x=JSON.parse(atob(code.slice(8).replace(/-/g,'+').replace(/_/g,'/')));
  if(!/^https:\/\/[\d.]+:\d+$/.test(x.endpoint)||!/^([a-f0-9]{64})$/.test(x.pin)||!/^([a-f0-9]{32})$/.test(x.channel)||!/^([a-f0-9]{32})$/.test(x.invite))throw Error('Invalid pairing link');
  return x;
 }
 function labelError(e){
  const text=String(e.message||e);
  if(/timeout|timed out|failed to connect|unreachable|refused|failed to fetch|connect failed/i.test(text))return 'PC unavailable. Your changes stay here and Hearth will retry.';
  return text;
 }
 async function keep(id,b){await idbRaw(key(id),b);panel(id).bound=b;redraw()}
 async function stage(id,b,text,tag,localSave=false){
  const p=panel(id),marker=tag+':'+b.rev;
  if(!native||!b.endpoint||!b.rev||p.conflict||p.staged===marker||(!localSave&&!p.staged&&tag===b.base))return;
  await native.queue({endpoint:b.endpoint,pin:b.pin,token:b.token,action:'write',body:{channel:b.channel,base:b.rev,payload:text}});
  p.staged=marker;
 }
 // Stage an outbox entry as soon as the local save commits, even when a
 // previous foreground request is still waiting for the home network.
 let stageTimer=0,stageNow=null;
 function flushStage(){const run=stageNow;stageNow=null;clearTimeout(stageTimer);run?.()}
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushStage()});
 function saved(){
  schedule();
  if(!native||!idbOK||V.locked||V.picker)return;
  const id=ACCT_ID,state=S,sequence=++stageSequence;
  stageNow=()=>(async()=>{
   const b=await idbRaw(key(id));if(!b||!live(id,state)||sequence!==stageSequence)return;
   const text=snapshot(id),tag=await hash(text);
   if(live(id,state)&&sequence===stageSequence)await stage(id,b,text,tag,true);
  })().catch(e=>notice(id,labelError(e)));
  clearTimeout(stageTimer);stageTimer=setTimeout(flushStage,1500);
 }
 async function take(id,state,b,remote,localText){
  const incoming=unpack(remote.payload);
  if(await hash(remote.payload)!==remote.digest)throw Error('The received snapshot is incomplete.');
  if(!live(id,state)||snapshot(id)!==localText)return;
  const db=await idb();
  if(!live(id,state)||!idle()||snapshot(id)!==localText)return;
  const tx=db.transaction('k','readwrite'),store=tx.objectStore('k');
  const committed=new Promise((yes,no)=>{tx.oncomplete=yes;tx.onerror=tx.onabort=()=>no(tx.error||Error('Could not save synced account'))});
  const previous=S,oldAccounts=ACCOUNTS;
  const restored={...S};
  for(const field of portable){if(Object.hasOwn(incoming.data,field))restored[field]=incoming.data[field];else delete restored[field]}
  restored.cfg={...S.cfg};for(const field of options){if(Object.hasOwn(incoming.data.cfg||{},field))restored.cfg[field]=incoming.data.cfg[field]}
  const next=Object.assign(fresh(),restored);S=next;fix(!!restored.look);S.ts=Date.now();
  ACCOUNTS=ACCOUNTS.map(a=>a.id===id?{...a,name:incoming.name}:a);
  const checkpoint={...b,rev:remote.rev,base:remote.digest,waiting:false};
  clearTimeout(tm);
  try{
   store.put(localText,key(id)+':recovery');store.put(S,kS(id));store.put(ACCOUNTS,'accounts');store.put(checkpoint,key(id));
   await committed;
  }catch(e){if(ACCT_ID===id&&S===next){S=previous;ACCOUNTS=oldAccounts;render()}throw e}
  panel(id).bound=checkpoint;panel(id).conflict=null;panel(id).recovery=true;
  if(ACCT_ID===id){applyTheme();render()}
  notice(id,'Received account at '+now());
 }
 async function transfer(id,state,b,choice){
  const p=panel(id);
  if(native&&b.endpoint){
   const ack=await native.receipt({channel:b.channel});
   if(ack.rev>b.rev){b={...b,rev:ack.rev,base:ack.digest};await keep(id,b)}
  }
  if(!live(id,state))return;
  const localText=snapshot(id),tag=await hash(localText);
  if(!live(id,state))return;
  await stage(id,b,localText,tag);
  const head=await request(b,'status');
  if(!live(id,state))return;
  if(head.rev<b.rev)throw Error('The PC was restored to an older revision. Pair it again before syncing.');
  if(choice&&head.rev!==p.conflict){p.conflict=null;throw Error('The other device changed again. Check both copies before choosing.')}
  if(head.digest===tag){
   if(b.rev!==head.rev||b.base!==tag)await keep(id,{...b,rev:head.rev,base:tag,waiting:false});
   p.conflict=null;notice(id,'Up to date · '+now());return;
  }
  if(!head.rev&&b.waiting){notice(id,'Waiting for the first phone upload.');return}
  const pull=head.rev>b.rev;
  if(pull&&tag!==b.base&&!choice){
   p.conflict=head.rev;notice(id,'Both copies have changes. Choose the account to continue with. A recovery copy will be saved.');return;
  }
  if(pull&&(choice!=='local')){
   if(!idle()){notice(id,'Update ready. Return to Chats or Device sync to receive it.');return}
   const remote=await request(b,'read');
   if(remote.rev!==head.rev){notice(id,'The other device just changed. Checking again shortly.');return}
   await take(id,state,b,remote,localText);return;
  }
  if(choice==='local'){
   const remote=await request(b,'read');if(remote.rev!==head.rev)throw Error('The shared account changed again.');
   await idbRaw(key(id)+':recovery',remote.payload);p.recovery=true;
  }
  if(!live(id,state)||snapshot(id)!==localText)return;
  const saved=await request(b,'write',{base:head.rev,payload:localText});
  await keep(id,{...b,rev:saved.rev,base:saved.digest,waiting:false});p.conflict=null;notice(id,'Sent account at '+now());
 }
 async function run(task){
  if(!idbOK||V.loading||V.locked||V.picker)return;
  if(running){queued=true;return}
  running=true;const id=ACCT_ID,state=S,p=panel(id);
  try{
   let b=await idbRaw(key(id));
   // Another browser tab can advance the shared checkpoint while this tab
   // still has an older account in memory. Compare from this tab's baseline.
   if(b&&p.bound?.channel===b.channel&&p.bound.rev<b.rev)b=p.bound;
   p.bound=b||null;
   if(!live(id,state))return;
   if(!p.loaded){p.recovery=!!(await idbRaw(key(id)+':recovery'));p.loaded=true}
   if(task)await task(id,state,b);
   else if(b)await transfer(id,state,b);
   else notice(id,'Choose a device to pair.');
  }catch(e){notice(id,labelError(e))}
  finally{running=false;redraw();if(queued){queued=false;schedule(400)}}
 }
 function schedule(ms=800){clearTimeout(timer);timer=setTimeout(()=>run(),ms)}
 const button=(action,text)=>'<button class="btn s" data-sync="'+action+'">'+text+'</button>';
 function screen(){
  const p=panel(ACCT_ID),b=p.bound;
  let h='<p role="status" class="ps">'+esc(p.message)+'</p>';
  if(!desktop&&!native)return h+'<p>Open Hearth Desktop on your computer or install the sync-enabled Android APK.</p>';
  if(!b&&desktop)h+='<p>Host a pairing for a phone or another PC. Choose which device has the starting copy.</p>'+button('phonefirst','Start with the other device')+button('pcfirst','Start with this PC');
  if(!b&&(native||desktop))h+='<label for="sync-link">Pairing link from the PC</label><textarea id="sync-link" rows="3" autocomplete="off" spellcheck="false"></textarea>'+button('pair','Pair this account');
  if(b){h+=button('sync','Sync now');if(desktop&&!b.endpoint)h+=button('invite','New pairing link');h+=button('unlink','Disconnect this device')}
  if(p.link)h+='<label for="sync-invite">Private pairing link · valid for 10 minutes</label><textarea id="sync-invite" readonly rows="3">'+esc(p.link)+'</textarea>'+button('copy','Copy pairing link');
  if(p.conflict)h+=button('local','Keep this device’s changes')+button('remote','Use the other device’s changes');
  if(p.recovery)h+=button('recover','Export last recovery copy');
  return h;
 }
 document.addEventListener('click',event=>{
  const target=event.target.closest('[data-sync]');if(!target)return;
  const act=target.dataset.sync,input=document.querySelector('#sync-link')?.value||'';
  if(act==='copy'){navigator.clipboard.writeText(panel(ACCT_ID).link).then(()=>toast('Pairing link copied')).catch(()=>document.querySelector('#sync-invite')?.select());return}
  if(running){toast('Sync is already checking. Try again in a moment.');return}
  run(async(id,state,b)=>{
   const p=panel(id);
   if(act==='recover'){const raw=await idbRaw(key(id)+':recovery');if(raw){const snap=unpack(raw);await dl('hearth-sync-recovery.json',JSON.stringify(snap.data))}return}
   if(!b&&(act==='phonefirst'||act==='pcfirst')&&desktop){
    const host=await request({},'create'),tag=await hash(snapshot(id));
    b={channel:host.channel,token:host.token,rev:0,base:tag,waiting:act==='phonefirst'};
    await keep(id,b);p.link=host.link;await transfer(id,state,b);return;
   }
   if(!b&&act==='pair'&&(native||desktop)){
    const invite=linkFrom(input),host=await request(invite,'join',{invite:invite.invite});
    b={endpoint:invite.endpoint,pin:invite.pin,channel:invite.channel,token:host.token,rev:0,base:meaningful()?'':await hash(snapshot(id))};
    await keep(id,b);await transfer(id,state,b);return;
   }
   if(!b)return;
   if(act==='invite'&&desktop&&!b.endpoint){p.link=(await request(b,'invite')).link;notice(id,'Paste the new link into Device sync on your phone.');return}
   if(act==='unlink'){
    if(!confirm('Disconnect this device? Its local account stays here.'))return;
    stageSequence++;
    if(!b.endpoint)await request(b,'leave');else {if(native)await native.discard({channel:b.channel});try{await request(b,'leave')}catch(e){/* Unpair locally while away from home. */}}
    await idbRaw(key(id),undefined,true);panels.delete(id);notice(id,'Disconnected.');return;
   }
   if(act==='sync'||((act==='local'||act==='remote')&&p.conflict))await transfer(id,state,b,act==='sync'?null:act);
  });
 });
 window.HearthSync={screen,schedule,saved};
 if(!mobile&&location.hostname==='127.0.0.1')fetch('/desktop-info',{cache:'no-store'}).then(r=>r.text()).then(t=>{desktop=t==='hearth-desktop-1';redraw()}).catch(()=>{});
 setInterval(()=>{if(!document.hidden)run()},30000);
 window.addEventListener('online',()=>schedule(100));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(200)});
 schedule(1200);
})();
