/* ---- Skills view (pin-only): list skills, drill into Easy Commit, run an action on the laptop ---- */
function skShowList(){$('skActions').setAttribute('hidden','');$('skList').style.display=''}
function openSkill(){$('skList').style.display='none';$('skActions').removeAttribute('hidden')}
function renderSkills(d){
  var list=$('skList'),n=0;
  $('skEnv').textContent=(d&&d.env==='claude-code')?'Claude Code':'No AI agent detected';
  list.innerHTML='';
  ((d&&d.skills)||[]).forEach(function(s){
    if(!s||!s.installed||s.name!=='easy-commit')return;
    var c=document.createElement('div');
    c.className='card skillcard';c.setAttribute('role','button');c.setAttribute('tabindex','0');c.setAttribute('aria-label','Easy Commit');
    c.innerHTML='<span class="sklabel">Easy Commit</span><span class="skdesc">One tap: tidy, logical commits</span>';
    c.onclick=function(e){e.stopPropagation();openSkill()};
    list.appendChild(c);n++;
  });
  if(!n)list.innerHTML='<div class="skillnone">no skills installed</div>';
  skShowList();
}
function loadSkills(){
  skShowList();
  if(DEMO){renderSkills({env:'claude-code',skills:[{name:'easy-commit',installed:true}]});return}
  fetch('/skills',{cache:'no-store'}).then(function(r){return r.json()}).then(renderSkills)
    .catch(function(){renderSkills(null)});
}
function runSkill(action){
  if(DEMO){toast('(demo) would run easy-commit '+action);return}
  fetch('/run-skill',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({action:action})})
    .then(function(r){toast(r.ok||r.status===204?'Easy Commit launched on laptop':r.status===409?'No active project to commit':'Could not launch')})
    .catch(function(){toast('Laptop unreachable')});
}
function bindSkills(){
  $('skA_commit').onclick=function(e){e.stopPropagation();runSkill('commit')};
  $('skA_push').onclick=function(e){e.stopPropagation();runSkill('push')};
  $('skA_pr').onclick=function(e){e.stopPropagation();runSkill('pr')};
  $('skA_merge').onclick=function(e){e.stopPropagation();runSkill('merge')};
  $('skBack').onclick=function(e){e.stopPropagation();skShowList()};
}
