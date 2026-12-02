/* ---- context: which app is in front, idle, media, git, active dev provider ---- */
var ctx=null, ctxAt=0;
function ctxPoll(){
  fetch('/context',{cache:'no-store'}).then(function(r){return r.json()}).then(function(c){
    ctx=c;ctxAt=Date.now();
    if(c&&c.ask&&c.ask.id===qAnsweredId)c.ask=null; // a poll that was in flight when we answered
    if(c&&c.media&&c.media.status==='Playing')pausedSince=null;else if(pausedSince===null)pausedSince=Date.now();
    renderQuestion();decideMode();decideProvider();renderMedia();renderVol();renderCommit();render();
  }).catch(function(){ctx=null;decideMode();decideProvider()});
}
