'use strict';
// Shared helpers for reading Claude Code / Antigravity JSONL transcripts.
const fs = require('fs');
const path = require('path');
const { CLAUDE_PROJECTS_DIR } = require('./config');

const baseName = (p) => (p ? p.split(/[\\/]/).filter(Boolean).pop() || null : null);

// Windows paths differ in case and slash style between process cwd and the transcript's "cwd"; compare normalised.
const normDir = (d) => String(d || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const sameDir = (a, b) => normDir(a) === normDir(b);

// Full cwd = first "cwd" in the transcript head.
function projectOf(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(32768);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(buf.toString('utf8', 0, n));
    if (!m) return null;
    return JSON.parse('"' + m[1] + '"');
  } catch (_) { return null; }
}

// Calls fn(fullPath) for every *.jsonl one level under ~/.claude/projects. Unreadable dirs are skipped.
function forEachClaudeTranscript(fn) {
  try {
    for (const d of fs.readdirSync(CLAUDE_PROJECTS_DIR, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const dir = path.join(CLAUDE_PROJECTS_DIR, d.name);
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith('.jsonl')) fn(path.join(dir, f));
      }
    }
  } catch (_) {}
}

// Incremental tail: reads complete lines appended since st.pos, calls onLine for each, advances st.pos.
// If the file shrank (replaced), st.pos resets and onReset runs first.
function tailLines(file, st, onLine, onReset) {
  let size;
  try { size = fs.statSync(file).size; } catch (_) { return; }
  if (size < st.pos) { st.pos = 0; if (onReset) onReset(); }
  if (size === st.pos) return;
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - st.pos);
    fs.readSync(fd, buf, 0, buf.length, st.pos);
    const lastNl = buf.lastIndexOf(10);
    if (lastNl < 0) return; // no complete line yet
    const text = buf.toString('utf8', 0, lastNl + 1);
    st.pos += lastNl + 1;
    for (const line of text.split('\n')) if (line) onLine(line);
  } finally { fs.closeSync(fd); }
}

module.exports = { baseName, sameDir, projectOf, forEachClaudeTranscript, tailLines };
