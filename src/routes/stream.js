'use strict';
// Unified SSE stream for any client: GET /api/v1/stream?topics=context,usage,asks,laptop (default: all).
// Each message is a named event (`event: usage`) whose data is that topic's full JSON snapshot.
const events = require('../events');

function stream(req, res, query) {
  const raw = query.get('topics');
  const wanted = raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : events.topicNames();
  events.subscribe(req, res, wanted, true);
}

module.exports = [
  { method: 'GET', path: '/stream', handler: stream },
];
