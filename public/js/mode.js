/* ---- screen mode: which view is shown, auto or pinned ---- */
var curMode=null, pending=null, pendingSince=0;
function pinned(){var p=DEMO&&Q.get('mode');if(!p)try{p=localStorage.getItem('panelMode')}catch(e){}return(p==='dev'||p==='media'||p==='idle'||p==='skills')?p:null}
var pausedSince=null, PAUSE_HOLD_MS=3*60*1000; // paused browser media keeps the Media screen for 3 min
function candidate(c){
  if(c&&c.commit&&(c.commit.active||c.commit.done))return 'commit'; // live easy-commit takes over
  if(!c||!c.helper)return 'dev';
  if(c.locked||c.idleSec>=IDLE_SEC)return 'idle';
  var a=(c.app||'').toLowerCase();
  if(MEDIA_APPS[a])return 'media';
  if(BROWSERS[a]&&c.media){
    if(c.media.status==='Playing')return 'media';
    if(curMode==='media'&&pausedSince!==null&&Date.now()-pausedSince<PAUSE_HOLD_MS)return 'media';
  }
  return 'dev';
}
function setMode(m){
  if(m===curMode)return;
  curMode=m;
  ['Dev','Media','Idle','Skills','Commit','Question'].forEach(function(n){$('v'+n).className='view'+(n.toLowerCase()===m?' on':'')});
  if(m==='skills')loadSkills();
  if(m==='commit')renderCommit();
  if(m==='question')renderQuestion();
  render();
}
var MODES=['dev','media','idle','skills'], lastAutoCand=null;
function syncPinUI(){
  var p=pinned();
  qa('.navbtn.pin').forEach(function(b){
    var on=!!p;
    b.className='navbtn pin'+(on?' pinned':'');
    b.textContent=on?'Pinned':'Pin';
    b.setAttribute('aria-pressed',on?'true':'false');
  });
}
function stepMode(dir){
  if(curMode==='question'||curMode==='commit')return;
  if(pinned()){try{localStorage.removeItem('panelMode')}catch(x){}}
  pending=null;lastAutoCand=candidate(ctx);
  var i=MODES.indexOf(curMode);if(i<0)i=0;
  setMode(MODES[(i+dir+MODES.length)%MODES.length]);
  syncPinUI();tick();
}
function togglePin(){
  if(curMode==='question'||curMode==='commit')return;
  var p=pinned();
  if(p===curMode){
    try{localStorage.removeItem('panelMode')}catch(x){}
    lastAutoCand=candidate(ctx);
    toast('Auto switching resumed');
  }else{
    try{localStorage.setItem('panelMode',curMode)}catch(x){}
    toast('Pinned: '+curMode);
  }
  syncPinUI();tick();
}
function decideMode(){
  if(ctx&&ctx.ask){pending=null;setMode('question');return} // a laptop Claude question/permission ask overrides everything, even a live commit
  var cc=ctx&&ctx.commit&&(ctx.commit.active||ctx.commit.done);
  if(cc){pending=null;setMode('commit');return} // a live commit overrides everything, even a pinned screen
  var pin=pinned();
  if(pin){pending=null;setMode(pin);syncPinUI();return}
  var c=candidate(ctx);
  if(curMode===null||curMode==='commit'||curMode==='question'||(lastAutoCand==='idle'&&c!=='idle')){pending=null;lastAutoCand=c;setMode(c);syncPinUI();return}
  if(c===lastAutoCand){pending=null;return}
  var now=Date.now();
  if(c!==pending){pending=c;pendingSince=now;return} // new candidate: start the clock, don't switch yet
  if(now-pendingSince>=SWITCH_HOLD_MS){pending=null;lastAutoCand=c;setMode(c)} // stayed in front long enough
}
function bindNav(){
  qa('.navchev.prev').forEach(function(b){b.onclick=function(e){e.stopPropagation();stepMode(-1)}});
  qa('.navchev.next').forEach(function(b){b.onclick=function(e){e.stopPropagation();stepMode(1)}});
  qa('.navbtn.pin').forEach(function(b){b.onclick=function(e){e.stopPropagation();togglePin()}});
  var swX=null, swY=null;
  $('g').addEventListener('touchstart',function(e){
    if(e.touches.length!==1||$('mDet').className.indexOf('on')>=0){swX=null;return}
    swX=e.touches[0].clientX;swY=e.touches[0].clientY;
  },{passive:true});
  $('g').addEventListener('touchend',function(e){
    if(swX===null||!e.changedTouches.length)return;
    var dx=e.changedTouches[0].clientX-swX, dy=e.changedTouches[0].clientY-swY;
    swX=null;
    if(Math.abs(dx)>=50&&Math.abs(dx)>Math.abs(dy)*1.5)stepMode(dx<0?1:-1);
  },{passive:true});
  syncPinUI();
}
