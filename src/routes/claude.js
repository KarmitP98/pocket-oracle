'use strict';
// Claude usage pushed by hooks/claude-status-hook.js (Claude Code statusLine rate_limits): no API call needed.
const { sendStatus, readJsonBody } = require('../http-util');
const claude = require('../providers/claude');

module.exports = [
  { method: 'POST', path: '/claude-status', panel: true, handler: (req, res) => {
    readJsonBody(req, 4 * 1024, (b) => sendStatus(res, claude.ingestStatusline(b) ? 204 : 400));
  } },
];
