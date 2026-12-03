/* ---- laptop tiles, idle focus status, and floating audio/camera bar ---- */
var ICON_MIC='<path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/>';
var ICON_MIC_OFF='<path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3 3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/>';
var avHoldT=0, avLongFired=false, avDropDown=false, micHold=0, micOpt=null, spkHold=0, spkOpt=null;

function tile(n,pct,crit){
  var num=$('n'+n),t=num.parentNode;
  if(pct==null){num.innerHTML='--';return}
  num.innerHTML=Math.round(pct)+'<small>%</small>';
  t.className=t.className.replace(/ ?crit/g,'')+(crit?' crit':'');
}
function renderLap(s){
  if(!s)return;
  var b=s.battery, bTile=$('nB').parentNode, tiles=bTile.parentNode;
  if(b&&b.pct!=null){
    bTile.hidden=false;tiles.className='tiles';
    tile('B',b.pct,b.pct<=20&&!b.charging);$('bNote').textContent=b.charging?'charging':'on battery';
  }else{
    bTile.hidden=true;tiles.className='tiles two';
    tile('B',null,false);$('bNote').textContent='\u00a0';
  }
  tile('C',s.cpu,s.cpu!=null&&s.cpu>=90);
  var mp=s.mem.total?(s.mem.total-s.mem.free)/s.mem.total*100:null;
  tile('M',mp,mp!=null&&mp>=90);
  $('mNote').textContent=gb(s.mem.total-s.mem.free)+' GB';
  $('cNote').textContent='up '+rel(s.uptime*1000);
}
function activeDevName(kind){
  var list=(ctx&&ctx.devices&&ctx.devices[kind])||[];
  for(var i=0;i<list.length;i++)if(list[i]&&list[i].active)return list[i].name;
  return list[0]?list[0].name:null;
}
function renderAvBar(){
  var bar=$('avInd');if(!bar)return;
  if(!ctx||!ctx.helper||(typeof curMode!=='undefined'&&curMode!=='idle')){bar.setAttribute('hidden','');return}
  bar.removeAttribute('hidden');
  if(spkOpt!==null&&Date.now()<spkHold){if(ctx.vol)ctx.vol.muted=spkOpt}else spkOpt=null;
  var spkMuted=!!(ctx.vol&&ctx.vol.muted)||(ctx.vol&&ctx.vol.level===0);
  $('avSpk').className='avbtn'+(spkMuted?' muted':'');
  $('avSpkIco').innerHTML=spkMuted?ICON_MUTE:ICON_VOL;
  $('avSpkTxt').textContent=activeDevName('out')||'Speaker';

  if(micOpt!==null&&Date.now()<micHold)ctx.micMuted=micOpt;else micOpt=null;
  var micLive=!!ctx.mic, micMuted=!!ctx.micMuted;
  $('avMic').className='avbtn'+(micMuted?' muted':(micLive?' live':''));
  $('avMicIco').innerHTML=micMuted?ICON_MIC_OFF:ICON_MIC;
  if(micLive){
    $('avMicDot').removeAttribute('hidden');
  }else{
    $('avMicDot').setAttribute('hidden','');
  }
  if(!micMuted){
    $('avMicTxt').textContent=activeDevName('in')||'Mic';
    $('avMicTxt').removeAttribute('hidden');
  }else{
    $('avMicTxt').setAttribute('hidden','');
  }
  if($('avDrop').className.indexOf('on')>=0)renderAvPopup();
}
function renderAvList(elId,kind){
  var el=$(elId), list=(ctx&&ctx.devices&&ctx.devices[kind])||[];
  el.innerHTML='';
  if(!list.length){el.innerHTML='<div class="note">No devices found</div>';return}
  list.forEach(function(d){
    var b=document.createElement('button');
    b.type='button';b.className='avopt'+(d.active?' on':'');
    b.innerHTML='<span>'+esc(d.name)+'</span>'+(d.active?'<b>&#10003;</b>':'');
    b.onclick=function(e){e.stopPropagation();selectAudioDevice(kind,d.id)};
    el.appendChild(b);
  });
}
function renderAvPopup(){
  renderAvList('avOutList','out');
  renderAvList('avInList','in');
}
function openAvPopup(){
  renderAvPopup();
  $('avDrop').className='avdrop on';
}
function closeAvPopup(){
  $('avDrop').className='avdrop';
}
function selectAudioDevice(kind,id){
  if(DEMO){
    var list=(ctx&&ctx.devices&&ctx.devices[kind])||[];
    list.forEach(function(d){d.active=(d.id===id)});
    renderAvBar();closeAvPopup();toast('(demo) switched '+(kind==='out'?'output':'input'));return;
  }
  fetch('/device',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({kind:kind,id:id})})
    .then(function(r){if(!r.ok)toast('Could not switch device');else setTimeout(ctxPoll,400)})
    .catch(function(){toast('Laptop unreachable')});
  closeAvPopup();
}
function toggleDevice(kind){
  if(!ctx)return;
  if(DEMO){
    if(kind==='spk'){ctx.vol.muted=!ctx.vol.muted;renderVol()}
    else if(kind==='mic'){ctx.micMuted=!ctx.micMuted}
    renderAvBar();return;
  }
  if(kind==='spk'){
    var prevSpk=!!(ctx.vol&&ctx.vol.muted), nextSpk=!prevSpk;
    spkOpt=nextSpk;spkHold=Date.now()+1500;
    if(ctx.vol)ctx.vol.muted=nextSpk;
    if(typeof vol!=='undefined'){vol.muted=nextSpk;vHold=spkHold;volPaint()}
    renderAvBar();
    fetch('/volume',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({action:'mute'})})
      .then(function(r){
        if(!r.ok){spkOpt=null;spkHold=0;if(ctx.vol)ctx.vol.muted=prevSpk;if(typeof vol!=='undefined'){vol.muted=prevSpk;vHold=0;volPaint()}renderAvBar();toast('Volume command failed');return}
        setTimeout(ctxPoll,500);
      })
      .catch(function(){spkOpt=null;spkHold=0;if(ctx.vol)ctx.vol.muted=prevSpk;if(typeof vol!=='undefined'){vol.muted=prevSpk;vHold=0;volPaint()}renderAvBar();toast('Laptop unreachable')});
    return;
  }
  if(kind==='mic'){
    var prevMic=!!ctx.micMuted, nextMic=!prevMic;
    micOpt=nextMic;micHold=Date.now()+1500;
    ctx.micMuted=nextMic;renderAvBar();
    fetch('/device',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({kind:'mic',action:'toggle'})})
      .then(function(r){
        if(!r.ok){micOpt=null;micHold=0;ctx.micMuted=prevMic;renderAvBar();toast('Command failed');return}
        setTimeout(ctxPoll,400);
      })
      .catch(function(){micOpt=null;micHold=0;ctx.micMuted=prevMic;renderAvBar();toast('Laptop unreachable')});
  }
}
function bindAvButton(id,kind){
  var b=$(id);if(!b)return;
  b.addEventListener('pointerdown',function(e){
    e.stopPropagation();
    avLongFired=false;
    clearTimeout(avHoldT);
    avHoldT=setTimeout(function(){avLongFired=true;openAvPopup()},450);
  });
  function cancelHold(){clearTimeout(avHoldT)}
  b.addEventListener('pointerup',cancelHold);
  b.addEventListener('pointercancel',cancelHold);
  b.addEventListener('pointerleave',cancelHold);
  b.addEventListener('contextmenu',function(e){e.preventDefault();e.stopPropagation();clearTimeout(avHoldT);avLongFired=true;openAvPopup()});
  b.onclick=function(e){
    e.stopPropagation();
    if(avLongFired){avLongFired=false;return}
    toggleDevice(kind);
  };
}
function bindAvControls(){
  bindAvButton('avSpk','spk');
  bindAvButton('avMic','mic');
  var drop=$('avDrop');
  drop.addEventListener('pointerdown',function(e){avDropDown=(e.target===drop)});
  drop.onclick=function(e){if(avDropDown&&e.target===drop)closeAvPopup();avDropDown=false};
  document.addEventListener('keydown',function(e){
    if(e.key==='Escape'&&drop.className.indexOf('on')>=0)closeAvPopup();
  });
}
function renderIdleApp(){
  renderAvBar();
  var appEl=$('iApp'), winEl=$('iWin'), killEl=$('iKill');if(!appEl||!winEl)return;
  if(!ctx||!ctx.helper){appEl.textContent='Laptop offline';winEl.textContent='\u00a0';if(killEl)killEl.setAttribute('hidden','');return}
  if(ctx.locked){appEl.textContent='Screen locked';winEl.textContent='\u00a0';if(killEl)killEl.setAttribute('hidden','');return}
  appEl.textContent=ctx.app||'No active window';
  winEl.textContent=ctx.windowTitle||'\u00a0';
  if(killEl){
    if(ctx.app)killEl.removeAttribute('hidden');
    else killEl.setAttribute('hidden','');
  }
}
var killAppTarget=null, killLastFocus=null;
function openKillModal(){
  var app=ctx&&ctx.app;if(!app)return;
  killAppTarget=app;
  killLastFocus=document.activeElement;
  $('kApp').textContent=app;
  $('kWin').textContent=(ctx&&ctx.windowTitle)||'\u00a0';
  $('mKill').className='modal on';
  var c=$('kCancel');if(c)c.focus();
}
function closeKillModal(){
  var m=$('mKill');if(!m||m.className.indexOf('on')<0)return;
  m.className='modal';
  killAppTarget=null;
  if(killLastFocus&&killLastFocus.focus)killLastFocus.focus();
  killLastFocus=null;
}
function endActiveProcess(){
  var app=killAppTarget||(ctx&&ctx.app);
  closeKillModal();
  if(!app)return;
  if(DEMO){toast('(demo) would end process '+app);return}
  fetch('/end-process',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({app:app})})
    .then(function(r){
      if(r.ok||r.status===204)toast('Ended '+app);
      else if(r.status===403)toast('Protected Windows process');
      else toast('Could not end process');
    })
    .catch(function(){toast('Laptop unreachable')});
}
function bindKillModal(){
  var m=$('mKill');if(!m)return;
  m.onclick=function(e){e.stopPropagation();if(e.target===m||e.target===$('kCancel')||e.target===$('kCancelTop'))closeKillModal()};
  $('kConfirm').onclick=function(e){e.stopPropagation();endActiveProcess()};
  document.addEventListener('keydown',function(e){
    if(e.key==='Escape'&&m.className.indexOf('on')>=0)closeKillModal();
  });
}
function lapPoll(){fetch('/laptop',{cache:'no-store'}).then(function(r){return r.json()}).then(renderLap).catch(function(){})}

/* ---- tap CPU / Memory: open Task Manager on the laptop ---- */
function openTaskMgr(){
  fetch('/open-taskmgr',{method:'POST',headers:{'X-Panel':'1'}})
    .then(function(r){toast(r.ok?'Task Manager opened on laptop':'Could not open Task Manager')})
    .catch(function(){toast('Laptop unreachable')});
}
