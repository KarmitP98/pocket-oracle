// Shared plumbing for the ask-sync hooks (Claude, Codex, Antigravity): read the hook event from stdin and POST
// to the loopback panel server, which holds the request open until the phone answers. Zero deps.
'use strict';
const http = require('http');

const PORT = parseInt(process.env.PORT, 10) || 8080;
// How long the phone gets to answer before the hook falls open and the AI's normal laptop prompt takes over.
const WAIT_MS = (Number(process.env.QUESTION_PHONE_WAIT_S) > 0 ? Number(process.env.QUESTION_PHONE_WAIT_S) : 90) * 1000;

// cb(status, body). status 0 = unreachable / timed out.
function postJson(urlPath, obj, timeoutMs, cb) {
  const data = JSON.stringify(obj);
  let called = false;
  const done = (s, b) => { if (!called) { called = true; cb(s, b); } };
  const req = http.request({
    host: '127.0.0.1', port: PORT, path: urlPath, method: 'POST', timeout: timeoutMs,
    headers: { 'X-Panel': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
  }, (res) => {
    let b = '';
    res.on('data', (c) => { b += c; });
    res.on('end', () => done(res.statusCode, b));
    res.on('error', () => done(0, ''));
  });
  req.on('timeout', () => { req.destroy(); });
  req.on('error', () => done(0, ''));
  req.end(data);
}

// cb(parsedObjectOrNull). Caps input so a huge event can't balloon memory.
function readStdinJson(cb) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { if (raw.length < 1024 * 1024) raw += d; });
  process.stdin.on('end', () => {
    let j = null;
    try { j = JSON.parse(raw); } catch (_) {}
    cb(j && typeof j === 'object' && !Array.isArray(j) ? j : null);
  });
}

// Parse the server's /question reply into answers ({question: label | [labels]}), or null.
function parseAnswers(status, body) {
  if (status !== 200) return null;
  try { const a = JSON.parse(body).answers; return a && typeof a === 'object' ? a : null; } catch (_) { return null; }
}

// Parse the server's /permission reply into the chosen option index, or -1.
function parseOption(status, body) {
  if (status !== 200) return -1;
  try { const i = JSON.parse(body).option; return Number.isInteger(i) ? i : -1; } catch (_) { return -1; }
}

module.exports = { PORT, WAIT_MS, postJson, readStdinJson, parseAnswers, parseOption };
