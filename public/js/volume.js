/* ---- Volume (Media screen): circular progress ring with center mute ---- */
var ICON_VOL='<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>';
var ICON_MUTE='<path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>';
var vol={level:null,muted:false}, vDrag=false, vHold=0, vSendT=0, VRC=2*Math.PI*41;
function volPaint(){
  var lv=vol.level==null?0:vol.level, frac=Math.max(0,Math.min(1,lv/100)), c=$('volCard');
  var ang=frac*Math.PI*2;
  $('vArc').style.strokeDasharray=(frac*VRC)+' '+VRC;
  $('vArc').style.opacity=lv>0.4?'':'0';
  $('vKnob').style.left=(50+41*Math.sin(ang))+'%';
  $('vKnob').style.top=(50-41*Math.cos(ang))+'%';
  $('vNum').textContent=vol.level==null?'--':(vol.muted?'Muted':lv+'%');
  c.className='card vol u5'+(vol.muted?' muted':'');
  $('vMute').className='vb'+(vol.muted?' muted':'');
  $('vIcon').innerHTML=(vol.muted||lv===0)?ICON_MUTE:ICON_VOL;
  $('vSlider').setAttribute('aria-valuenow',lv);
}
function renderVol(){
  var v=ctx&&ctx.vol;
  if(v&&!vDrag&&Date.now()>vHold){vol.level=v.level;vol.muted=!!v.muted}
  volPaint();
}
function volSend(body){
  fetch('/volume',{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify(body)})
    .then(function(r){if(!r.ok)toast('Volume command failed');setTimeout(ctxPoll,500)}).catch(function(){toast('Laptop unreachable')});
}
function volSet(l,final){ // update the screen at once, throttle what is sent to the laptop
  mediaDetents(vol.level,l,100);
  vol.level=l;if(l>0)vol.muted=false;vHold=Date.now()+1500;volPaint();
  var now=Date.now();if(final||now-vSendT>150){vSendT=now;volSend({action:'set',level:l})}
}
function volFromEvent(e){
  var r=$('vSlider').getBoundingClientRect();
  var dx=e.clientX-(r.left+r.width/2), dy=e.clientY-(r.top+r.height/2);
  var deg=(Math.atan2(dx,-dy)*180/Math.PI+360)%360;
  var next=Math.round(deg/360*100);
  if(vDrag&&vol.level!=null){
    if(vol.level>=80&&next<=20)return 100;
    if(vol.level<=20&&next>=80)return 0;
  }
  return Math.max(0,Math.min(100,next));
}
function bindVolume(){
  var vs=$('vSlider'), vm=$('vMute');
  vs.addEventListener('pointerdown',function(e){
    e.stopPropagation();vDrag=true;vs.className='vring drag';
    try{vs.setPointerCapture(e.pointerId)}catch(x){}
    volSet(volFromEvent(e),false);
  });
  vs.addEventListener('pointermove',function(e){if(vDrag)volSet(volFromEvent(e),false)});
  function volEnd(e){if(!vDrag)return;var level=volFromEvent(e);vDrag=false;vs.className='vring';volSet(level,true)}
  vs.addEventListener('pointerup',volEnd);
  vs.addEventListener('pointercancel',function(){vDrag=false;vs.className='vring'});
  vs.addEventListener('keydown',function(e){
    var d=(e.key==='ArrowRight'||e.key==='ArrowUp')?5:(e.key==='ArrowLeft'||e.key==='ArrowDown')?-5:0;
    if(d){e.preventDefault();volSet(Math.max(0,Math.min(100,(vol.level||0)+d)),true)}
  });
  vm.addEventListener('pointerdown',function(e){e.stopPropagation()});
  vm.onclick=function(e){e.stopPropagation();vol.muted=!vol.muted;vHold=Date.now()+1500;volPaint();volSend({action:'mute'})};
}
