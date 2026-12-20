function keyName(name){return name.trim().toLowerCase().replaceAll('ё','е')}
function prior(s){
  const at=x=>Date.parse(x.completedAt||x.date);
  return state.sessions.filter(x=>x.done&&x!==s&&(!s.done||at(x)<at(s))).sort((a,b)=>at(b)-at(a))
}
function hints(s,e){
  for(const x of prior(s)){
    if(historyProgramKey(x)!==historyProgramKey(s))continue;
    const old=x.exercises.find(a=>keyName(a.name)===keyName(e.name));
    if(old)return old.sets;
  }
  return [];
}
function best(list){
  const map=new Map();
  for(const x of list)for(const e of x.exercises)for(const a of e.sets){
    const key=keyName(e.name);
    if(a.done&&a.reps>0&&a.weight>(map.get(key)?.weight||0))map.set(key,{name:e.name,weight:a.weight});
  }
  return map;
}
const kg=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' кг';
function records(s){
  const earlier=best(prior(s)),rows=[];
  for(const [key,{name,weight}] of best([s])){
    const old=earlier.get(key)?.weight;
    if(old&&weight>old)rows.push('<div class="pr"><div><b>'+escapeHTML(name)+'</b><small class="muted">Было '+kg(old)+'</small></div><div><b>'+kg(weight)+'</b><small class="gain">+'+kg(weight-old)+'</small></div></div>');
  }
  return rows.join('');
}
function showReport(s,automatic=false){
  const rows=records(s);
  if(automatic&&!rows)return;
  const previous=prior(s).find(x=>historyProgramKey(x)===historyProgramKey(s));
  const now=totalVolume([s]),before=previous?totalVolume([previous]):0,diff=now-before;
  const bar=(title,n)=>'<div class="volume">'+title+'<i style="width:'+100*n/Math.max(1,now,before)+'%"></i><b>'+kg(n)+'</b></div>';
  const metrics=[['Время',timeCode(s.durationSeconds)],['Тоннаж',kg(now)],['Упражнения',s.exercises.filter(e=>e.sets.some(a=>a.done)).length],['Подходы',countDone(s)]];
  const comparison=previous?'<div class="card">Тоннаж <b class="'+(diff>0?'gain':'muted')+'">'+(diff>0?'+':'')+kg(diff)+(before?' · '+(100*diff/before).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%':'')+'</b>'+bar('Прошлая',before)+bar('Эта',now)+'</div>':'';
  const stats=automatic?'':'<div class="eyebrow">Итоги тренировки</div><h2>'+escapeHTML(s.name)+'</h2>'+ruDate(dateFromISO(s.date),{day:'numeric',month:'long',year:'numeric'})+' '+effortBadge(s.effort)+'<div class="card metrics">'+metrics.map(([label,n])=>'<div><small class="muted">'+label+'</small><b>'+n+'</b></div>').join('')+'</div>'+comparison;
  const dialog=document.createElement('dialog');
  dialog.className='report';
  dialog.innerHTML='<div class="report-scroll">'+stats+(rows?'<h3>'+(automatic?'Новый личный рекорд':'Личные рекорды')+'</h3>'+rows:'')+'</div><button class="primary full">Готово</button>';
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.showModal();
}
