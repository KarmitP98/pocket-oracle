'use strict';
// Resolves the user's current active git workspace across Antigravity, Codex, and Claude.
// Skips internal scratch workspaces (e.g. Claude Desktop AppData scratch dirs) and always prefers
// the most recently active real workspace on disk.
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { CODEX_DIR, GEMINI_DIR } = require('../config');
const { forEachClaudeTranscript, projectOf } = require('../transcripts');

const AGY_BRAIN_ROOTS = [
  path.join(GEMINI_DIR, 'antigravity', 'brain'),
  path.join(GEMINI_DIR, 'antigravity-cli', 'brain'),
  path.join(GEMINI_DIR, 'antigravity-ide', 'brain'),
];

function isScratchPath(p) {
  return /[\\/](Claude-Data|scratch-workspaces)[\\/]/i.test(String(p || ''));
}

function isDir(p) {
  if (!p || typeof p !== 'string') return false;
  try { return fs.statSync(p).isDirectory(); } catch (_) { return false; }
}

function isGitRepo(dir) {
  if (!isDir(dir)) return false;
  let cur = path.resolve(dir);
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(cur, '.git'))) return true;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return false;
}

function validWorkspace(dir) {
  return isDir(dir) && !isScratchPath(dir);
}

function uriToDir(uri) {
  if (typeof uri !== 'string' || !uri) return null;
  if (uri.startsWith('file://')) {
    try { return fileURLToPath(uri); } catch (_) { return null; }
  }
  return uri;
}

function newestAgyTranscriptMs() {
  let best = 0;
  for (const root of AGY_BRAIN_ROOTS) {
    let entries;
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { continue; }
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const p = path.join(root, d.name, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        const mt = fs.statSync(p).mtimeMs;
        if (mt > best) best = mt;
      } catch (_) {}
    }
  }
  return best;
}

function detectAgyProjectFile() {
  const projDir = path.join(GEMINI_DIR, 'config', 'projects');
  let entries;
  try { entries = fs.readdirSync(projDir, { withFileTypes: true }); } catch (_) { return null; }
  const files = [];
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue;
    const full = path.join(projDir, e.name);
    try { files.push({ full, mt: fs.statSync(full).mtimeMs }); } catch (_) {}
  }
  files.sort((a, b) => b.mt - a.mt);
  for (const f of files) {
    let j;
    try { j = JSON.parse(fs.readFileSync(f.full, 'utf8')); } catch (_) { continue; }
    const resources = j && j.projectResources && Array.isArray(j.projectResources.resources)
      ? j.projectResources.resources : [];
    for (const r of resources) {
      if (!r || typeof r !== 'object') continue;
      const uri = (r.gitFolder && r.gitFolder.folderUri)
        || (r.localFolder && r.localFolder.folderUri)
        || (r.workspaceFolder && r.workspaceFolder.folderUri)
        || r.folderUri;
      const dir = uriToDir(uri);
      if (validWorkspace(dir)) return { cwd: dir, ts: f.mt };
    }
  }
  return null;
}

function detectAgyWorkspace(agyProvider) {
  const hookCwd = agyProvider && typeof agyProvider.getCwd === 'function' ? agyProvider.getCwd() : null;
  const hookIso = agyProvider && typeof agyProvider.getLastActivity === 'function' ? agyProvider.getLastActivity() : null;
  const hookTs = hookIso ? Date.parse(hookIso) || 0 : 0;
  const brainTs = newestAgyTranscriptMs();
  if (validWorkspace(hookCwd)) {
    return { provider: 'antigravity', cwd: hookCwd, ts: Math.max(hookTs, brainTs), git: isGitRepo(hookCwd) };
  }
  const proj = detectAgyProjectFile();
  if (proj) {
    return { provider: 'antigravity', cwd: proj.cwd, ts: Math.max(proj.ts, brainTs), git: isGitRepo(proj.cwd) };
  }
  return null;
}

function readCodexSessionCwd(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const firstLine = buf.toString('utf8', 0, n).split(/\r?\n/, 1)[0];
    const j = JSON.parse(firstLine);
    if (!j || j.type !== 'session_meta' || !j.payload) return null;
    if (j.payload.source && j.payload.source.subagent) return null;
    return typeof j.payload.cwd === 'string' ? j.payload.cwd : null;
  } catch (_) {
    return null;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
  }
}

function detectCodexWorkspace() {
  const sessRoot = path.join(CODEX_DIR, 'sessions');
  const files = [];
  const walkDays = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (depth < 3 && e.isDirectory()) {
        walkDays(full, depth + 1);
        if (files.length >= 20) return;
      } else if (depth === 3 && e.isFile() && e.name.endsWith('.jsonl')) {
        try { files.push({ full, mt: fs.statSync(full).mtimeMs }); } catch (_) {}
      }
    }
  };
  walkDays(sessRoot, 0);
  files.sort((a, b) => b.mt - a.mt);
  for (const f of files) {
    const cwd = readCodexSessionCwd(f.full);
    if (validWorkspace(cwd)) return { provider: 'codex', cwd, ts: f.mt, git: isGitRepo(cwd) };
  }
  return null;
}

function detectClaudeWorkspace() {
  const rows = [];
  forEachClaudeTranscript((p) => {
    try { rows.push({ p, mt: fs.statSync(p).mtimeMs }); } catch (_) {}
  });
  rows.sort((a, b) => b.mt - a.mt);
  let fallback = null;
  for (const r of rows) {
    const cwd = projectOf(r.p);
    if (!validWorkspace(cwd)) continue;
    const git = isGitRepo(cwd);
    if (git) return { provider: 'claude', cwd, ts: r.mt, git: true };
    if (!fallback) fallback = { provider: 'claude', cwd, ts: r.mt, git: false };
  }
  return fallback;
}

// Pick the current active workspace for launching skills.
// Always prefers real git workspaces; among those, chooses the most recently active workspace
// (or the focused provider's workspace when freshly active), falling back to process.cwd().
function resolveCurrentWorkspace(opts) {
  const agyProvider = opts && opts.agy;
  const focusedProvider = opts && opts.focusedProvider;
  const candidates = [
    detectAgyWorkspace(agyProvider),
    detectCodexWorkspace(),
    detectClaudeWorkspace(),
  ].filter(Boolean);

  const gitCandidates = candidates.filter((c) => c.git);
  const pool = gitCandidates.length ? gitCandidates : candidates;

  if (pool.length) {
    pool.sort((a, b) => b.ts - a.ts);
    if (focusedProvider) {
      const focused = pool.find((c) => c.provider === focusedProvider);
      // If the focused provider has activity within 10 minutes of the newest overall activity, use it.
      if (focused && (pool[0].ts - focused.ts) <= 10 * 60 * 1000) return focused.cwd;
    }
    return pool[0].cwd;
  }

  const serverCwd = process.cwd();
  return validWorkspace(serverCwd) ? serverCwd : null;
}

module.exports = { isScratchPath, isGitRepo, validWorkspace, resolveCurrentWorkspace };
