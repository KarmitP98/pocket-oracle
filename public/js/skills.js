/* ---- Per-AI Skills modal: fetched once on load, browse installed skills, run Easy Commit ---- */
var skillsData=null, skillsModalProv=null, skLastFocus=null;
function skShowList(){
  $('skActions').setAttribute('hidden','');
  $('skList').style.display='';
  $('skTitle').textContent=skillsModalProv?(PROVIDERS[skillsModalProv]||skillsModalProv)+' skills':'Skills';
}
function openEasyCommitActions(){
  $('skList').style.display='none';
  $('skActions').removeAttribute('hidden');
  $('skTitle').textContent='Easy Commit';
  $('skBody').scrollTop=0;
}
function renderDevSkills(d){
  var bp=(d&&d.byProvider)||{};
  PROVIDER_LIST.forEach(function(p){
    var b=$('skp_'+p);if(!b)return;
    var list=bp[p]||[];
    if(list.length)b.removeAttribute('hidden');else b.setAttribute('hidden','');
  });
}
function renderSkillsModal(p){
  var list=$('skList');
  var items=(skillsData&&skillsData.byProvider&&skillsData.byProvider[p])||[];
  list.innerHTML='';
  if(!items.length){
    list.innerHTML='<div class="skillnone">No skills installed</div>';
    return;
  }
  var groups=[
    {title:'Installed',items:[]},
    {title:'Plugins',items:[]},
    {title:p==='codex'?'System':'Built-in',items:[]}
  ];
  items.forEach(function(s){
    if(!s||!s.name)return;
    if(s.source==='plugin')groups[1].items.push(s);
    else if(s.source==='system'||s.source==='builtin')groups[2].items.push(s);
    else groups[0].items.push(s);
  });
  groups.forEach(function(g){
    if(!g.items.length)return;
    var sec=document.createElement('div');
    sec.className='sec sksec';
    var h=document.createElement('h3');
    h.innerHTML='<span>'+esc(g.title)+'</span><span class="skcnt">'+g.items.length+'</span>';
    sec.appendChild(h);
    g.items.forEach(function(s){
      var row=document.createElement('div');
      row.className='skitem'+(s.runnable?' runnable':'');
      var badge=s.runnable?'<span class="skrun">Run &rsaquo;</span>'
        :s.group?'<span class="sktag">'+esc(s.group)+'</span>'
        :s.source==='shared'?'<span class="sktag">shared</span>':'';
      row.innerHTML='<div class="skhead"><span class="skname">'+esc(s.name)+'</span>'+badge+'</div>'
        +(s.description?'<div class="skmeta">'+esc(s.description)+'</div>':'');
      if(s.runnable){
        row.setAttribute('role','button');
        row.setAttribute('tabindex','0');
        row.setAttribute('aria-label','Run '+s.name);
        row.onclick=function(e){e.stopPropagation();openEasyCommitActions()};
      }
      sec.appendChild(row);
    });
    list.appendChild(sec);
  });
}
function openSkillsModal(p){
  skillsModalProv=p;
  skLastFocus=document.activeElement;
  renderSkillsModal(p);
  skShowList();
  $('skBody').scrollTop=0;
  $('mSkills').className='modal on';
  var x=$('skClose');if(x)x.focus();
}
function closeSkillsModal(){
  var m=$('mSkills');
  if(!m||m.className.indexOf('on')<0)return;
  m.className='modal';
  $('skActions').setAttribute('hidden','');
  $('skList').style.display='';
  if(skLastFocus&&skLastFocus.focus)skLastFocus.focus();
  skLastFocus=null;
}
function loadSkills(){
  fetch('/skills',{cache:'no-store'}).then(function(r){
    if(!r.ok)throw new Error('Skills request failed');
    return r.json();
  }).then(function(d){
    skillsData=d;
    renderDevSkills(d);
  }).catch(function(){
    skillsData=null;
    renderDevSkills(null);
  });
}
function runSkill(action){
  var prov=skillsModalProv||'claude';
  if(typeof dismissedCommitId!=='undefined')dismissedCommitId=null;
  if(DEMO){toast('(demo) would run easy-commit '+action+' via '+(PROVIDERS[prov]||prov));closeSkillsModal();return}
  closeSkillsModal();
  fetch('/run-skill',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({action:action,provider:prov})})
    .then(function(r){toast(r.ok||r.status===204?'Easy Commit launched in '+(PROVIDERS[prov]||prov):r.status===409?'No active project to commit':'Could not launch')})
    .catch(function(){toast('Laptop unreachable')});
}
function bindSkills(){
  qa('.skpill').forEach(function(b){
    b.onclick=function(e){
      e.stopPropagation();
      var p=b.getAttribute('data-prov')||b.id.replace(/^skp_/,'');
      openSkillsModal(p);
    };
  });
  $('mSkills').onclick=function(e){
    e.stopPropagation();
    if(e.target===$('mSkills')||e.target===$('skClose'))closeSkillsModal();
  };
  document.addEventListener('keydown',function(e){
    if($('mSkills').className.indexOf('on')<0)return;
    if(e.key==='Escape'){
      if(!$('skActions').hasAttribute('hidden'))skShowList();
      else closeSkillsModal();
    }
  });
  $('skA_commit').onclick=function(e){e.stopPropagation();runSkill('commit')};
  $('skA_push').onclick=function(e){e.stopPropagation();runSkill('push')};
  $('skA_pr').onclick=function(e){e.stopPropagation();runSkill('pr')};
  $('skA_merge').onclick=function(e){e.stopPropagation();runSkill('merge')};
  $('skBack').onclick=function(e){e.stopPropagation();skShowList()};
}
