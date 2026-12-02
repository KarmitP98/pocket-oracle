/* DOM + formatting helpers and the toast. */
function $(i){return document.getElementById(i)}
function qa(s){return Array.prototype.slice.call(document.querySelectorAll(s))}
function rel(ms){
  var m=Math.round(Math.abs(ms)/60000),d=Math.floor(m/1440),h=Math.floor(m%1440/60);m%=60;
  return d?d+'d '+h+'h':h?h+'h '+m+'m':m+'m';
}
function secs(ms){var s=Math.round(ms/1000);return s<60?s+'s':rel(ms)}
function esc(s){return String(s).replace(/[&<>]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;'}[c]})}
function fmtTok(n){return n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?Math.round(n/1e3)+'k':String(n)}
function gb(n){return (n/1073741824).toFixed(1)}
function mmss(s){s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+('0'+s%60).slice(-2)}


var toastT=null;
function toast(msg){var t=$('toast');t.textContent=msg;t.className='toast on';t.setAttribute('role','status');clearTimeout(toastT);toastT=setTimeout(function(){t.className='toast'},msg.length>40?4500:2500)}
