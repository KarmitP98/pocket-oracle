/* alert sound: two-note chime + vibration when a NEW ask arrives. Browsers only allow audio after a touch, so the
   AudioContext is unlocked on the first tap/keypress anywhere on the page (the phone page is tapped when it's set up). */
var aCtx=null;
function audioUnlock(){
  try{
    var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    if(!aCtx)aCtx=new AC();
    if(aCtx.state==='suspended')aCtx.resume();
  }catch(e){}
}
function bindAudioUnlock(){
  ['touchstart','mousedown','pointerup','keydown'].forEach(function(ev){document.addEventListener(ev,audioUnlock,{passive:true})});
}

// Share the phone's audio context with alerts. Cache the two short click sounds.
var mediaClickBuffers={};
function vibrateMediaClicks(button,count){
  try{
    if(!navigator.vibrate||count<=0)return;
    if(button){navigator.vibrate(20);return}
    var pattern=[8];
    for(var i=1;i<count;i++)pattern.push(14,8);
    navigator.vibrate(pattern);
  }catch(e){}
}
function playMediaClicks(kind,count){
  if(count<=0)return;
  var button=kind==='button';
  try{
    if(!aCtx||aCtx.state!=='running')audioUnlock();
    if(!aCtx||aCtx.state==='closed')return;
    var buffer=mediaClickBuffers[kind];
    if(!buffer){
      var duration=button ? .034 : .012;
      var length=Math.ceil(aCtx.sampleRate*duration);
      buffer=aCtx.createBuffer(1,length,aCtx.sampleRate);
      var data=buffer.getChannelData(0), pitch=button ? 850 : 1650, gain=button ? .24 : .14;
      for(var i=0;i<length;i++){
        var t=i/aCtx.sampleRate, decay=1-i/length;
        data[i]=gain*decay*decay*(Math.sin(2*Math.PI*pitch*t)+.3*Math.sin(2*Math.PI*pitch*2.7*t));
      }
      mediaClickBuffers[kind]=buffer;
    }
    // Keep fast scrubs audible without stretching a big jump into a long sequence.
    var start=aCtx.currentTime, spacing=Math.max(.004,Math.min(.018,.14/count));
    for(var step=0;step<count;step++){
      var click=aCtx.createBufferSource();click.buffer=buffer;
      click.connect(aCtx.destination);click.start(start+step*spacing);
    }
  }catch(e){}
}
function mediaDetents(from,to,max){
  if(!(max>0)||!Number.isFinite(from)||!Number.isFinite(to))return;
  function scaled(value,steps){return Math.max(0,Math.min(steps,value*steps/max))}
  var soundSteps=Math.abs(Math.round(scaled(to,100))-Math.round(scaled(from,100)));
  var vibrationSteps=Math.abs(Math.floor(scaled(to,20))-Math.floor(scaled(from,20)));
  playMediaClicks('detent',soundSteps);
  vibrateMediaClicks(false,vibrationSteps);
}
function bindMediaButtonSounds(){
  $('vMedia').addEventListener('click',function(e){
    var button=e.target.closest('.cb,.sb,#vMute');
    if(!button||button.disabled||button.getAttribute('aria-disabled')==='true')return;
    playMediaClicks('button',1);
    vibrateMediaClicks(true,1);
  },true); // The controls stop click propagation after handling their own action.
}
function chime(){
  try{if(navigator.vibrate)navigator.vibrate([200,100,200])}catch(e){}
  try{
    audioUnlock();if(!aCtx)return;
    var t=aCtx.currentTime;
    [[880,0],[1175,.18]].forEach(function(n){
      var o=aCtx.createOscillator(),g=aCtx.createGain();
      o.type='sine';o.frequency.value=n[0];
      g.gain.setValueAtTime(0,t+n[1]);g.gain.linearRampToValueAtTime(.5,t+n[1]+.02);g.gain.exponentialRampToValueAtTime(.001,t+n[1]+.45);
      o.connect(g);g.connect(aCtx.destination);o.start(t+n[1]);o.stop(t+n[1]+.5);
    });
  }catch(e){}
}
