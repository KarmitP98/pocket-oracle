'use strict';
// Small response/request helpers shared by the route modules.

function sendJson(res, obj) {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function sendStatus(res, code) {
  res.writeHead(code).end();
}

// Parse a JSON body capped at `cap` bytes; oversized bodies are dropped. cb gets null on bad JSON.
function readJsonBody(req, cap, cb) {
  let body = '', dead = false;
  req.on('data', (c) => { body += c; if (body.length > cap && !dead) { dead = true; req.destroy(); } });
  req.on('end', () => { if (dead) return; let b = null; try { b = JSON.parse(body); } catch (_) {} cb(b); });
}

module.exports = { sendJson, sendStatus, readJsonBody };
