/* ---- Easy Commit live status screen ---- */
var CM_ACT={commit:'Commit',push:'Commit + Push',pr:'Commit + Push + PR',merge:'Commit + Push + PR + Merge'};
function renderCommit(){
  var k=ctx&&ctx.commit;if(!k)return;
  $('cmAction').textContent=CM_ACT[k.action]||'';
  $('cmStep').textContent=k.step||(k.done?'Done':'Starting…');
  $('cmSum').textContent=k.summary||'';
  $('cmPhase').textContent=k.done?'Finished':'Running';
  $('cmClose').style.display=k.done?'':'none'; // [hidden] loses to .skillbtn's display rule
  var v=$('vCommit');if(k.done)v.classList.add('done');else v.classList.remove('done');
}
function closeCommit(){
  if(DEMO){toast('(demo) would close commit terminal');goSkills();return}
  fetch('/commit-close',{method:'POST',headers:{'X-Panel':'1'}})
    .then(function(){toast('Commit terminal closed')}).catch(function(){toast('Could not close')});
  goSkills();
}
function goSkills(){ // land on Dev (if opened from Dev) or Skills after a commit
  if(ctx)ctx.commit=null;
  if(quickSkillReturn){
    quickSkillReturn=false;
    pending=null;lastAutoCand=candidate(ctx);
    setMode('dev');syncPinUI();render();tick();
    return;
  }
  try{localStorage.setItem('panelMode','skills')}catch(e){}
  decideMode();render();tick();
}
function bindCommit(){
  $('cmClose').onclick=function(e){e.stopPropagation();closeCommit()};
}
