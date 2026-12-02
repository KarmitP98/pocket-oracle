'use strict';
// `git status` summary for a repo (branch, dirty count, ahead/behind), cached 10s per cwd.
const { execFile } = require('child_process');

const gitCache = new Map(); // cwd -> { t, v }

function gitStatus(cwd) {
  return new Promise((resolve) => {
    if (!cwd) return resolve(null);
    const cached = gitCache.get(cwd);
    if (cached && Date.now() - cached.t < 10000) return resolve(cached.v);
    execFile('git', ['-C', cwd, 'status', '--porcelain=v2', '--branch'], { timeout: 4000, windowsHide: true }, (err, out) => {
      let v = null;
      if (!err) {
        v = { branch: null, dirty: 0, ahead: 0, behind: 0 };
        for (const l of out.split('\n')) {
          if (l.startsWith('# branch.head ')) v.branch = l.slice(14).trim();
          else if (l.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(l); if (m) { v.ahead = +m[1]; v.behind = +m[2]; } }
          else if (l && l[0] !== '#') v.dirty++;
        }
      }
      if (gitCache.size > 16) gitCache.clear();
      gitCache.set(cwd, { t: Date.now(), v }); resolve(v);
    });
  });
}

module.exports = { gitStatus };
