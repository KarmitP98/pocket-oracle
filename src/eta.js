'use strict';
// Time-to-limit estimate: linear slope of utilization over recent samples, scoped to the current reset window.
// History entries: { t, f, s, fw, sw } (fw/sw = window id, minute-rounded reset time).
const HIST_MS = 6 * 3600e3;
const winId = (iso) => (iso ? Math.round(Date.parse(iso) / 60000) : null);

function computeEta(history, key, wkey, lookbackMs, cur, resetIso) {
  if (cur == null || !resetIso) return { status: 'unknown', ms: null };
  const now = Date.now(), wid = winId(resetIso);
  const pts = history.filter((h) => h[wkey] === wid && now - h.t <= lookbackMs && h[key] != null);
  if (pts.length < 2) return { status: 'unknown', ms: null };
  const dt = now - pts[0].t, dv = cur - pts[0][key];
  if (dt < 5 * 60000) return { status: 'unknown', ms: null };
  if (dv <= 0) return { status: 'safe', ms: null };
  const ms = (100 - cur) / (dv / dt);
  if (now + ms >= Date.parse(resetIso)) return { status: 'safe', ms: null };
  return { status: 'hit', ms: Math.round(ms) };
}

// ETA for both windows from an already-updated history.
function etaFor(history, fiveHour, sevenDay, resets) {
  return {
    fiveHour: computeEta(history, 'f', 'fw', 45 * 60000, fiveHour, resets.fiveHour),
    sevenDay: computeEta(history, 's', 'sw', 6 * 3600e3, sevenDay, resets.sevenDay),
  };
}

function pushSample(history, now, fiveHour, sevenDay, resets) {
  history.push({ t: now, f: fiveHour, s: sevenDay, fw: winId(resets.fiveHour), sw: winId(resets.sevenDay) });
  while (history.length && now - history[0].t > HIST_MS) history.shift();
}

// Record a sample, then estimate.
function sampleEta(history, fiveHour, sevenDay, resets) {
  pushSample(history, Date.now(), fiveHour, sevenDay, resets);
  return etaFor(history, fiveHour, sevenDay, resets);
}

module.exports = { sampleEta, pushSample, etaFor };
