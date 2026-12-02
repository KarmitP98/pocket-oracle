/* ---- details popup (tap a usage card) ---- */
function mrow(label,pct,color,val){
  return '<div class="m" style="--c:'+color+'"><span class="l">'+esc(label)+'</span><div class="mt"><div class="mf" style="width:'+Math.max(0,Math.min(100,pct))+'%"></div></div><span class="v">'+val+'</span></div>';
}
var detProvider='claude';
function renderDet(){
  var selected=detProvider||displayedProvider(), d=providerData(selected);
  var isAgy=selected==='antigravity', codex=selected==='codex';
  $('detTitle').textContent=PROVIDERS[selected]+' details';
  $('detModH').textContent=codex?'Additional Codex quota':isAgy?'Quota pools':'Weekly by model';
  $('detActivity').hidden=codex;
  var ms=d.models||[], h='';
  if(codex){
    ms.forEach(function(x){
      var duration=x.minutes===300?'5-hour':x.minutes===10080?'weekly':x.minutes?x.minutes+' min':'';
      h+=mrow(x.name+(duration?' · '+duration:''),x.pct,x.pct>=90?'#ff5d5d':'#4fb3ff',Math.round(x.pct)+'%');
      if(x.reset)h+='<div class="small">'+(Date.parse(x.reset)>Date.now()?'Resets in '+rel(Date.parse(x.reset)-Date.now()):'Resetting')+'</div>';
    });
    $('detModels').innerHTML=h||'<div class="note">No additional quota details.</div>';
    return;
  }
  if(ms.length)ms.forEach(function(x){h+=mrow(x.name,x.pct,x.pct>=90?'#ff5d5d':'#4fb3ff',Math.round(x.pct)+'%')});
  else h='<div class="note">'+(isAgy?'No Antigravity quota snapshot yet. Run agy CLI with the statusLine hook installed for live quota pools.':'No per-model weekly limits on this plan.')+'</div>';
  if(isAgy){
    var meta=[];
    if(d.planTier)meta.push('Plan: '+d.planTier);
    if(d.contextPct!=null)meta.push('Context: '+Math.round(d.contextPct)+'%');
    if(d.costUsd!=null)meta.push('Est. session: $'+d.costUsd.toFixed(2));
    if(meta.length)h+='<div class="small">'+esc(meta.join(' · '))+'</div>';
  }
  h+='<div class="small">The light ghost arc on each ring shows where you will end up at the reset if you keep your average pace so far. '
    +'If it reaches the end of the ring, you would run out before the reset.</div>';
  $('detModels').innerHTML=h;
  var a=d.activity;
  if(!a||!a.today){$('detAct').innerHTML='<div class="note">No activity data yet.</div>';return}
  var t=a.today,w=a.week;
  h='<div class="tbl"><span></span><span class="h">Today</span><span class="h">7 days</span>'
   +'<span class="n">Messages</span><span class="r">'+t.msgs+'</span><span class="r">'+w.msgs+'</span>'
   +'<span class="n">Output tokens</span><span class="r">'+fmtTok(t.out)+'</span><span class="r">'+fmtTok(w.out)+'</span>'
   +'<span class="n">Input tokens</span><span class="r">'+fmtTok(t.inp)+'</span><span class="r">'+fmtTok(w.inp)+'</span>'
   +'<span class="n">Cache reads</span><span class="r">'+fmtTok(t.cache)+'</span><span class="r">'+fmtTok(w.cache)+'</span>'
   +'<span class="n">Sessions</span><span class="r">'+t.sessions+'</span><span class="r">'+w.sessions+'</span>';
  if((a.byModel||[]).length)h+='<span class="g">Messages by model</span>';
  (a.byModel||[]).forEach(function(m){
    var nm=isAgy?m.model:m.model.replace(/^claude-/,'');
    h+='<span class="n">'+esc(nm)+'</span><span class="r">'+m.todayMsgs+'</span><span class="r">'+m.weekMsgs+'</span>';
  });
  h+='</div>';
  if((t.projects||[]).length)h+='<div class="small">Today: '+t.projects.map(function(p){return esc(p.name)+' '+p.msgs}).join(' · ')+'</div>';
  $('detAct').innerHTML=h;
}
var closeTimer=null, lastFocus=null;
function openDet(p){
  detProvider=validProvider(p)?p:displayedProvider();
  lastFocus=document.activeElement;renderDet();$('mDet').className='modal on';
  clearTimeout(closeTimer);closeTimer=setTimeout(closeDet,45000);
  var x=$('mDet').querySelector('button.x');if(x)x.focus();
}
function closeDet(){
  $('mDet').className='modal';clearTimeout(closeTimer);
  if(lastFocus&&lastFocus.focus)lastFocus.focus();
}
function bindDetails(){
  $('mDet').setAttribute('role','dialog');$('mDet').setAttribute('aria-modal','true');$('mDet').setAttribute('aria-label','Usage details');
}
function bindDetailsKeys(){
  document.addEventListener('keydown',function(e){
    if($('mDet').className.indexOf('on')<0)return;
    if(e.key==='Escape')closeDet();
    else if(e.key==='Tab'){e.preventDefault();var x=$('mDet').querySelector('button.x');if(x)x.focus()} // focus trap: only control is Close
  });
  qa('.urow').forEach(function(c){c.onclick=function(){openDet(c.getAttribute('data-prov'))}});
  qa('.stripHost,.det').forEach(function(h){h.onclick=function(){openDet()}});
  $('mDet').onclick=function(e){e.stopPropagation();if(e.target===$('mDet')||e.target.className==='x')closeDet()};
}
