const cloudKey='trainapp_v5';
let revision='',dirty=false,syncing=false,ready=false,delay,cloudAvailable=false,restJob=null;
function storageCall(api,method,...args){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('timeout')),6000);
    api[method](...args,(err,value)=>{clearTimeout(timer);err?reject(Error(String(err))):resolve(value)});
  });
}
function cloud(method,...args){return storageCall(telegram.CloudStorage,method,...args)}
function chunks(meta){
  if(!Number.isInteger(meta.count)||meta.count<1||meta.count>500)throw Error('size');
  return Array.from({length:meta.count},(_,i)=>'train_'+meta.slot+'_'+i);
}
function restore(data){
  if(!Array.isArray(data.templates)||!Array.isArray(data.sessions))throw Error('backup');
  const templates=normalizeTemplates(data.templates),sessions=normalizeSessions(data.sessions,templates);
  state.templates=templates;state.sessions=sessions;
  state.active=sessions.find(x=>x.id===data.resume&&!x.done)||null;
  state.screen=state.active?'session':'home';
  state.restEnd=data.restEnd>Date.now()?Number(data.restEnd):0;
  state.restSessionId=state.restEnd?data.restSessionId:null;
  if(['system','light','dark'].includes(data.theme))state.theme=data.theme;
  revision=data.revision||'';dirty=!!data.dirty;
}
// Run after local/cloud reconciliation, once legacy template indexes have become IDs.
function repairStarterCopies(){
  const nameKey=name=>name.toLowerCase().replace(/[\s+–—-]+/g,' ');
  const aliases=new Map();
  for(const starter of starterTemplates){
    const group=state.templates.filter(t=>nameKey(t.name)===nameKey(starter.name));
    if(group.length<2)continue;
    const signatures=new Map();
    const filled=group.filter(t=>t.exercises.length);
    for(const t of group){
      if(!t.exercises.length&&t.weekday===starter.weekday&&filled.length)continue;
      const signature=JSON.stringify([t.weekday,t.exercises.map(e=>[e.name,e.sets,e.reps,e.rir])]);
      const first=signatures.get(signature);
      if(first&&first!==t.id)aliases.set(t.id,first);
      else signatures.set(signature,t.id);
    }
    const candidates=filled.filter(t=>!aliases.has(t.id));
    if(candidates.length){
      const target=candidates.find(t=>t.weekday===starter.weekday)||candidates[0];
      for(const t of group){
        if(t.exercises.length||t.weekday!==starter.weekday)continue;
        if(candidates.length>1&&state.sessions.some(x=>x.templateId===t.id))continue;
        aliases.set(t.id,target.id);
      }
    }
  }
  if(!aliases.size)return;
  state.templates=state.templates.filter(t=>!aliases.has(t.id));
  for(const session of state.sessions){
    if(aliases.has(session.templateId))session.templateId=aliases.get(session.templateId);
  }
  dirty=true;
}
function saveLocal(){
  const data=JSON.stringify({...snapshot(),dirty,revision});
  try{localStorage.setItem(STORAGE_KEY,data);if(owner)localStorage.setItem("train-migrated","1")}catch{toast('Нет места. Сохрани копию JSON')}
  if(telegramSupports('9.0'))try{telegram.DeviceStorage.setItem(STORAGE_KEY,data,()=>{})}catch{}
}
async function sync(){
  if(!ready||!dirty||syncing||!cloudAvailable)return;
  syncing=true;
  const data=JSON.stringify(snapshot());
  try{
    const old=JSON.parse(await cloud('getItem',cloudKey)||'null');
    if((old?.revision||'')!==revision)throw Error('conflict');
    const parts=data.match(/[\s\S]{1,1900}/gu);
    const meta={revision:uid(),slot:old?.slot===1?0:1,count:parts.length};
    const keys=chunks(meta);
    for(let i=0;i<keys.length;i++)await cloud('setItem',keys[i],parts[i]);
    if((JSON.parse(await cloud('getItem',cloudKey)||'null')?.revision||'')!==revision)throw Error('conflict');
    await cloud('setItem',cloudKey,JSON.stringify(meta));
    revision=meta.revision;
    dirty=JSON.stringify({...snapshot(),exportedAt:null})!==JSON.stringify({...JSON.parse(data),exportedAt:null});
    saveLocal();
    if(dirty)queueSync();
  }catch(e){toast(e.message==='conflict'?'Конфликт копий. Сохрани JSON':'Нет синхронизации. Сохрани JSON')}
  finally{syncing=false}
}
function queueSync(){clearTimeout(delay);delay=setTimeout(sync,550)}
async function boot(){
  app.innerHTML='<div class="screen">Загружаем дневник…</div>';
  initTelegram();
  let local=saved;
  if(!local&&telegramSupports('9.0'))try{local=JSON.parse(await storageCall(telegram.DeviceStorage,'getItem',STORAGE_KEY)||'null')}catch{}
  if(!local&&owner&&telegramSupports('9.0'))try{local=JSON.parse(await storageCall(telegram.DeviceStorage,'getItem','ironlog-telegram-v2')||'null')}catch{}
  if(local)restore(local);
  cloudAvailable=!!(telegram?.initData&&telegramSupports('6.9')&&telegram.CloudStorage);
  if(cloudAvailable)try{
    const meta=JSON.parse(await cloud('getItem',cloudKey)||'null');
    if(meta&&revision!==meta.revision){
      const keys=chunks(meta),pieces=await cloud('getItems',keys);
      if(keys.some(k=>!pieces[k]))throw Error('incomplete');
      const remote=JSON.parse(keys.map(k=>pieces[k]).join(''));
      if(local&&(dirty||!revision)){
        const ids=new Set(state.sessions.map(x=>x.id)),programs=new Set(state.templates.map(x=>x.id));
        const other=normalizeTemplates(remote.templates);
        remote.sessions=[...state.sessions,...normalizeSessions(remote.sessions,other).filter(x=>!ids.has(x.id))];
        remote.templates=[...state.templates,...other.filter(x=>!programs.has(x.id))];
        if(local.resume)Object.assign(remote,{resume:local.resume,restEnd:local.restEnd,restSessionId:local.restSessionId});
        remote.dirty=true;
      }
      restore({...remote,revision:meta.revision});
    }else if(!meta&&local){revision='';dirty=true}
  }catch{toast('Облако недоступно. Проверь копию')}
  repairStarterCopies();
  ready=true;
  if(local||revision)saveLocal();
  render();sync();watchRest();recoverNotices();
}
function watchRest(){
  clearTimeout(restJob);
  if(!state.restEnd)return;
  const end=state.restEnd;
  restJob=setTimeout(()=>{if(state.restEnd===end)tick()},Math.max(0,end-Date.now()));
}
function resumeApp(){if(!ready)return;tick();sync();recoverNotices()}
document.addEventListener('visibilitychange',()=>document.hidden?sync():resumeApp());
window.addEventListener('pageshow',resumeApp);
window.addEventListener('pagehide',()=>{if(ready)sync()});
