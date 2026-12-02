/* ---- clock / date on every screen, plus the OLED burn-in shift ---- */
function tick(){
  var n=new Date(),h24=n.getHours(),ap=h24<12?'AM':'PM',h=h24%12||12,mi=('0'+n.getMinutes()).slice(-2);
  var key=h+'|'+mi+'|'+ap+'|'+pinned();
  var date=n.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}), pin=' · '+(pinned()?'pinned '+pinned():'auto');
  if($('clk').dataset.t!==key){
    $('clk').dataset.t=key;
    var html=h+'<span class="colon">:</span>'+mi+'<small class="ap">'+ap+'</small>';
    $('clk').innerHTML=html;$('iClk').innerHTML=html;$('mClk').innerHTML=html;
  }
  $('dt').textContent=date+pin;
  $('mDate').textContent=date+pin;
  $('iDate').textContent=date+pin;
  var k=n.getMinutes()%5-2;$('g').style.transform='translate('+k*1.5+'px,'+(-k)*1.5+'px)'; // burn-in guard
  renderMedia();render();
}
