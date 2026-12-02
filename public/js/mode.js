/* ---- screen mode: which view is shown, auto or pinned ---- */
var curMode=null;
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
function decideMode(){
  if(ctx&&ctx.ask){setMode('question');return} // a laptop Claude question/permission ask overrides everything, even a live commit
  var cc=ctx&&ctx.commit&&(ctx.commit.active||ctx.commit.done);
  if(cc){setMode('commit');return} // a live commit overrides everything, even a pinned screen
  var pin=pinned();
  if(pin){setMode(pin);return}
  var c=candidate(ctx);
  if(c!==curMode)setMode(c);
}
function cycleMode(e){
  if(e)e.stopPropagation();
  var order=['auto','dev','media','idle','skills'],cur=pinned()||'auto',nx=order[(order.indexOf(cur)+1)%order.length];
  try{if(nx==='auto')localStorage.removeItem('panelMode');else localStorage.setItem('panelMode',nx)}catch(x){}
  toast(nx==='auto'?'Mode: auto':'Mode pinned: '+nx);
  decideMode();render();tick();
}
