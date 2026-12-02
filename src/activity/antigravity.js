'use strict';
// Antigravity activity: per-model token/message tallies from documented transcript.jsonl files (App, CLI, IDE).
const fs = require('fs');
const path = require('path');
const { GEMINI_DIR } = require('../config');
const { tailLines } = require('../transcripts');
const { tally, weekStartMs } = require('./tally');

const BRAIN_ROOTS = [
  path.join(GEMINI_DIR, 'antigravity', 'brain'),
  path.join(GEMINI_DIR, 'antigravity-cli', 'brain'),
  path.join(GEMINI_DIR, 'antigravity-ide', 'brain'),
];
const scanState = new Map(); // file -> { pos, recs: Map(key -> rec) }
let activity = { today: null, week: null, byModel: [] };

function readNew(file, sid, st) {
  tailLines(file, st, (line) => {
    if (line.indexOf('"PLANNER_RESPONSE"') < 0) return;
    let j; try { j = JSON.parse(line); } catch (_) { return; }
    if (j.type !== 'PLANNER_RESPONSE' || !j.created_at) return;
    const ts = Date.parse(j.created_at);
    if (!Number.isFinite(ts)) return;
    const key = typeof j.step_index === 'number' ? String(j.step_index) : j.created_at;
    const model = typeof j.model === 'string' && j.model ? j.model : 'antigravity';
    st.recs.set(key, {
      ts, model, sid,
      inp: Number(j.input_tokens) || 0,
      out: Number(j.output_tokens) || 0,
      cache: Number(j.cache_read_tokens) || 0,
    });
  }, () => st.recs.clear());
}

// Rescans every transcript; returns the newest transcript mtime seen (0 if none).
function scanAgyActivity() {
  const now = new Date();
  const weekStart = weekStartMs(now);
  let newestMs = 0;
  for (const root of BRAIN_ROOTS) {
    let entries;
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { continue; }
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const p = path.join(root, d.name, '.system_generated', 'logs', 'transcript.jsonl');
      let mt;
      try { mt = fs.statSync(p).mtimeMs; } catch (_) { continue; }
      if (mt > newestMs) newestMs = mt;
      if (mt < weekStart) continue;
      let st = scanState.get(p);
      if (!st) { st = { pos: 0, recs: new Map() }; scanState.set(p, st); }
      readNew(p, d.name, st);
    }
  }
  activity = tally(scanState.values(), now); // records carry no cwd, so projects stays []
  return newestMs;
}

const getActivity = () => activity;

module.exports = { scanAgyActivity, getActivity };
