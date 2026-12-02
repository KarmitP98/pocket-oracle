/* ---- Skills view: list skills, drill into Easy Commit, run an action on the laptop ---- */
var quickSkillReturn=false;
function skShowList(){$('skActions').setAttribute('hidden','');$('skList').style.display='';$('skBack').innerHTML='&lsaquo; Back'}
function openSkill(fromDev){
  quickSkillReturn=!!fromDev;
  $('skList').style.display='none';
  $('skActions').removeAttribute('hidden');
  $('skBack').innerHTML=quickSkillReturn?'&lsaquo; Back to Dev':'&lsaquo; Back';
}
function renderDevSkills(d){
  var bp=(d&&d.byProvider)||{};
  PROVIDER_LIST.forEach(function(p){
    var b=$('skp_'+p);if(!b)return;
    var list=bp[p]||(p==='claude'?d&&d.skills:null)||[];
    var has=list.some(function(s){return s&&s.installed&&s.name==='easy-commit'});
    if(has)b.removeAttribute('hidden');else b.setAttribute('hidden','');
  });
}
function renderSkills(d){
  renderDevSkills(d);
  var list=$('skList'),n=0;
  $('skEnv').textContent=(d&&d.env==='claude-code')?'Claude Code':'No AI agent detected';
  list.innerHTML='';
  ((d&&d.skills)||[]).forEach(function(s){
    if(!s||!s.installed||s.name!=='easy-commit')return;
    var c=document.createElement('div');
    c.className='card skillcard';c.setAttribute('role','button');c.setAttribute('tabindex','0');c.setAttribute('aria-label','Easy Commit');
    c.innerHTML='<span class="sklabel">Easy Commit</span><span class="skdesc">One tap: tidy, logical commits</span>';
    c.onclick=function(e){e.stopPropagation();openSkill(false)};
    list.appendChild(c);n++;
  });
  if(!n)list.innerHTML='<div class="skillnone">no skills installed</div>';
  if(!quickSkillReturn)skShowList();
}
function loadSkills(){
  if(!quickSkillReturn)skShowList();
  if(DEMO){
    renderSkills({env:'claude-code',skills:[{name:'easy-commit',installed:true}],
      byProvider:{antigravity:[{name:'easy-commit',installed:true}],codex:[{name:'easy-commit',installed:true}],claude:[{name:'easy-commit',installed:true}]}});
    return;
  }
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
  qa('.skpill').forEach(function(b){
    b.onclick=function(e){
      e.stopPropagation();
      pending=null;lastAutoCand=candidate(ctx);
      quickSkillReturn=true;
      setMode('skills');
      openSkill(true);
      syncPinUI();tick();
    };
  });
  $('skA_commit').onclick=function(e){e.stopPropagation();runSkill('commit')};
  $('skA_push').onclick=function(e){e.stopPropagation();runSkill('push')};
  $('skA_pr').onclick=function(e){e.stopPropagation();runSkill('pr')};
  $('skA_merge').onclick=function(e){e.stopPropagation();runSkill('merge')};
  $('skBack').onclick=function(e){
    e.stopPropagation();
    if(quickSkillReturn){quickSkillReturn=false;setMode('dev');syncPinUI();tick();return}
    skShowList();
  };
}
