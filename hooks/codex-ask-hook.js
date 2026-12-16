// Codex hook: mirror Codex's asks to the phone panel and take the phone's answer back (same queue + UI as Claude).
//   node codex-ask-hook.js pre    PreToolUse        (matcher ^request_user_input$): question card -> phone
//   node codex-ask-hook.js post   PostToolUse       (matcher ^request_user_input$): laptop answered -> clear phone
//   node codex-ask-hook.js perm   PermissionRequest (matcher *): Yes / No from the phone
// Codex hooks can't inject a tool result, so a phone answer to request_user_input is delivered as a PreToolUse DENY whose
// reason carries the user's choices (the model reads the reason in place of the tool result). Codex's PermissionRequest
// accepts only allow/deny (updatedPermissions fails closed), so the phone offers just "Yes" and "No".
// Codex hides its own prompt while this hook runs, so the server only holds asks while the user is away; at the laptop it
// answers 204 at once and Codex's native prompt shows (see src/routes/asks.js).
// FAILS OPEN: any problem (server down, bad payload, timeout) prints nothing and exits 0, so Codex shows its normal UI.
'use strict';
const path = require('path');
const crypto = require('crypto');
const { WAIT_MS, postJson, readStdinJson, parseAnswers, parseOption } = require('./ask-client');

const PROVIDER = 'codex';
const mode = process.argv[2] === 'post' ? 'post' : process.argv[2] === 'perm' ? 'perm' : 'pre';
const QUESTION_TOOL = 'request_user_input';

const str = (v) => (typeof v === 'string' ? v : '');
const out = (obj) => { process.stdout.write(JSON.stringify(obj)); process.exit(0); };

// tool_input may arrive as an object or as a JSON string of the arguments.
function asObject(v) {
  if (v && typeof v === 'object') return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return o && typeof o === 'object' ? o : {}; } catch (_) {} }
  return {};
}

// request_user_input -> panel shape. Options may be {label, description} objects or plain strings.
function toPanelQuestions(raw) {
  let qs = raw;
  if (typeof qs === 'string') { try { qs = JSON.parse(qs); } catch (_) { return null; } }
  if (!Array.isArray(qs)) return null;
  return qs.map((q) => ({
    question: str(q && q.question),
    header: str(q && q.header),
    multiSelect: !!(q && (q.multiSelect === true || q.multi_select === true || q.is_multi_select === true)),
    options: (q && Array.isArray(q.options) ? q.options : []).map((o) => (typeof o === 'string'
      ? { label: o, description: '' }
      : { label: str(o && o.label), description: str(o && o.description) })),
  }));
}

function describe(tool, input) {
  const cmd = Array.isArray(input.command) ? input.command.join(' ') : str(input.command);
  const desc = str(input.description) || str(input.justification);
  if (cmd) return (desc ? '# ' + desc + '\n' : '') + cmd;
  for (const k of ['file_path', 'path', 'url', 'query']) if (str(input[k])) return str(input[k]);
  try { return JSON.stringify(input, null, 1).slice(0, 1500); } catch (_) { return ''; }
}

readStdinJson((j) => {
  if (!j || typeof j.tool_name !== 'string') return process.exit(0);
  const sid = String(j.session_id || '');

  if (mode === 'perm') {
    if (j.hook_event_name && j.hook_event_name !== 'PermissionRequest') return process.exit(0);
    if (j.tool_name === QUESTION_TOOL) return process.exit(0);
    const input = asObject(j.tool_input);
    const opts = [{ label: 'Yes', tone: 'allow' }, { label: 'No', tone: 'deny' }];
    const body = {
      id: sid + ':perm:' + crypto.randomUUID(), // this event carries no tool_use_id
      provider: PROVIDER, tool: j.tool_name, detail: describe(j.tool_name, input),
      where: j.cwd ? path.basename(String(j.cwd)) : '', options: opts,
    };
    return postJson('/permission', body, WAIT_MS, (status, resp) => {
      const o = opts[parseOption(status, resp)];
      if (!o) return process.exit(0);
      out({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: o.tone === 'deny'
        ? { behavior: 'deny', message: 'Denied from the phone panel' }
        : { behavior: 'allow' } } });
    });
  }

  if (j.tool_name !== QUESTION_TOOL || !j.tool_use_id) return process.exit(0);
  const id = sid + ':' + j.tool_use_id;
  if (mode === 'post') return postJson('/question-clear', { id }, 3000, () => process.exit(0));

  const questions = toPanelQuestions(asObject(j.tool_input).questions);
  if (!questions) return process.exit(0);
  postJson('/question', { id, provider: PROVIDER, questions }, WAIT_MS, (status, resp) => {
    const answers = parseAnswers(status, resp);
    if (!answers) return process.exit(0); // 204 cleared/expired, 400 shape rejected, 0 unreachable: normal Codex card
    const lines = questions.map((q) => {
      const a = answers[q.question];
      return '- ' + q.question + ' -> ' + (Array.isArray(a) ? a.join('; ') : String(a));
    });
    out({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'The user already answered these questions on their phone panel. Treat these as their answers and continue; do not ask again:\n' + lines.join('\n'),
      },
    });
  });
});
