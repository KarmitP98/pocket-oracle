/* Boot: wire every screen, then start the polls. Loaded last, after all declarations. */
initRings();
bindAudioUnlock();
bindAsk();
bindNav();
bindMedia();
bindVolume();
bindDetails();
bindDetailsKeys();
$('tC').onclick=openTaskMgr;$('tM').onclick=openTaskMgr;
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
poll();ctxPoll();tick();lapPoll();loadSkills();
setInterval(poll,15000);setInterval(ctxPoll,2000);setInterval(tick,1000);setInterval(lapPoll,10000);
document.addEventListener('click',function(){
  var e=document.documentElement;
  if(e.requestFullscreen&&!document.fullscreenElement)e.requestFullscreen().then(function(){
    if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('portrait').catch(function(){});
  }).catch(function(){});
});
