// Claude Code statusLine wrapper: forwards the 5h / 7d rate_limits Claude Code already hands every statusLine
// command to the local panel server, then runs the user's ORIGINAL statusLine command unchanged.
// Installed by `node installers/install-claude-statusline.js` as: node "<this>" --then-b64 <base64 of original command>
// FAILS OPEN: a dead server or bad JSON never affects the status line. Zero deps; loopback only.
// Only numbers from rate_limits are sent (no paths, prompts, session ids).
'use strict';
const http = require('http');
const { spawn } = require('child_process');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const TIMEOUT_MS = 1500;

const i = process.argv.indexOf('--then-b64');
let original = '';
if (i > 0 && process.argv[i + 1]) {
  try { original = Buffer.from(process.argv[i + 1], 'base64').toString('utf8'); } catch (_) {}
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { if (raw.length < 1048576) raw += c; });
process.stdin.on('end', () => {
  let pending = 0, code = 0;
  const done = () => { if (--pending <= 0) process.exit(code); };

  if (original) { // run the user's real status line with the same stdin; its stdout is ours
    pending++;
    const child = spawn(original, { shell: true, stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
    child.on('error', done);
    child.on('exit', (c) => { code = c || 0; done(); });
    child.stdin.on('error', () => {});
    child.stdin.end(raw);
  }

  let rl = null;
  try { const j = JSON.parse(raw); rl = j && j.rate_limits; } catch (_) {}
  if (rl && typeof rl === 'object') {
    const win = (w) => (w && typeof w.used_percentage === 'number' && Number.isFinite(w.used_percentage)
      ? { used_percentage: w.used_percentage, resets_at: typeof w.resets_at === 'number' ? w.resets_at : null } : null);
    const data = JSON.stringify({ rate_limits: { five_hour: win(rl.five_hour), seven_day: win(rl.seven_day) } });
    pending++;
    const req = http.request({
      host: '127.0.0.1', port: PORT, path: '/claude-status', method: 'POST', timeout: TIMEOUT_MS,
      headers: { 'X-Panel': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => { res.resume(); res.on('end', done); res.on('error', done); });
    req.on('timeout', () => { req.destroy(); });
    req.on('error', done);
    req.end(data);
  }
  if (pending === 0) process.exit(0);
  setTimeout(() => process.exit(code), 10000).unref(); // never hang the status line
});
