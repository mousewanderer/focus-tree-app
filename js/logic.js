// Focus rules (plan: "How it works"). Pure functions over focustree data; Node tests import this.
//
// A focus's state is derived from its tasks and links every time, never stored:
//   done    started, at least one task, every task ticked
//   active  started
//   closed  an exclusive partner is started
//   avail   requirements met (all of them, or any one when requireAny)
//   locked  otherwise
// Links resolve within one tree only.
//
// Time: a ticked task may carry "doneAt" (when it was ticked) and a focus may carry "due"
// (YYYY-MM-DD). Stats and due dates are worked out from those, in the device's local time.

export const LABEL = { locked: 'Locked', avail: 'Available', active: 'In progress', done: 'Completed', closed: 'Path closed' };

export const byId = tree => new Map(tree.focuses.map(f => [f.id, f]));

export const isDone = f => f.started && f.tasks.length > 0 && f.tasks.every(k => k.done);

export function status(f, m) {
  if (isDone(f)) return 'done';
  if (f.started) return 'active';
  if (f.exclusiveWith.some(id => m.get(id)?.started)) return 'closed';
  const req = f.requires.filter(id => m.has(id));
  const met = !req.length || (f.requireAny ? req.some(id => isDone(m.get(id))) : req.every(id => isDone(m.get(id))));
  return met ? 'avail' : 'locked';
}

export function progress(focuses) {
  return { done: focuses.filter(isDone).length, total: focuses.length };
}

export function docProgress(doc) {
  return progress(doc.trees.flatMap(t => t.focuses));
}

/** Every available or in-progress focus across all trees, in tree order (the "Open now" list). */
export function openNow(doc) {
  const out = [];
  for (const tree of doc.trees) {
    const m = byId(tree);
    for (const focus of tree.focuses) {
      const st = status(focus, m);
      if (st === 'avail' || st === 'active') out.push({ tree, focus, st });
    }
  }
  return out;
}

/* ---------- time: completion dates, due dates, stats ---------- */

const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayNum = key => { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };

/** When a focus was completed: its latest task tick. Null if not done, or ticked before times were kept. */
export function completedAt(f) {
  if (!isDone(f)) return null;
  let best = null;
  for (const k of f.tasks) if (k.doneAt && (!best || Date.parse(k.doneAt) > Date.parse(best))) best = k.doneAt;
  return best;
}

/** How far off a focus's due date is, in days. level: over | today | soon (within 3 days) | later. Null without a date or once done. */
export function dueInfo(f, now = new Date()) {
  if (!f.due || isDone(f)) return null;
  const days = dayNum(f.due) - dayNum(dayKey(now));
  return { days, level: days < 0 ? 'over' : days === 0 ? 'today' : days <= 3 ? 'soon' : 'later' };
}

export function dueText({ days }) {
  if (days < 0) return `Overdue by ${-days} ${days === -1 ? 'day' : 'days'}`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

/**
 * Progress over time, from task tick times. weeks: the last 8 weeks (Monday first), oldest first,
 * each { start: 'YYYY-MM-DD', tasks, focuses }. streak: days in a row with a tick, ending today
 * (or yesterday, so it isn't lost before today's first tick). undated: ticks with no time.
 */
export function stats(doc, now = new Date()) {
  const ticks = [], done = [];
  let undated = 0;
  for (const tree of doc.trees) for (const focus of tree.focuses) {
    for (const k of focus.tasks) if (k.done) { if (k.doneAt) ticks.push(new Date(k.doneAt)); else undated++; }
    const at = completedAt(focus);
    if (at) done.push({ tree, focus, at });
  }
  const monday = d => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7));
  const weeks = [];
  for (let i = 7; i >= 0; i--) weeks.push({ start: monday(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * i)), tasks: 0, focuses: 0 });
  const slot = new Map(weeks.map(w => [w.start, w]));
  for (const t of ticks) { const w = slot.get(monday(t)); if (w) w.tasks++; }
  for (const c of done) { const w = slot.get(monday(new Date(c.at))); if (w) w.focuses++; }

  const days = [...new Set(ticks.map(dayKey))].map(dayNum).sort((a, b) => a - b);
  let longest = 0, run = 0;
  days.forEach((d, i) => { run = i && d - days[i - 1] === 1 ? run + 1 : 1; longest = Math.max(longest, run); });
  const have = new Set(days), t0 = dayNum(dayKey(now));
  let streak = 0;
  for (let d = have.has(t0) ? t0 : t0 - 1; have.has(d); d--) streak++;

  done.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { weeks, week: weeks[7], ticks: ticks.length, undated, streak, longest, completed: done.length, recent: done.slice(0, 5) };
}

/** Exclusive partners that starting this focus would close. */
export const wouldClose = (f, m) => f.exclusiveWith.map(id => m.get(id)).filter(o => o && !o.started);

/** Focuses that became available because `f` was completed. `beforeDone` = ids done before the change. */
export function unlockedBy(tree, f, beforeDone) {
  const m = byId(tree);
  return tree.focuses.filter(x => x.id !== f.id && !beforeDone.has(x.id) && x.requires.includes(f.id) && status(x, m) === 'avail');
}
