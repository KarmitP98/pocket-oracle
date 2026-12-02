'use strict';
// Persistent ctx-helper.ps1 child: emits context on foreground changes and periodic idle/media updates.
// Volume commands go the other way through VOL_CMD_FILE, which the helper applies.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { SCRIPTS_DIR, VOL_CMD_FILE } = require('../config');

const PROVIDERS = ['claude', 'codex', 'antigravity'];
const events = new EventEmitter();
let ctx = { app: null, devProvider: null, locked: false, idleSec: 0, media: null, vol: null, t: 0 };

function startHelper() {
  const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(SCRIPTS_DIR, 'ctx-helper.ps1'), '-ParentPid', String(process.pid), '-CmdFile', VOL_CMD_FILE], { windowsHide: true });
  let buf = '';
  ps.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const j = JSON.parse(line);
        const dp = PROVIDERS.includes(j.devProvider) ? j.devProvider : null;
        ctx = { app: j.app || null, devProvider: dp, locked: !!j.locked, idleSec: j.idleSec || 0, media: j.media || null, vol: j.vol || null, t: Date.now() };
        events.emit('context', ctx);
      } catch (_) {}
    }
  });
  ps.on('exit', () => setTimeout(startHelper, 5000)); // restart if it dies
  ps.on('error', () => {});
}

// Strict whitelist: set <0-100> | up | down | mute.
function sendVolume(body) {
  let c = null;
  if (body && body.action === 'set' && Number.isInteger(body.level) && body.level >= 0 && body.level <= 100) c = { action: 'set', level: body.level };
  else if (body && ['up', 'down', 'mute'].includes(body.action)) c = { action: body.action };
  if (!c) return false;
  try { fs.writeFileSync(VOL_CMD_FILE, JSON.stringify(c)); return true; } catch (_) { return false; }
}

// Strict whitelist: seek <finite seconds 0..86400>; the helper clamps to the track length.
function sendSeek(body) {
  if (!body || typeof body.pos !== 'number' || !Number.isFinite(body.pos) || body.pos < 0 || body.pos > 86400) return false;
  try { fs.writeFileSync(VOL_CMD_FILE, JSON.stringify({ action: 'seek', pos: body.pos })); return true; } catch (_) { return false; }
}

const getCtx = () => ctx;

module.exports = { startHelper, sendVolume, sendSeek, getCtx, onContext: (fn) => events.on('context', fn) };
