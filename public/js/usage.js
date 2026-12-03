/* ---- Dev usage grid cells (linear progress bars) ---- */
function barUpd(k,u,iso,len){
  var left=iso?Date.parse(iso)-Date.now():null, el=iso?(len-left)/len*100:null, pj=null;
  if(u!=null&&u>0&&el!=null&&el>=3&&el<=100)pj=Math.min(100,u/el*100);
  var hot=u!=null&&u>=90, pct=Math.max(0,Math.min(100,u||0));
  $('n_'+k).innerHTML=u==null?'—':Math.round(u)+'<small>%</small>';
  $('n_'+k).className='num'+(hot?' hot':'');
  $('f_'+k).style.width=(u!=null&&u>0.4)?pct+'%':'0';
  $('f_'+k).className='fill'+(hot?' hot':'');
  var show=pj!=null&&pj>u+0.5;
  $('j_'+k).style.width=show?pj+'%':'0';
  $('j_'+k).className='proj'+(show?' show':'')+(show&&u/el*100>=100?' over':'');
}
function cellSub(p,w,d,iso,eta){
  var el=$('s_'+p+w), u=w==='5'?d.fiveHour:d.sevenDay, left=iso?Date.parse(iso)-Date.now():null;
  var resetText=iso?(left>0?'resets in '+rel(left):'resetting'):'';
  var txt='\u00a0', cls='sub', showResetWithEta=false;
  if(d.state==='loading'){txt='loading\u2026'}
  else if(d.state==='relogin'&&u==null){
    txt=p==='codex'?'sign in to Codex':p==='antigravity'?'sign in to agy':'re-login Claude';
    cls='sub bad';
  }else if(d.state==='nodata'&&u==null){
    txt=p==='antigravity'?'polling\u2026':'no data';
  }else if(d.state==='error'&&u==null){
    txt=/429/.test(d.message||'')?'rate limited':'API error';
    cls=/429/.test(d.message||'')?'sub eta':'sub bad';
  }else if(eta&&eta.status==='hit'){
    txt='runs out ~'+rel(eta.ms);cls='sub eta';
    showResetWithEta=!!resetText;
  }else if(resetText){
    txt=resetText;
  }else if(w==='5'&&p==='antigravity'&&d.contextPct!=null){
    txt='ctx '+Math.round(d.contextPct)+'%';
  }
  el.textContent=txt;el.className=cls+(showResetWithEta?' with-reset':'');
  if(showResetWithEta){
    var reset=document.createElement('span');
    reset.className='quota-reset';
    reset.textContent=resetText;
    el.append(' ',reset);
  }
}

/* ---- main render ---- */
var emptyUsage={state:'loading',stale:true};
var last=null, offline=false, usagePending=false;
var PROVIDER_LIST=['antigravity','codex','claude'];
function displayedProvider(){return curMode==='dev'?curProvider:'claude'}
function providerData(p){
  if(last&&last.providers&&last.providers[p])return last.providers[p];
  return (p==='claude'&&last)||emptyUsage;
}
function activeData(){return providerData(displayedProvider())}
function render(){
  var d=activeData(), R=d.resets||{};
  stripUpd('5',d.fiveHour,R.fiveHour,H5);stripUpd('7',d.sevenDay,R.sevenDay,H7);
  if($('mDet').className.indexOf('on')>=0)renderDet();
  if(curMode!=='dev')return;
  var anyLoading=true, anyOk=false, claudeRelogin=false, minAge=Infinity;
  PROVIDER_LIST.forEach(function(p){
    var pd=providerData(p), pR=pd.resets||{}, pE=pd.eta||{};
    barUpd(p+'5',pd.fiveHour,pR.fiveHour,H5);
    barUpd(p+'7',pd.sevenDay,pR.sevenDay,H7);
    cellSub(p,'5',pd,pR.fiveHour,pE.fiveHour);
    cellSub(p,'7',pd,pR.sevenDay,pE.sevenDay);
    if(pd.state!=='loading')anyLoading=false;
    if(p==='claude'&&pd.state==='relogin')claudeRelogin=true;
    var age=pd.fetchedAt?Date.now()-Date.parse(pd.fetchedAt):Infinity;
    if(age<minAge)minAge=age;
    var limit=p==='antigravity'?AGY_STALE_MS:STALE_MS;
    var pStale=pd.stale||(p!=='codex'&&age>limit)||offline;
    if(!pStale&&pd.state==='ok')anyOk=true;
    var st=$('st_'+p), sTxt='\u00a0', sCls='ust';
    if(pd.state==='relogin'){sTxt=p==='codex'?'sign in to Codex':p==='antigravity'?'sign in to agy':'re-login needed';sCls='ust bad'}
    else if(pd.state==='error'&&/429/.test(pd.message||'')){sTxt='rate limited';sCls='ust warn'}
    else if(pd.state==='error'){sTxt='API error';sCls='ust bad'}
    else if(pStale&&isFinite(age)){sTxt='stale '+rel(age);sCls='ust warn'}
    else if(p==='antigravity'&&pd.planTier){sTxt=pd.planTier+(pd.activeModel?' · '+pd.activeModel:'')}
    else if(pd.project){sTxt=pd.project}
    st.textContent=sTxt;st.className=sCls;
  });
  $('g').className='wrap'+(anyLoading?' loading':'');
  var u=$('upd'),c=$('conn');c.className='conn';c.hidden=false;
  c.onclick=null;c.setAttribute('role','status');c.removeAttribute('tabindex');c.removeAttribute('aria-label');
  if(offline){$('dot').className='dot bad';u.textContent='server unreachable';c.className='conn bad'}
  else if(claudeRelogin){$('dot').className='dot bad';u.textContent='re-login Claude Code';c.className='conn bad relogin';
    c.onclick=relogin;c.setAttribute('role','button');c.setAttribute('tabindex','0');c.setAttribute('aria-label','Re-login Claude Code on the laptop')}
  else if(anyLoading){$('dot').className='dot stale';u.textContent='loading\u2026'}
  else if(!isFinite(minAge)){$('dot').className='dot bad';u.textContent='no data yet'}
  else if(!anyOk){c.hidden=true}
  else{$('dot').className='dot ok';u.textContent='updated '+secs(minAge)+' ago'}
}
function poll(){
  if(usagePending)return;
  usagePending=true;
  fetch('/data',{cache:'no-store'}).then(function(r){
    if(!r.ok)throw new Error('Usage request failed');
    return r.json();
  }).then(function(d){
    usagePending=false;last=d;offline=false;render();
  })
  .catch(function(){
    usagePending=false;offline=true;
    render();
  });
}

/* ---- tap the re-login prompt: open a terminal running `claude auth login` on the laptop ---- */
function relogin(){
  fetch('/relogin',{method:'POST',headers:{'X-Panel':'1'}})
    .then(function(r){toast(r.ok?'Opening Claude login in a terminal on the laptop':'Could not open login terminal')})
    .catch(function(){toast('Laptop unreachable')});
}
