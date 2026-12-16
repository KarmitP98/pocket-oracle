/* Laptop dashboard: read-only, polls /data, /context, /laptop. Never throws; shows offline state instead. */
(function(){
  var PL=['claude','codex','antigravity'];
  var st={data:null,ctx:null,ctxAt:0,okAt:{data:0,ctx:0,lap:0},fail:{data:false,ctx:false,lap:false},busy:{}};

  function safe(fn){try{fn()}catch(e){}}
  function put(id,txt){var e=$(id);if(e){e.textContent=txt;if(txt&&txt!==' ')e.title=txt;else e.removeAttribute('title')}}
  function cls(id,c){var e=$(id);if(e)e.className=c}

  function get(url,key,apply){
    if(st.busy[key])return;
    st.busy[key]=true;
    fetch(url,{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error('bad');return r.json()}).then(function(d){
      st.busy[key]=false;st.okAt[key]=Date.now();st.fail[key]=false;safe(function(){apply(d)});safe(renderConn);
    }).catch(function(){st.busy[key]=false;st.fail[key]=true;safe(renderConn);if(key==='data')safe(renderUsage)});
  }

  /* ---- usage ---- */
  function subText(pd,u,iso,eta){
    var left=iso?Date.parse(iso)-Date.now():null, t=' ', c='dsub';
    if(pd.state==='loading')t='loading…';
    else if(pd.state==='relogin'&&u==null){t='sign in needed';c='dsub bad'}
    else if(pd.state==='nodata'&&u==null)t='no data';
    else if(pd.state==='error'&&u==null){t=/429/.test(pd.message||'')?'rate limited':'API error';c=/429/.test(pd.message||'')?'dsub eta':'dsub bad'}
    else if(eta&&eta.status==='hit'&&eta.ms!=null){t='runs out ~'+rel(eta.ms);c='dsub eta'}
    else if(iso)t=left>0?'resets in '+rel(left):'resetting';
    return {t:t,c:c};
  }
  function chipFor(p,pd){
    var age=pd.fetchedAt?Date.now()-Date.parse(pd.fetchedAt):Infinity;
    var limit=p==='antigravity'?AGY_STALE_MS:STALE_MS;
    var stale=pd.stale||(p!=='codex'&&age>limit)||st.fail.data;
    if(pd.state==='relogin')return {t:'sign in needed',c:'chip bad'};
    if(pd.state==='error')return /429/.test(pd.message||'')?{t:'rate limited',c:'chip warn'}:{t:'API error',c:'chip bad'};
    if(pd.state==='loading')return {t:'loading…',c:'chip'};
    if(stale&&isFinite(age))return {t:'stale '+rel(age),c:'chip warn'};
    if(stale)return {t:'offline',c:'chip warn'};
    return {t:(p==='antigravity'&&pd.planTier)||pd.project||'live',c:'chip'};
  }
  function renderUsage(){
    var d=st.data, dev=st.ctx&&st.ctx.devProvider;
    PL.forEach(function(p){
      var pd=(d&&d.providers&&d.providers[p])||(p==='claude'&&d&&!d.providers?d:null)||{state:'loading',stale:true};
      var R=pd.resets||{}, E=pd.eta||{};
      stripUpd(p+'5',pd.fiveHour,R.fiveHour,H5);
      stripUpd(p+'7',pd.sevenDay,R.sevenDay,H7);
      var a=subText(pd,pd.fiveHour,R.fiveHour,E.fiveHour), b=subText(pd,pd.sevenDay,R.sevenDay,E.sevenDay);
      put('s_'+p+'5',a.t);cls('s_'+p+'5',a.c);
      put('s_'+p+'7',b.t);cls('s_'+p+'7',b.c);
      var ch=chipFor(p,pd);put('st_'+p,ch.t);cls('st_'+p,ch.c);
      cls('u_'+p,'card dcard ucard'+(dev===p?' on':''));
    });
  }

  /* ---- vitals ---- */
  function vital(k,pct,crit,note){
    var num=$('n'+k),fill=$('f'+k),card=$('v'+k);
    var base=card.className.replace(/ ?crit/g,'');
    if(pct==null){num.innerHTML='--';fill.style.width='0';fill.className='fill';card.className=base;put(k.toLowerCase()+'Note',note||' ');return}
    num.innerHTML=Math.round(pct)+'<small>%</small>';
    num.className='num dnum'+(crit?' hot':'');
    fill.style.width=Math.max(0,Math.min(100,pct))+'%';
    fill.className='fill'+(crit?' hot':'');
    card.className=base+(crit?' crit':'');
    put(k.toLowerCase()+'Note',note||' ');
  }
  function renderLap(s){
    s=s||{};
    var b=s.battery, m=s.mem||{};
    if(b&&b.pct!=null)vital('B',b.pct,b.pct<=20&&!b.charging,b.charging?'charging':'on battery');
    else vital('B',null,false,'no battery');
    vital('C',s.cpu==null?null:s.cpu,s.cpu!=null&&s.cpu>=90,s.uptime!=null?'up '+rel(s.uptime*1000):'');
    var mp=m.total?(m.total-m.free)/m.total*100:null;
    vital('M',mp,mp!=null&&mp>=90,m.total?gb(m.total-m.free)+' of '+gb(m.total)+' GB':'');
  }

  /* ---- context: app, media, volume, git, asks ---- */
  function renderBar(){
    var c=st.ctx;
    if(!c){put('dApp','Laptop offline');put('dState','');return}
    if(!c.helper){put('dApp','Helper offline');put('dState','');return}
    put('dApp',c.locked?'Screen locked':(c.app||'No active window'));
    put('dState',c.locked?'Locked':(c.idleSec>=IDLE_SEC?'Idle '+rel(c.idleSec*1000):'Active'));
  }
  function renderAsk(){
    var a=st.ctx&&st.ctx.ask, box=$('dAsk');
    if(!a){box.hidden=true;return}
    var who=PROVIDERS[a.provider]||'Claude Code', txt;
    if(a.kind==='permission'){
      var first=String(a.detail||'').split('\n').filter(function(l){return l&&l.charAt(0)!=='#'})[0]||'';
      txt='Allow '+(a.tool||'tool')+(a.where?' in '+a.where:'')+'?'+(first?'  '+first:'');
    }else{
      var q=a.questions&&a.questions[0];
      txt=(q&&q.question)||'Waiting for an answer';
    }
    put('dAskWho',who+(a.kind==='permission'?' permission':' asks'));
    put('dAskTxt',txt);
    var n=st.ctx.askWaiting||0, nEl=$('dAskN');
    nEl.hidden=!n;nEl.textContent=n?n+' waiting':'';
    box.hidden=false;
  }
  function mediaPos(m){
    var pos=Number(m.pos)||0, end=Number(m.end)||0;
    if(m.status==='Playing'&&st.ctxAt)pos+=(Date.now()-st.ctxAt)/1000;
    if(end>0&&pos>end)pos=end;
    return {pos:pos,end:end};
  }
  function renderMedia(){
    var m=st.ctx&&st.ctx.media, ok=m&&m.title;
    if(!ok){
      put('mTitle','Nothing playing');put('mSub',' ');put('mState','');
      $('mElap').innerHTML='0:00';$('mFill').style.width='0';return;
    }
    put('mTitle',m.title);
    put('mSub',[m.artist,m.album].filter(Boolean).join(' · ')||' ');
    put('mState',m.status||'');
    var t=mediaPos(m);
    $('mElap').innerHTML=mmss(t.pos)+(t.end>0?'<small>/ '+mmss(t.end)+'</small>':'');
    $('mFill').style.width=(t.end>0?Math.min(100,t.pos/t.end*100):0)+'%';
  }
  function renderAudio(){
    var c=st.ctx||{}, v=c.vol;
    put('vChip',v?(v.muted||v.level===0?'Muted':'Volume '+Math.round(v.level)+'%'):'Volume --');
    cls('vChip','chip'+(v&&(v.muted||v.level===0)?' bad':''));
    put('micChip',c.mic?(c.micMuted?'Mic muted':'Mic live'):'Mic off');
    cls('micChip','chip'+(c.mic?(c.micMuted?' warn':' bad'):''));
  }
  function renderDev(){
    var c=st.ctx||{}, g=c.git, k=c.commit;
    put('devProv',PROVIDERS[c.devProvider]||'');
    put('gBranch',g&&g.branch?g.branch:'No repo');
    put('gDirty',g?(g.dirty?g.dirty+' changed':'clean'):'');
    put('gSync',g?'↑'+(g.ahead||0)+' ↓'+(g.behind||0):'');
    put('gCommit',k&&(k.active||k.done)?'Commit: '+(k.step||(k.done?'Done':'Starting…')):' ');
  }
  function renderCtx(){
    renderBar();renderAsk();renderMedia();renderAudio();renderDev();renderUsage();
  }

  /* ---- connection + clock ---- */
  function renderConn(){
    var now=Date.now(), last=Math.max(st.okAt.data,st.okAt.ctx,st.okAt.lap), age=now-last;
    var allFail=st.fail.data&&st.fail.ctx&&st.fail.lap, k, t;
    if(!last){k=allFail?'bad':'stale';t=allFail?'offline':'loading…'}
    else if(allFail||age>30000){k='bad';t='offline · '+secs(age)+' ago'}
    else if(now-st.okAt.ctx>10000){k='stale';t='updated '+secs(age)+' ago'}
    else{k='ok';t='updated '+secs(age)+' ago'}
    cls('dDot','dot '+k);put('dUpd',t);
    cls('dConn','dconn'+(k==='ok'?'':' '+k));
  }
  function tick(){
    var n=new Date(), h24=n.getHours(), ap=h24<12?'AM':'PM', h=h24%12||12, mi=('0'+n.getMinutes()).slice(-2);
    var clk=$('dClk'), key=h+'|'+mi+'|'+ap;
    if(clk.getAttribute('data-t')!==key){
      clk.setAttribute('data-t',key);
      clk.innerHTML=h+'<span class="colon">:</span>'+mi+'<small class="ap">'+ap+'</small>';
    }
    var short=window.innerWidth<window.innerHeight*1.5;
    put('dDate',n.toLocaleDateString(undefined,{weekday:short?'short':'long',month:short?'short':'long',day:'numeric'}));
    renderConn();renderMedia();
  }

  initRings();
  tick();
  get('/data','data',function(d){st.data=d;renderUsage()});
  get('/context','ctx',function(c){st.ctx=c;st.ctxAt=Date.now();renderCtx()});
  get('/laptop','lap',renderLap);
  setInterval(function(){get('/data','data',function(d){st.data=d;renderUsage()})},15000);
  setInterval(function(){get('/context','ctx',function(c){st.ctx=c;st.ctxAt=Date.now();renderCtx()})},3000);
  setInterval(function(){get('/laptop','lap',renderLap)},5000);
  setInterval(function(){safe(tick);safe(renderUsage)},1000);
})();
