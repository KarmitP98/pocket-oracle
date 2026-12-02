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
  ['touchstart','mousedown','keydown'].forEach(function(ev){document.addEventListener(ev,audioUnlock,{passive:true})});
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
