/* ---- Media view ---- */
var posKey=null, posSince=0, posOK=false;
// Local playhead anchor: extrapolate smoothly between polls and only re-sync on a real jump (seek,
// track/state change), so a stale or late reading can never snap the timer backwards.
var anc={key:null,pos:0,at:0,playing:false}, sDrag=false, sPos=0, sHold=0;
function mediaPos(m,playing){
  if(sDrag)return sPos; // scrubbing: the thumb owns the timer
  var now=Date.now(),rate=(m.rate>0)?m.rate:1,key=m.title+'|'+m.end;
  var raw=(m.pos||0)+(playing?(now-ctxAt)/1000*rate:0);
  var pred=anc.pos+(anc.playing?(now-anc.at)/1000*rate:0);
  // after a seek, ignore polls until the laptop reports the new position (else the old one snaps it back)
  if(anc.key!==key||anc.playing!==playing||(now>=sHold&&Math.abs(raw-pred)>2.5))anc={key:key,pos:raw,at:now,playing:playing};
  else{anc.pos=pred;anc.at=now}
  var p=anc.pos;if(p<0)p=0;if(m.end>0&&p>m.end)p=m.end;return p;
}
var PLAY='<path d="M8 5v14l11-7z"/>', PAUSE='<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>';
function renderMedia(){
  var m=ctx&&ctx.media, row=$('mRow');
  if(!m||!m.title){
    $('mTitle').textContent='Nothing playing';$('mState').textContent='Media';$('mDur').textContent='';
    $('mSub').textContent='Start a song or video on the laptop';$('mLeft').textContent='';$('mElap').textContent='--:--';$('mFill').style.width='0';
    $('playIcon').innerHTML=PLAY;row.className='card row u5 nowp paused empty';return;
  }
  var playing=m.status==='Playing';
  // some sources (e.g. YouTube in Chrome) report the length but never the position: then show "--:--", not a false 0:00
  if(m.title!==posKey){posKey=m.title;posSince=Date.now();posOK=false}
  if(m.pos>0)posOK=true;
  var posUnknown=!posOK&&Date.now()-posSince>8000;
  var pos=mediaPos(m,playing);
  $('mTitle').textContent=m.title;
  $('mState').textContent=playing?'Now playing':'Paused';
  $('mSub').textContent=[m.artist,m.album].filter(Boolean).join(' · ')||' ';
  var frac=(m.end>0&&!posUnknown)?Math.max(0,Math.min(1,pos/m.end)):0;
  $('mFill').style.width=frac*100+'%';
  $('mSeek').style.setProperty('--p',frac);$('mSeek').setAttribute('aria-valuemax',m.end>0?Math.round(m.end):0);$('mSeek').setAttribute('aria-valuenow',Math.round(pos));
  $('mElap').textContent=posUnknown?'--:--':mmss(pos);
  $('mDur').textContent=m.end>0?'of '+mmss(m.end):'';
  $('mLeft').textContent=(m.end>0&&!posUnknown)?'-'+mmss(m.end-pos)+' left':'';
  $('playIcon').innerHTML=playing?PAUSE:PLAY;
  row.className='card row u5 nowp'+(playing?'':' paused')+(posUnknown?' nopos':'');
}
function mediaCmd(a){
  fetch('/media',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({action:a})})
    .then(function(r){if(!r.ok)toast('Media command failed');setTimeout(ctxPoll,600)}).catch(function(){toast('Laptop unreachable')});
}
/* ---- Seek: drag/tap the bar, or skip +-10s ---- */
function seekable(){var m=ctx&&ctx.media;return !!(m&&m.title&&m.end>0&&!/\bnopos\b/.test($('mRow').className))}
function seekSend(p){
  fetch('/seek',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify({pos:Math.round(p*100)/100})})
    .then(function(r){if(!r.ok)toast('Seek failed');setTimeout(ctxPoll,1200)}).catch(function(){toast('Laptop unreachable')});
}
function seekTo(p,send){ // jump the local playhead at once, then tell the laptop
  var m=ctx.media,playing=m.status==='Playing';
  p=Math.max(0,Math.min(m.end-1,p)); if(p<0)p=0;
  anc={key:m.title+'|'+m.end,pos:p,at:Date.now(),playing:playing};sHold=Date.now()+3000;
  renderMedia();
  if(DEMO){if(send)toast('(demo) would seek to '+mmss(p));return}
  if(send)seekSend(p);
}
function seekFromEvent(e){
  var r=$('mSeek').getBoundingClientRect(),m=ctx.media;
  return Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*m.end;
}
function seekSkip(d,detents){
  if(!seekable())return;
  var m=ctx.media, from=mediaPos(m,m.status==='Playing');
  var target=Math.max(0,Math.min(m.end-1,from+d));
  if(detents)mediaDetents(from,target,m.end);
  seekTo(target,true);
}
function bindSeek(){
  var s=$('mSeek');
  function preview(e,from){
    sPos=seekFromEvent(e);mediaDetents(from,sPos,ctx.media.end);renderMedia();
  }
  s.addEventListener('pointerdown',function(e){
    if(!seekable())return;
    var from=mediaPos(ctx.media,ctx.media.status==='Playing');
    e.stopPropagation();sDrag=true;s.className='seek drag';
    try{s.setPointerCapture(e.pointerId)}catch(x){}
    preview(e,from);
  });
  s.addEventListener('pointermove',function(e){
    if(!sDrag||!seekable())return;preview(e,sPos); // live preview only; the laptop is told once, on release
  });
  function sEnd(e){
    if(!sDrag)return;sDrag=false;s.className='seek';
    if(!seekable())return;
    var target=seekFromEvent(e);mediaDetents(sPos,target,ctx.media.end);
    seekTo(target,true);
  }
  s.addEventListener('pointerup',sEnd);
  s.addEventListener('pointercancel',function(){sDrag=false;s.className='seek';renderMedia()});
  s.addEventListener('click',function(e){e.stopPropagation()});
  s.addEventListener('keydown',function(e){
    var d=(e.key==='ArrowRight'||e.key==='ArrowUp')?10:(e.key==='ArrowLeft'||e.key==='ArrowDown')?-10:0;
    if(d){e.preventDefault();seekSkip(d,true)}
  });
  $('sBack').onclick=function(e){e.stopPropagation();seekSkip(-10)};
  $('sFwd').onclick=function(e){e.stopPropagation();seekSkip(10)};
}
function bindMedia(){
  bindSeek();
  $('cPrev').onclick=function(e){e.stopPropagation();mediaCmd('prev')};
  $('cPlay').onclick=function(e){e.stopPropagation();mediaCmd('playpause')};
  $('cNext').onclick=function(e){e.stopPropagation();mediaCmd('next')};
}
