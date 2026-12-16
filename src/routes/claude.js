'use strict';
// Claude usage pushed by hooks/claude-status-hook.js (Claude Code statusLine rate_limits): no API call needed.
const { sendStatus, readJsonBody } = require('../http-util');
const claude = require('../providers/claude');
const events = require('../events');

module.exports = [
  { method: 'POST', path: '/claude-status', panel: true, local: true, handler: (req, res) => {
    readJsonBody(req, 4 * 1024, (b) => {
      const ok = claude.ingestStatusline(b);
      sendStatus(res, ok ? 204 : 400);
      if (ok) events.publish('usage');
    });
  } },
];
