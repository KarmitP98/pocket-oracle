/* ---- context: which app is in front, idle, media, git, active dev provider ---- */
var ctx=null, ctxAt=0;
function applyContext(c){
  ctx=c;ctxAt=Date.now();
  if(c&&c.ask&&c.ask.id===qAnsweredId)c.ask=null; // a response already submitted by this phone
  if(c&&c.media&&c.media.status==='Playing')pausedSince=null;else if(pausedSince===null)pausedSince=Date.now();
  renderQuestion();decideMode();decideProvider();renderMedia();renderVol();renderCommit();renderIdleApp();render();
}
function ctxPoll(){
  fetch('/context',{cache:'no-store'}).then(function(r){return r.json()}).then(applyContext).catch(function(){ctx=null;decideMode();decideProvider()});
}
function ctxStream(){
  if(DEMO)return;
  if(!window.EventSource){ctxPoll();setInterval(ctxPoll,1000);return}
  var stream=new EventSource('/context-events');
  stream.onmessage=function(e){try{applyContext(JSON.parse(e.data))}catch(x){}};
}
