'use strict';
// Single auth seam: the router asks authorize() once per request, before any route runs.
// AUTH_MODE=none (default) lets every request through. To add auth later, implement a mode here
// (e.g. 'token': compare `Authorization: Bearer <t>`, or `?token=<t>` for EventSource, which can't set headers,
// against a secret from config with crypto.timingSafeEqual) and return { ok: false, code: 401 } on mismatch.
// Loopback callers (the phone via adb reverse, local hooks) could stay exempt so existing setups keep working.
const { AUTH_MODE } = require('./config');

// route is the matched route entry, or null for static files / discovery.
function authorize(req, route, query) { // eslint-disable-line no-unused-vars
  switch (AUTH_MODE) {
    case 'none': return { ok: true };
    default: return { ok: false, code: 500 }; // unknown mode: fail closed
  }
}

module.exports = { authorize };
