/* ---- Easy Commit live status screen ---- */
var CM_ACT={commit:'Commit',push:'Commit + Push',pr:'Commit + Push + PR',merge:'Commit + Push + PR + Merge'};
var dismissedCommitId=null;
function commitKey(k){
  return k?String(k.since||((k.provider||'')+':'+(k.action||''))):null;
}
function isLiveCommit(c){
  var k=c&&c.commit;
  if(!k||!(k.active||k.done)){dismissedCommitId=null;return false}
  return commitKey(k)!==dismissedCommitId;
}
function renderCommit(){
  var k=ctx&&ctx.commit;if(!k)return;
  var act=CM_ACT[k.action]||'', prov=k.provider&&PROVIDERS[k.provider];
  $('cmAction').textContent=prov&&act?(prov+' · '+act):(act||prov||'');
  $('cmStep').textContent=k.step||(k.done?'Done':'Starting…');
  $('cmSum').textContent=k.summary||'';
  $('cmPhase').textContent=k.done?'Finished':'Running';
  $('cmClose').style.display=k.done?'':'none'; // [hidden] loses to .skillbtn's display rule
  var v=$('vCommit');if(k.done)v.classList.add('done');else v.classList.remove('done');
}
function backToDev(){
  dismissedCommitId=commitKey(ctx&&ctx.commit);
  lastAutoCand=candidate(ctx);
  setMode('dev');syncPinUI();render();tick();
}
function closeCommit(){
  if(DEMO){toast('(demo) would close commit terminal');returnToDev();return}
  fetch('/commit-close',{method:'POST',headers:{'X-Panel':'1'}})
    .then(function(){toast('Commit terminal closed')}).catch(function(){toast('Could not close')});
  returnToDev();
}
function returnToDev(){
  dismissedCommitId=null;
  if(ctx)ctx.commit=null;
  lastAutoCand=candidate(ctx);
  setMode('dev');syncPinUI();render();tick();
}
function bindCommit(){
  $('cmClose').onclick=function(e){e.stopPropagation();closeCommit()};
  $('cmBack').onclick=function(e){e.stopPropagation();backToDev()};
}
