// Antigravity CLI (agy) statusLine hook: forwards documented quota & session telemetry to the local panel server.
// Installed in ~/.gemini/antigravity-cli/settings.json via `node installers/install-agy-hooks.js` with `stack_with_default: true`.
// FAILS OPEN: any error or timeout exits 0 with empty stdout so the built-in agy status line is unaffected.
// Zero deps; talks to loopback only; strips PII (email, titles, prompts).
'use strict';
const http = require('http');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const TIMEOUT_MS = 1500;

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { if (raw.length < 131072) raw += c; });
process.stdin.on('end', () => {
  let j = null;
  try { j = JSON.parse(raw); } catch (_) {}
  if (!j || typeof j !== 'object') return process.exit(0);

  // Whitelist only documented telemetry fields needed by the panel (never email, titles, or prompts).
  const payload = {};
  if (j.quota && typeof j.quota === 'object' && !Array.isArray(j.quota)) payload.quota = j.quota;
  if (j.context_window && typeof j.context_window === 'object') {
    payload.context_window = {
      used_percentage: j.context_window.used_percentage,
      remaining_percentage: j.context_window.remaining_percentage,
      total_input_tokens: j.context_window.total_input_tokens,
      total_output_tokens: j.context_window.total_output_tokens,
      context_window_size: j.context_window.context_window_size,
    };
  }
  if (j.model && typeof j.model === 'object') {
    payload.model = {
      id: typeof j.model.id === 'string' ? j.model.id : '',
      display_name: typeof j.model.display_name === 'string' ? j.model.display_name : '',
      effort: typeof j.model.effort === 'string' ? j.model.effort : '',
    };
  }
  if (typeof j.cwd === 'string') payload.cwd = j.cwd;
  if (j.workspace && typeof j.workspace === 'object') {
    payload.workspace = {
      project_dir: typeof j.workspace.project_dir === 'string' ? j.workspace.project_dir : '',
      current_dir: typeof j.workspace.current_dir === 'string' ? j.workspace.current_dir : '',
    };
  }
  if (typeof j.plan_tier === 'string') payload.plan_tier = j.plan_tier;
  if (j.cost && typeof j.cost === 'object' && typeof j.cost.total_usd === 'number') {
    payload.cost = { total_usd: j.cost.total_usd, estimated: !!j.cost.estimated };
  }
  if (typeof j.agent_state === 'string') payload.agent_state = j.agent_state;
  if (typeof j.version === 'string') payload.version = j.version;

  const data = JSON.stringify(payload);
  let done = false;
  const finish = () => { if (!done) { done = true; process.exit(0); } };
  const timer = setTimeout(finish, TIMEOUT_MS + 300);
  timer.unref();

  const req = http.request({
    host: '127.0.0.1',
    port: PORT,
    path: '/agy-status',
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
