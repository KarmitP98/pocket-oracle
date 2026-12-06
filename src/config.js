'use strict';
// Environment-driven settings and fixed paths. Runtime state files stay at the repo root (gitignored).
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const POLL_MS = Number(process.env.POLL_MS || 120000);
const CLAUDE_DIR = process.env.CLAUDE_DIR || path.join(os.homedir(), '.claude');
const CODEX_DIR = process.env.CODEX_DIR || path.join(os.homedir(), '.codex');
const AGENTS_DIR = process.env.AGENTS_DIR || path.join(os.homedir(), '.agents');
const GEMINI_DIR = process.env.GEMINI_DIR || path.join(os.homedir(), '.gemini');
// Loopback by default (phone via adb reverse). LAN=1 (or HOST=0.0.0.0) opts in to serving the local network.
const HOST = process.env.HOST || (process.env.LAN === '1' ? '0.0.0.0' : '127.0.0.1');
const IS_LOOPBACK_HOST = HOST === '127.0.0.1' || HOST === '::1' || HOST === 'localhost';

module.exports = {
  PORT: Number(process.env.PORT || 8080),
  HOST,
  IS_LOOPBACK_HOST,
  AUTH_MODE: process.env.AUTH_MODE || 'none', // only 'none' today; see src/auth.js
  CORS_ORIGIN: process.env.CORS_ORIGIN || (IS_LOOPBACK_HOST ? '' : '*'),
  API_URL: process.env.USAGE_API_URL || 'https://api.anthropic.com/api/oauth/usage',
  POLL_MS,
  STALE_MS: 3 * POLL_MS,
  CLAUDE_DIR,
  CODEX_DIR,
  AGENTS_DIR,
  CLAUDE_PROJECTS_DIR: path.join(CLAUDE_DIR, 'projects'),
  CRED_PATH: path.join(CLAUDE_DIR, '.credentials.json'),
  GEMINI_DIR,
  AGY_BIN: process.env.AGY_BIN || 'agy',
  PUBLIC_DIR: path.join(ROOT, 'public'),
  SCRIPTS_DIR: path.join(ROOT, 'scripts'),
  LAST_USAGE_FILE: path.join(ROOT, '.last-usage.json'),
  LAST_AGY_USAGE_FILE: path.join(ROOT, '.last-agy-usage.json'),
  VOL_CMD_FILE: path.join(ROOT, '.vol-cmd.json'), // server drops a command here, the helper applies it
};
