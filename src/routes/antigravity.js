'use strict';
// Antigravity telemetry pushed by hooks/agy-status-hook.js (CLI statusLine) and hooks/agy-activity-hook.js
// (global ~/.gemini/config/hooks.json across App, CLI, IDE).
const { sendStatus, readJsonBody } = require('../http-util');
const agy = require('../providers/antigravity');

module.exports = [
  { method: 'POST', path: '/agy-status', panel: true, handler: (req, res) => {
    readJsonBody(req, 16 * 1024, (b) => sendStatus(res, agy.ingestStatus(b) ? 204 : 400));
  } },
  { method: 'POST', path: '/agy-activity', panel: true, handler: (req, res) => {
    readJsonBody(req, 4 * 1024, (b) => sendStatus(res, agy.ingestActivity(b) ? 204 : 400));
  } },
];
