/* ---- Dev usage cards ---- */
function row(n,u,iso,len,eta,extra){
  var left=iso?Date.parse(iso)-Date.now():null; // ring + number are drawn by stripUpd
  $('q'+n).innerHTML=iso?(left>0?'resets in<b>'+rel(left)+'</b>':'<b>resetting</b>'):'';
  $('r'+n).textContent=extra||' ';
  $('e'+n).textContent=(eta&&eta.status==='hit')?'at recent pace, runs out in ~'+rel(eta.ms):'';
}

/* ---- main render ---- */
var emptyUsage={state:'loading',stale:true};
var last=null, offline=false, usagePending=false;
function displayedProvider(){return curMode==='dev'?curProvider:'claude'}
function activeData(){
  var provider=displayedProvider();
  if(last&&last.providers&&last.providers[provider])return last.providers[provider];
  return (provider==='claude'&&last)||emptyUsage;
}
function gitText(){
  var g=(ctx&&ctx.gitByProvider&&ctx.gitByProvider[curProvider])||(curProvider==='claude'&&ctx&&ctx.git)||null;
  if(!g||!g.branch)return '';
  return g.branch+(g.dirty?' ±'+g.dirty:'')+(g.ahead?' ↑'+g.ahead:'')+(g.behind?' ↓'+g.behind:'');
}
function render(){
  var pb=$('provBtn'), selected=displayedProvider(), isAgy=selected==='antigravity', codex=selected==='codex', pp=pinnedProvider();
  if(pb){
    pb.textContent=PROVIDERS[curProvider]+(pp?' · pin':'');
    pb.className='prov'+(pp?' pinned':'');
  }
  var d=activeData();
  $('g').className='wrap'+(d.state==='loading'||(selected==='claude'&&d.state==='nodata'&&!d.fetchedAt)?' loading':'');
  var age=d.fetchedAt?Date.now()-Date.parse(d.fetchedAt):Infinity;
  var staleLimit=isAgy?AGY_STALE_MS:STALE_MS;
  var stale=d.stale||(!codex&&age>staleLimit)||offline, R=d.resets||{}, E=d.eta||{};
  stripUpd('5',d.fiveHour,R.fiveHour,H5);stripUpd('7',d.sevenDay,R.sevenDay,H7);
  if($('mDet').className.indexOf('on')>=0)renderDet();
  if(curMode!=='dev')return;
  var b=(d.breakdown||[]).filter(function(x){return x.pct>0})
        .map(function(x){return x.name+' '+Math.round(x.pct)+'%'}).join(' · ');
  if(!b&&isAgy)b=[d.planTier,d.activeModel].filter(Boolean).join(' · ');
  var git=gitText();
  var projParts=[];
  if(d.project)projParts.push(d.project);
  if(git)projParts.push(git);
  if(isAgy&&d.fiveHour==null&&d.contextPct!=null)projParts.push('ctx '+Math.round(d.contextPct)+'%');
  if(d.lastActivity)projParts.push(rel(Date.now()-Date.parse(d.lastActivity))+' ago');
  var proj=projParts.join(' · ');
  row('5',d.fiveHour,R.fiveHour,H5,E.fiveHour,proj);
  row('7',d.sevenDay,R.sevenDay,H7,E.sevenDay,b);
  var u=$('upd'),c=$('conn');c.className='conn';
  c.onclick=null;c.setAttribute('role','status');c.removeAttribute('tabindex');c.removeAttribute('aria-label');
  if(isAgy){
    var noQ=d.fiveHour==null&&d.sevenDay==null;
    var agyBad=offline||d.state==='relogin'||(d.state==='error'&&noQ);
    $('dot').className='dot '+(agyBad?'bad':(noQ||stale)?'stale':'ok');
    if(offline){u.textContent='server unreachable';c.className='conn bad'}
    else if(d.state==='relogin'){u.textContent='sign in to agy CLI';c.className='conn bad'}
    else if(noQ){u.textContent=d.message||'polling agy quota…';c.className='conn warn'}
    else if(stale){u.textContent='stale '+(isFinite(age)?rel(age):'cached');c.className='conn warn'}
    else{u.textContent=(d.planTier?d.planTier+' · ':'')+'updated '+secs(age)+' ago'}
  }else{
    var rl=d.state==='error'&&/429/.test(d.message||'');   // rate limited: transient, not an error
    var bad=(d.state==='relogin'||d.state==='error'||d.state==='nodata'||offline)&&!rl;
    $('dot').className='dot '+(bad?'bad':stale?'stale':'ok');
    u.textContent=isFinite(age)?'updated '+secs(age)+' ago':'no data yet';
    if(offline){u.textContent='server unreachable';c.className='conn bad'}
    else if(d.state==='loading'){u.textContent='loading…'}
    else if(codex&&d.state==='relogin'){u.textContent='Sign in to Codex';c.className='conn bad'}
    else if(d.state==='relogin'){u.textContent='re-login Claude Code';c.className='conn bad relogin';
      c.onclick=relogin;c.setAttribute('role','button');c.setAttribute('tabindex','0');c.setAttribute('aria-label','Re-login Claude Code on the laptop')}
    else if(d.state==='nodata'&&d.fiveHour==null){u.textContent=codex?(d.message||'no data'):'no data';c.className='conn bad'}
    else if(rl){u.textContent='rate limited · '+(isFinite(age)?rel(age)+' old':'retrying');c.className='conn warn'}
    else if(d.state==='error'){u.textContent=isFinite(age)?'stale '+rel(age)+' · API error':(codex?d.message||'API error':'API error');c.className='conn bad'}
    else if(stale){u.textContent='stale '+(isFinite(age)?rel(age):'');c.className='conn warn'}
  }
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
