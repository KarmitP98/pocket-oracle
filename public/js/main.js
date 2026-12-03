/* Boot: wire every screen, then start live context and timed metric updates. */
initRings();
bindAudioUnlock();
bindAsk();
bindNav();
bindMedia();
bindVolume();
bindMediaButtonSounds();
bindDetails();
bindDetailsKeys();
$('tC').onclick=openTaskMgr;$('tM').onclick=openTaskMgr;
if($('iKill'))$('iKill').onclick=function(e){e.stopPropagation();openKillModal()};
if(typeof bindKillModal==='function')bindKillModal();
bindAvControls();
bindSkills();
bindCommit();
initA11y();

/* one-time hint so the hidden taps are discoverable */
try{
  if(!localStorage.getItem('panelHinted')){
    localStorage.setItem('panelHinted','1');
    setTimeout(function(){toast('Swipe left/right to switch screens · tap a card for details')},1500);
  }
}catch(e){}

setMode('dev');
renderIdleApp();poll();ctxStream();tick();lapPoll();loadSkills();
setInterval(poll,15000);setInterval(tick,1000);setInterval(lapPoll,10000);
document.addEventListener('click',function(){
  var e=document.documentElement;
  if(e.requestFullscreen&&!document.fullscreenElement)e.requestFullscreen().then(function(){
    if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('portrait').catch(function(){});
  }).catch(function(){});
});
