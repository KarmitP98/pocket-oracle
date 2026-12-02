/* ---- laptop tiles ---- */
function tile(n,pct,crit){
  var num=$('n'+n),t=num.parentNode;
  if(pct==null){num.innerHTML='--';return}
  num.innerHTML=Math.round(pct)+'<small>%</small>';
  t.className=t.className.replace(/ ?crit/g,'')+(crit?' crit':'');
}
function renderLap(s){
  if(!s)return;
  var b=s.battery;
  if(b){tile('B',b.pct,b.pct<=20&&!b.charging);$('bNote').textContent=b.charging?'charging':'on battery'}
  else{tile('B',null,false);$('bNote').textContent='no battery'}
  tile('C',s.cpu,s.cpu!=null&&s.cpu>=90);
  var mp=s.mem.total?(s.mem.total-s.mem.free)/s.mem.total*100:null;
  tile('M',mp,mp!=null&&mp>=90);
  $('mNote').textContent=gb(s.mem.total-s.mem.free)+' GB';
  $('cNote').textContent='up '+rel(s.uptime*1000);
  $('iLap').textContent=b?'Laptop '+b.pct+'%'+(b.charging?' · charging':''):'';
}
function lapPoll(){fetch('/laptop',{cache:'no-store'}).then(function(r){return r.json()}).then(renderLap).catch(function(){})}

/* ---- tap CPU / Memory: open Task Manager on the laptop ---- */
function openTaskMgr(){
  fetch('/open-taskmgr',{method:'POST',headers:{'X-Panel':'1'}})
    .then(function(r){toast(r.ok?'Task Manager opened on laptop':'Could not open Task Manager')})
    .catch(function(){toast('Laptop unreachable')});
}
