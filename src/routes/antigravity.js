'use strict';
// Antigravity telemetry pushed by hooks/agy-status-hook.js (CLI statusLine) and hooks/agy-activity-hook.js
// (global ~/.gemini/config/hooks.json across App, CLI, IDE).
const { sendStatus, readJsonBody } = require('../http-util');
const agy = require('../providers/antigravity');
const events = require('../events');

module.exports = [
  { method: 'POST', path: '/agy-status', panel: true, local: true, handler: (req, res) => {
    readJsonBody(req, 16 * 1024, (b) => {
      const ok = agy.ingestStatus(b);
      sendStatus(res, ok ? 204 : 400);
      if (ok) events.publish('usage');
    });
  } },
  { method: 'POST', path: '/agy-activity', panel: true, local: true, handler: (req, res) => {
    readJsonBody(req, 4 * 1024, (b) => sendStatus(res, agy.ingestActivity(b) ? 204 : 400));
  } },
];
