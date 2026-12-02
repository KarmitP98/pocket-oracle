/* Boot: wire every screen, then start the polls. Loaded last, after all declarations. */
initRings();
bindAudioUnlock();
bindAsk();
qa('.cyc').forEach(function(e){e.onclick=cycleMode});
$('tK').onclick=cycleMode;
$('provBtn').onclick=cycleProvider;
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
    setTimeout(function(){toast('Tap a card for details · tap the clock to change screen')},1500);
  }
}catch(e){}

setMode('dev');
poll();ctxPoll();tick();lapPoll();
setInterval(poll,15000);setInterval(ctxPoll,2000);setInterval(tick,1000);setInterval(lapPoll,10000);
document.addEventListener('click',function(){
  var e=document.documentElement;
  if(e.requestFullscreen&&!document.fullscreenElement)e.requestFullscreen().then(function(){
    if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('portrait').catch(function(){});
  }).catch(function(){});
});
