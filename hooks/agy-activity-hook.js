// Global Antigravity hook (App 2.0, CLI, IDE): reports active workspace, model, and turn timestamp to the panel server.
// Installed in ~/.gemini/config/hooks.json (SessionStart, PostInvocation, Stop) via `node installers/install-agy-hooks.js`.
// FAILS OPEN: always prints `{}` and exits 0 so Antigravity execution is never blocked or altered.
// Zero deps; talks to loopback only; never forwards user prompts (lastUserInput).
'use strict';
const http = require('http');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const TIMEOUT_MS = 1500;

function reply() {
  try { process.stdout.write('{}\n'); } catch (_) {}
  process.exit(0);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { if (raw.length < 131072) raw += c; });
process.stdin.on('end', () => {
  let j = null;
  try { j = JSON.parse(raw); } catch (_) {}
  if (!j || typeof j !== 'object') return reply();

  const ws = Array.isArray(j.workspacePaths) && typeof j.workspacePaths[0] === 'string' ? j.workspacePaths[0] : '';
  const payload = {
    cwd: typeof j.cwd === 'string' && j.cwd ? j.cwd : ws,
    workspacePath: ws,
    model: typeof j.modelName === 'string' ? j.modelName : '',
    conversationId: typeof j.conversationId === 'string' ? j.conversationId : '',
    event: typeof j.hookEventName === 'string' ? j.hookEventName : '',
  };

  const data = JSON.stringify(payload);
  let done = false;
  const finish = () => { if (!done) { done = true; reply(); } };
  const timer = setTimeout(finish, TIMEOUT_MS + 300);
  timer.unref();

  const req = http.request({
    host: '127.0.0.1',
    port: PORT,
    path: '/agy-activity',
    method: 'POST',
    timeout: TIMEOUT_MS,
    headers: {
      'X-Panel': '1',
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data),
    },
  }, (res) => {
    res.resume();
    res.on('end', finish);
    res.on('error', finish);
  });
  req.on('timeout', () => { req.destroy(); finish(); });
  req.on('error', finish);
  req.end(data);
});
