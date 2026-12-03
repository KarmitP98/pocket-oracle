'use strict';
const { POLL_MS } = require('../config');

function cacheWait(fetchedAt, now = Date.now()) {
  const age = now - Date.parse(fetchedAt);
  return age >= 0 && age < POLL_MS ? POLL_MS - age : 0;
}

function createUsagePoll(refresh, getFetchedAt, getRetryDelay = () => POLL_MS) {
  let inFlight = null;
  let retryAt = 0;

  function nextPollDelay() {
    const now = Date.now();
    return Math.min(2147483647, Math.max(0, cacheWait(getFetchedAt(), now), retryAt - now));
  }

  function poll() {
    if (inFlight) return inFlight;
    if (nextPollDelay() > 0) return Promise.resolve();
    inFlight = Promise.resolve().then(refresh).finally(() => {
      retryAt = Date.now() + getRetryDelay();
      inFlight = null;
    });
    return inFlight;
  }

  return { poll, nextPollDelay };
}

module.exports = { cacheWait, createUsagePoll };
