'use strict';
// Fixed laptop actions the phone can trigger. No caller-supplied command strings.
const path = require('path');
const { execFile } = require('child_process');
const { SCRIPTS_DIR } = require('../config');

function openTaskMgr() {
  execFile('cmd.exe', ['/c', 'start', '', 'taskmgr.exe'], { windowsHide: true }, () => {});
}

function mediaKey(action) {
  if (!['playpause', 'next', 'prev'].includes(action)) return false;
  execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(SCRIPTS_DIR, 'mediakey.ps1'), '-Action', action],
    { windowsHide: true, timeout: 8000 }, () => {});
  return true;
}

// Opens a visible terminal that runs `claude auth login` and stays open (cmd /k) so the interactive login can
// complete on the laptop.
function openRelogin() {
  execFile('cmd.exe', ['/c', 'start', 'Claude login', 'cmd', '/k', 'claude', 'auth', 'login'], { windowsHide: true }, () => {});
}

module.exports = { openTaskMgr, mediaKey, openRelogin };
