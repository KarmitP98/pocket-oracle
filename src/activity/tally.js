'use strict';
// Today / 7-day / per-model tallies over parsed transcript records.
// Record shape: { ts, model, sid, cwd?, inp, out, cache }. Records with a cwd also count per-project.

const dayKey = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();

// Local midnight six days ago: the start of the rolling 7-day window.
function weekStartMs(now) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
}

// scanStates: iterable of { recs: Map } (one per transcript file).
function tally(scanStates, now) {
  const todayKey = dayKey(now);
  const weekStart = weekStartMs(now);
  const mk = () => ({ msgs: 0, out: 0, inp: 0, cache: 0, sessions: new Set(), projects: {} });
  const today = mk(), week = mk(), models = {};
  for (const st of scanStates) for (const r of st.recs.values()) {
    if (!(r.ts >= weekStart)) continue;
    const isToday = dayKey(new Date(r.ts)) === todayKey;
    const mm = models[r.model] || (models[r.model] = { model: r.model, todayMsgs: 0, todayOut: 0, weekMsgs: 0, weekOut: 0 });
    for (const [agg, on] of [[week, true], [today, isToday]]) {
      if (!on) continue;
      agg.msgs++; agg.out += r.out; agg.inp += r.inp; agg.cache += r.cache;
      if (r.sid) agg.sessions.add(r.sid);
      const pn = r.cwd ? r.cwd.split(/[\\/]/).filter(Boolean).pop() : null;
      if (pn) agg.projects[pn] = (agg.projects[pn] || 0) + 1;
    }
    mm.weekMsgs++; mm.weekOut += r.out;
    if (isToday) { mm.todayMsgs++; mm.todayOut += r.out; }
  }
  const fin = (a) => ({
    msgs: a.msgs, out: a.out, inp: a.inp, cache: a.cache, sessions: a.sessions.size,
    projects: Object.entries(a.projects).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([name, msgs]) => ({ name, msgs })),
  });
  return { today: fin(today), week: fin(week), byModel: Object.values(models).sort((a, b) => b.weekMsgs - a.weekMsgs) };
}

module.exports = { tally, weekStartMs };
