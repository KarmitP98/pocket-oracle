/* ---- laptop AI asks (Claude, Codex, Antigravity: multiple-choice questions + permission requests): shown + answered here, the result flows back to the laptop session ---- */
var qId=null, qSel=[], qSending=false, qAnsweredId=null;
var ASK_NAME={claude:'Claude',codex:'Codex',antigravity:'Antigravity'};
function askName(k){return ASK_NAME[k&&k.provider]||'Claude'}
function qComplete(){return qSel.every(function(s){return s.length>0})}
function askPos(k){ // header line: question count + how many more asks are queued behind this one
  var w=(ctx&&ctx.askWaiting)||0,parts=[];
  if(k&&k.kind==='question'&&k.questions.length>1)parts.push(k.questions.length+' questions');
  if(w)parts.push(w+' waiting');
  $('qPos').textContent=parts.length?parts.join(' \u00b7 '):'\u00a0';
}
var ALERT_AFTER_MS=15000,alertTimer=null;
function armAlert(id){ // chime only if the ask is STILL waiting after 15s (answered/cleared sooner = silence)
  clearTimeout(alertTimer);
  alertTimer=setTimeout(function(){if(ctx&&ctx.ask&&ctx.ask.id===id&&qAnsweredId!==id)chime()},ALERT_AFTER_MS);
}
function renderQuestion(){
  var k=ctx&&ctx.ask;
  if(!k){qId=null;clearTimeout(alertTimer);return}
  askPos(k);
  if(k.id===qId)return; // already built for this ask; don't wipe the user's selections on every 2s poll
  qId=k.id;qSending=false;
  armAlert(k.id);
  var body=$('qBody'),send=$('qSend');
  body.innerHTML='';body.scrollTop=0;
  $('qTitle').textContent=k.kind==='permission'?'Permission':askName(k)+' asks';
  if(k.kind==='permission'){send.style.display='none';buildPermission(k,body);return}
  buildQuestions(k,body,send);
}
function mkOpt(cls,label,desc,onclick){
  var b=document.createElement('button');b.type='button';b.className='qopt'+(cls?' '+cls:'');
  var l=document.createElement('span');l.className='sklabel';l.textContent=label;b.appendChild(l);
  if(desc){var d=document.createElement('span');d.className='skdesc';d.textContent=desc;b.appendChild(d)}
  b.onclick=function(e){e.stopPropagation();onclick(b)};
  return b;
}
function buildQuestions(k,body,send){
  qSel=k.questions.map(function(){return []});
  var quick=k.questions.length===1&&!k.questions[0].multiSelect; // one single-choice question: a tap answers it
  send.style.display=quick?'none':'';send.disabled=true;
  k.questions.forEach(function(q,qi){
    var box=document.createElement('div');box.className='qbox';
    if(q.header){var ch=document.createElement('div');ch.className='qchip';ch.textContent=q.header;box.appendChild(ch)}
    var t=document.createElement('div');t.className='qtext';t.textContent=q.question;box.appendChild(t);
    q.options.forEach(function(o){
      box.appendChild(mkOpt('',o.label,o.description,function(b){
        if(qSending)return;
        if(q.multiSelect){
          var i=qSel[qi].indexOf(o.label);
          if(i>=0)qSel[qi].splice(i,1);else qSel[qi].push(o.label);
          b.classList.toggle('sel',i<0);
        }else{
          qSel[qi]=[o.label];
          Array.prototype.forEach.call(box.querySelectorAll('.qopt'),function(x){x.classList.remove('sel')});
          b.classList.add('sel');
        }
        if(quick){sendAnswer();return}
        send.disabled=!qComplete();
      }));
    });
    body.appendChild(box);
  });
}
function buildPermission(k,body){
  var box=document.createElement('div');box.className='qbox';
  var ch=document.createElement('div');ch.className='qchip';ch.textContent=(k.where?k.where+' \u00b7 ':'')+'permission';box.appendChild(ch);
  var t=document.createElement('div');t.className='qtext';t.textContent='Allow '+askName(k)+' to use '+k.tool+'?';box.appendChild(t);
  if(k.detail){var c=document.createElement('pre');c.className='qcode';c.textContent=k.detail;box.appendChild(c)}
  (k.options||[]).forEach(function(o,i){ // the laptop dialog's own wording, verbatim
    box.appendChild(mkOpt(o.tone==='deny'?'deny':'allow',(i+1)+'. '+o.label,'',function(){decide(k.id,i)}));
  });
  body.appendChild(box);
}
function finishAsk(id,msg){ // answered (here or already on the laptop): drop it and pull the next queued ask right away
  toast(msg);qAnsweredId=id;if(ctx)ctx.ask=null;qId=null;ctxPoll();
}
function postAsk(url,payload,okMsg,retry){
  if(qSending)return;
  qSending=true;
  fetch(url,{method:'POST',headers:{'X-Panel':'1','Content-Type':'application/json'},body:JSON.stringify(payload)})
    .then(function(r){
      if(r.ok||r.status===204)finishAsk(payload.id,okMsg);
      else if(r.status===409)finishAsk(payload.id,'Already answered on laptop'); // someone beat us to it
      else{qSending=false;retry();toast('Could not send')}
    }).catch(function(){qSending=false;retry();toast('Laptop unreachable')});
}
function sendAnswer(){
  var k=ctx&&ctx.ask;
  if(!k||k.kind!=='question'||qSending||!qComplete())return;
  var answers={};
  k.questions.forEach(function(q,qi){answers[q.question]=q.multiSelect?qSel[qi].slice():qSel[qi][0]});
  if(DEMO){toast('(demo) would send: '+JSON.stringify(answers));return}
  $('qSend').disabled=true;
  postAsk('/answer',{id:k.id,answers:answers},'Sent to laptop',function(){$('qSend').disabled=!qComplete()});
}
function decide(id,option){
  if(DEMO){toast('(demo) would pick option '+(option+1));return}
  var o=ctx&&ctx.ask&&ctx.ask.options&&ctx.ask.options[option];
  postAsk('/decide',{id:id,option:option},o&&o.tone==='deny'?'Denied':'Allowed',function(){});
}
function bindAsk(){
  $('qSend').onclick=function(e){e.stopPropagation();sendAnswer()};
}
