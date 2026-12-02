'use strict';
// Claude Code activity: per-model token/message tallies from ~/.claude/projects transcripts (incremental).
const fs = require('fs');
const { forEachClaudeTranscript, tailLines } = require('../transcripts');
const { tally, weekStartMs } = require('./tally');

const scanState = new Map(); // file -> { pos, recs: Map(messageId -> rec) }
let activity = { today: null, week: null, byModel: [] };

function readNew(file, st) {
  tailLines(file, st, (line) => {
    if (line.indexOf('"usage"') < 0) return;
    let j; try { j = JSON.parse(line); } catch (_) { return; }
    const m = j.message;
    if (j.type !== 'assistant' || !m || !m.usage || !m.model || m.model[0] === '<') return;
    const u = m.usage, id = m.id || j.uuid;
    const prev = st.recs.get(id);
    const out = u.output_tokens || 0;
    if (prev && prev.out > out) return; // keep the fullest snapshot of a streamed message
    st.recs.set(id, {
      ts: Date.parse(j.timestamp), model: m.model, sid: j.sessionId, cwd: j.cwd,
      inp: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0),
      out, cache: u.cache_read_input_tokens || 0,
    });
  }, () => st.recs.clear());
}

function scanActivity() {
  const now = new Date();
  const weekStart = weekStartMs(now);
  forEachClaudeTranscript((p) => {
    try { if (fs.statSync(p).mtimeMs < weekStart) return; } catch (_) { return; }
    let st = scanState.get(p);
    if (!st) { st = { pos: 0, recs: new Map() }; scanState.set(p, st); }
    readNew(p, st);
  });
  activity = tally(scanState.values(), now);
}

const getActivity = () => activity;

module.exports = { scanActivity, getActivity };
