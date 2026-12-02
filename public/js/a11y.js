function initA11y(){
  /* ---- accessibility: tappable cards are buttons (keyboard + screen reader) ---- */
  function lab(sel,txt){qa(sel).forEach(function(e){if(!e.getAttribute('aria-label'))e.setAttribute('aria-label',txt)})}
  lab('#row5,#row7,.det,.stripHost','Show usage details');lab('#tK,.cyc','Change screen mode');
  qa('.tap,.cb').forEach(function(e){e.setAttribute('role','button');e.setAttribute('tabindex','0')});
  document.addEventListener('keydown',function(e){
    var a=document.activeElement;
    if((e.key==='Enter'||e.key===' ')&&a&&a.getAttribute('role')==='button'){e.preventDefault();a.click()}
  });
}
