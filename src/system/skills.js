'use strict';
// Discovers installed skills for Antigravity, Codex, and Claude by scanning their local SKILL.md folders.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CLAUDE_DIR, CODEX_DIR, AGENTS_DIR, GEMINI_DIR } = require('../config');

const MAX_FRONTMATTER_BYTES = 4096;
const MAX_DESC_LEN = 160;
const SOURCE_RANK = { user: 0, shared: 1, plugin: 2, system: 3, builtin: 3 };

function expandHome(p) {
  if (typeof p !== 'string' || !p) return null;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return path.resolve(p);
}

function unquote(s) {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1).trim();
  return t;
}

function readHead(filePath, maxBytes) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(maxBytes);
    const n = fs.readSync(fd, buf, 0, maxBytes, 0);
    return buf.toString('utf8', 0, n);
  } catch (_) {
    return '';
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
  }
}

function parseSkillMeta(skillMdPath, fallbackName) {
  const raw = readHead(skillMdPath, MAX_FRONTMATTER_BYTES).replace(/^\uFEFF/, '');
  let name = fallbackName;
  let description = '';
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (fm) {
    const lines = fm[1].split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const rest = m[2].trim();
      if (key === 'name' && rest && !/^[>|][-+]?$/.test(rest)) {
        name = unquote(rest) || fallbackName;
      } else if (key === 'description') {
        if (/^[>|][-+]?$/.test(rest)) {
          const parts = [];
          while (i + 1 < lines.length) {
            const next = lines[i + 1];
            if (/^\s+/.test(next)) { parts.push(next.trim()); i++; }
            else if (next.trim() === '') { i++; }
            else break;
          }
          description = parts.join(' ');
        } else {
          description = unquote(rest);
        }
      }
    }
  }
  description = description.replace(/\s+/g, ' ').trim();
  if (description.length > MAX_DESC_LEN) description = description.slice(0, MAX_DESC_LEN - 1).trimEnd() + '\u2026';
  return { name: String(name || fallbackName).trim(), description };
}

function isDirEntry(dir, entry) {
  if (entry.isDirectory()) return true;
  if (entry.isSymbolicLink()) {
    try { return fs.statSync(path.join(dir, entry.name)).isDirectory(); } catch (_) { return false; }
  }
  return false;
}

function scanSkillDir(dir, source, group, includeDotDirs) {
  const out = [];
  if (!dir) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  for (const entry of entries) {
    if (!includeDotDirs && entry.name.startsWith('.')) continue;
    if (!isDirEntry(dir, entry)) continue;
    const mdPath = path.join(dir, entry.name, 'SKILL.md');
    if (!fs.existsSync(mdPath)) continue;
    const meta = parseSkillMeta(mdPath, entry.name);
    out.push({ name: meta.name, description: meta.description, source, group: group || null });
  }
  return out;
}

function readJsonSafe(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch (_) { return null; }
}

function extraGeminiSkillDirs() {
  const cfg = readJsonSafe(path.join(GEMINI_DIR, 'config', 'skills.json'));
  const entries = cfg && Array.isArray(cfg.entries) ? cfg.entries : [];
  const dirs = [];
  for (const item of entries) {
    const resolved = expandHome(item && item.path);
    if (resolved) dirs.push(resolved);
  }
  return dirs;
}

function scanAntigravityPlugins() {
  const out = [];
  const pluginsRoot = path.join(GEMINI_DIR, 'config', 'plugins');
  let entries;
  try { entries = fs.readdirSync(pluginsRoot, { withFileTypes: true }); } catch (_) { return out; }
  const cfg = readJsonSafe(path.join(GEMINI_DIR, 'config', 'config.json'));
  const pluginCfg = (cfg && cfg.plugins && typeof cfg.plugins === 'object') ? cfg.plugins : {};
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (!isDirEntry(pluginsRoot, entry)) continue;
    const pName = entry.name;
    if (pluginCfg[pName] && pluginCfg[pName].enabled === false) continue;
    const skillsDir = path.join(pluginsRoot, pName, 'skills');
    if (!fs.existsSync(skillsDir)) continue;
    const directMd = path.join(skillsDir, 'SKILL.md');
    if (fs.existsSync(directMd)) {
      const meta = parseSkillMeta(directMd, pName);
      out.push({ name: meta.name, description: meta.description, source: 'plugin', group: pName });
    }
    out.push(...scanSkillDir(skillsDir, 'plugin', pName, false));
  }
  return out;
}

function dedupeAndSort(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = item.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: item.name,
      description: item.description,
      source: item.source,
      group: item.group,
      runnable: key === 'easy-commit',
    });
  }
  out.sort((a, b) => {
    const ra = SOURCE_RANK[a.source] ?? 9;
    const rb = SOURCE_RANK[b.source] ?? 9;
    if (ra !== rb) return ra - rb;
    if (a.runnable !== b.runnable) return a.runnable ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  return out;
}

// Skills change rarely; a short cache keeps clients that poll /skills from rescanning the disk on every request.
const CACHE_MS = 30000;
let cached = null, cachedAt = 0;

function listSkillsByProvider() {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  cached = scanAllSkills();
  cachedAt = Date.now();
  return cached;
}

function scanAllSkills() {
  const agentsSkills = path.join(AGENTS_DIR, 'skills');

  const claudeItems = scanSkillDir(path.join(CLAUDE_DIR, 'skills'), 'user', null, false);

  const codexItems = [
    ...scanSkillDir(path.join(CODEX_DIR, 'skills'), 'user', null, false),
    ...scanSkillDir(agentsSkills, 'shared', null, false),
    ...scanSkillDir(path.join(CODEX_DIR, 'skills', '.system'), 'system', null, false),
  ];

  const agyUserDirs = new Set([
    path.resolve(path.join(GEMINI_DIR, 'config', 'skills')),
    ...extraGeminiSkillDirs(),
    path.resolve(path.join(GEMINI_DIR, 'antigravity', 'skills')),
  ]);
  const agyItems = [];
  for (const d of agyUserDirs) agyItems.push(...scanSkillDir(d, 'user', null, false));
  agyItems.push(...scanSkillDir(agentsSkills, 'shared', null, false));
  agyItems.push(...scanAntigravityPlugins());
  agyItems.push(...scanSkillDir(path.join(GEMINI_DIR, 'antigravity', 'builtin', 'skills'), 'builtin', null, false));

  return {
    byProvider: {
      antigravity: dedupeAndSort(agyItems),
      codex: dedupeAndSort(codexItems),
      claude: dedupeAndSort(claudeItems),
    },
  };
}

module.exports = { listSkillsByProvider };
