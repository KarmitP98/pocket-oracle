/* ---- shared compact usage bars (Idle strip) ---- */
var RC=2*Math.PI*44, ringN=0;
function ringHTML(n){
  var g='rg'+(++ringN);
  return '<div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="'+g+'" x1="0" y1="0" x2="1" y2="1">'
   +'<stop offset="0" style="stop-color:var(--c2)"/><stop offset="1" style="stop-color:var(--c1)"/></linearGradient></defs>'
   +'<circle class="rb" cx="50" cy="50" r="44"/>'
   +'<circle class="rj sj'+n+'" cx="50" cy="50" r="44" stroke="url(#'+g+')"/>'
   +'<circle class="rf sf'+n+'" cx="50" cy="50" r="44" stroke="url(#'+g+')"/></svg>'
   +'<div class="rn"><span class="num sp'+n+'">--</span></div></div>';
}

function initRings(){
  qa('.stripHost').forEach(function(h){
    h.innerHTML='<div class="sg">'
     +'<div class="si u5"><div class="ringHost" data-n="5"></div><span class="sl">5-hour</span></div>'
     +'<div class="si u7"><div class="ringHost" data-n="7"></div><span class="sl">Weekly</span></div></div>';
  });
  qa('.ringHost').forEach(function(h){h.innerHTML=ringHTML(h.getAttribute('data-n'))});
}
function ringSet(c,frac){var f=Math.max(0,Math.min(1,frac));c.style.strokeDasharray=(f*RC)+' '+RC}
function stripUpd(n,u,iso,len){
  var left=iso?Date.parse(iso)-Date.now():null, el=iso?(len-left)/len*100:null, pj=null;
  if(u!=null&&u>0&&el!=null&&el>=3&&el<=100)pj=Math.min(100,u/el*100);
  var hot=u!=null&&u>=90;
  qa('.sf'+n).forEach(function(f){ringSet(f,(u||0)/100);f.style.opacity=(u!=null&&u>0.4)?'':'0';f.setAttribute('class','rf sf'+n+(hot?' hot':''))});
  qa('.sp'+n).forEach(function(s){s.innerHTML=u==null?'—':Math.round(u)+'<small>%</small>';s.setAttribute('class','num sp'+n+(hot?' hot':''))});
  qa('.sj'+n).forEach(function(j){
    var show=pj!=null&&pj>u+0.5;
    ringSet(j,show?pj/100:0);
    j.setAttribute('class','rj sj'+n+(show?' show':'')+(show&&u/el*100>=100?' over':''));
  });
}
