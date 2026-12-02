/* ---- active usage provider on Dev: auto from focus, or pinned ---- */
var curProvider='claude', pendProv=null, pendProvSince=0, provInited=false, seenDirectProv=false;
var demoProv=DEMO&&validProvider(Q.get('provider'))?Q.get('provider'):null;
function validProvider(p){return Object.prototype.hasOwnProperty.call(PROVIDERS,p)}
function pinnedProvider(){
  if(DEMO)return demoProv;
  var p=null;try{p=localStorage.getItem('panelProvider')}catch(e){}
  return validProvider(p)?p:null;
}
function candidateProvider(c){
  if(c&&validProvider(c.devProvider))return c.devProvider;
  if(curProvider==='codex')return 'claude';
  if(seenDirectProv)return curProvider; // stay sticky when moving to a neutral app
  if(c&&(c.recentProvider==='claude'||c.recentProvider==='antigravity'))return c.recentProvider;
  return curProvider||'claude';
}
function setProvider(p){
  if(p===curProvider)return;
  curProvider=p;
  render();
}
function decideProvider(){
  var pin=pinnedProvider();
  if(pin){pendProv=null;provInited=true;setProvider(pin);return}
  if(ctx&&validProvider(ctx.devProvider))seenDirectProv=true;
  var c=candidateProvider(ctx);
  if(!provInited||c==='codex'||curProvider==='codex'){provInited=true;pendProv=null;setProvider(c);return}
  if(c===curProvider){pendProv=null;return}
  var now=Date.now();
  if(c!==pendProv){pendProv=c;pendProvSince=now;return}
  if(now-pendProvSince>=SWITCH_HOLD_MS){pendProv=null;setProvider(c)}
}
function cycleProvider(e){
  if(e)e.stopPropagation();
  var order=['auto','claude','codex','antigravity'],cur=pinnedProvider()||'auto',nx=order[(order.indexOf(cur)+1)%order.length];
  if(DEMO){demoProv=nx==='auto'?null:nx}
  else{try{if(nx==='auto')localStorage.removeItem('panelProvider');else localStorage.setItem('panelProvider',nx)}catch(x){}}
  if(nx==='auto')seenDirectProv=false;
  toast(nx==='auto'?'Provider: auto':'Provider pinned: '+PROVIDERS[nx]);
  decideProvider();render();
}
