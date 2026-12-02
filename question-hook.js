// Claude Code hook: mirror AskUserQuestion cards to the phone panel and take the phone's answer back.
//   node question-hook.js pre    PreToolUse  (matcher AskUserQuestion): show on phone, wait, inject answer
//   node question-hook.js post   PostToolUse (matcher AskUserQuestion): question answered -> clear phone
// FAILS OPEN: any problem (server down, bad payload, timeout, laptop answered first) prints nothing and
// exits 0, so Claude shows its normal laptop card. Zero deps; talks to the loopback panel server only.
const http = require('http');

const PORT = parseInt(process.env.PORT, 10) || 8080;
// How long the phone gets to answer. In a terminal `claude` the laptop card is hidden while this hook runs, so
// after the window we fall open and the normal laptop card shows (the phone screen clears when we hang up).
const WAIT_MS = (Number(process.env.QUESTION_PHONE_WAIT_S) > 0 ? Number(process.env.QUESTION_PHONE_WAIT_S) : 90) * 1000;
const mode = process.argv[2] === 'post' ? 'post' : 'pre';

function postJson(path, obj, timeoutMs, cb) {
  const data = JSON.stringify(obj);
  const req = http.request({
    host: '127.0.0.1', port: PORT, path, method: 'POST', timeout: timeoutMs,
    headers: { 'X-Panel': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
  }, (res) => {
    let b = '';
    res.on('data', (c) => { b += c; });
    res.on('end', () => cb(res.statusCode, b));
    res.on('error', () => cb(0, ''));
  });
  req.on('timeout', () => { req.destroy(); });
  req.on('error', () => cb(0, ''));
  req.end(data);
}

let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let j = null;
  try { j = JSON.parse(raw); } catch (_) {}
  if (!j || j.tool_name !== 'AskUserQuestion' || !j.tool_use_id) return process.exit(0);
  const id = String(j.session_id || '') + ':' + j.tool_use_id;

  if (mode === 'post') return postJson('/question-clear', { id }, 3000, () => process.exit(0));

  const questions = j.tool_input && j.tool_input.questions;
  if (!Array.isArray(questions)) return process.exit(0);
  postJson('/question', { id, questions }, WAIT_MS, (status, body) => {
    if (status !== 200) return process.exit(0); // 204 cleared/expired, 400/409 rejected, 0 unreachable
    let answers = null;
    try { answers = JSON.parse(body).answers; } catch (_) {}
    if (!answers || typeof answers !== 'object') return process.exit(0);
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'Answered from the phone panel',
        updatedInput: { questions, answers },
      },
    }));
    process.exit(0);
  });
});
