// Focus rules (plan: "How it works"). Pure functions over focustree data; Node tests import this.
//
// A focus's state is derived from its tasks and links every time, never stored:
//   done    started, at least one task, every task finished: ticked, or its goal reached
//   active  started
//   closed  an exclusive partner is started
//   avail   requirements met (all of them, or any one when requireAny)
//   locked  otherwise
// Links resolve within one tree only.
//
// Time: a ticked task may carry "doneAt" (when it was ticked) and a focus may carry "due"
// (YYYY-MM-DD), and so may a one-off task. Stats and due dates are worked out from those, in the device's local time.
// A task with "repeat" unticks itself each day or week (resetRepeats); its old tick times
// move to "history" so the stats still count them.

export const LABEL = { locked: 'Locked', avail: 'Available', active: 'In progress', done: 'Completed', closed: 'Path closed' };

export const byId = tree => new Map(tree.focuses.map(f => [f.id, f]));

/** How many days (or weeks) a repeating task was ticked in. Two ticks in one day, say on two devices, count once. */
export function goalCount(k) {
  const periods = new Set((k.history || []).map(h => periodStart(k.repeat, new Date(h))));
  if (k.done) periods.add(k.doneAt ? periodStart(k.repeat, new Date(k.doneAt)) : 'undated');
  return periods.size;
}
/** A task with a goal ("14 days") is finished once it's reached; any other task when it's ticked. */
export const taskDone = k => (k.goal ? goalCount(k) >= k.goal : k.done);
/** Tasks finished, tasks in all, and the share of the work done (0 to 1), where a goal counts bit by bit. */
export function taskProgress(f) {
  const total = f.tasks.length, sum = f.tasks.reduce((n, k) => n + (k.goal ? Math.min(1, goalCount(k) / k.goal) : +k.done), 0);
  return { done: f.tasks.filter(taskDone).length, total, share: total ? sum / total : 0 };
}

export const isDone = f => f.started && f.tasks.length > 0 && f.tasks.every(taskDone);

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
  for (const k of f.tasks) {
    const at = k.doneAt || k.history?.at(-1);
    if (at && (!best || Date.parse(at) > Date.parse(best))) best = at;
  }
  return best;
}

/** How far off a focus's next due date (its own or a task's) is, in days. level: over | today | soon (within 3 days) | later. Null without a date or once done. */
export function dueInfo(f, now = new Date()) {
  const due = nextDue(f);
  return due ? daysTo(due, now) : null;
}
/** The same for one task; null once it's finished. */
export const taskDue = (k, now = new Date()) => (k.due && !taskDone(k) ? daysTo(k.due, now) : null);

/** The date that matters next: the focus's own, or its earliest unfinished task's. Null once the focus is done. */
export function nextDue(f) {
  if (isDone(f)) return null;
  return [f.due, ...f.tasks.filter(k => !taskDone(k)).map(k => k.due)].filter(Boolean).sort()[0] || null;
}
function daysTo(day, now) {
  const days = dayNum(day) - dayNum(dayKey(now));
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
 * each { start: 'YYYY-MM-DD', tasks, focuses, minutes }. streak: days in a row with a tick or a timer session,
 * ending today (or yesterday, so it isn't lost before today's first tick). One missed day in any 7 is a rest day:
 * it doesn't count, but doesn't end the streak either. rested: the last 7 days had one. minutes: timer minutes in
 * all. undated: ticks with no time.
 */
export function stats(doc, now = new Date()) {
  const ticks = [], done = [], timed = [];
  let undated = 0;
  for (const tree of doc.trees) for (const focus of tree.focuses) {
    for (const k of focus.tasks) {
      if (k.done) { if (k.doneAt) ticks.push(new Date(k.doneAt)); else undated++; }
      for (const h of k.history || []) ticks.push(new Date(h));
    }
    for (const s of focus.sessions || []) timed.push({ at: new Date(s.at), min: s.min });
    const at = completedAt(focus);
    if (at) done.push({ tree, focus, at });
  }
  const monday = d => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7));
  const weeks = [];
  for (let i = 7; i >= 0; i--) weeks.push({ start: monday(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * i)), tasks: 0, focuses: 0, minutes: 0 });
  const slot = new Map(weeks.map(w => [w.start, w]));
  for (const t of ticks) { const w = slot.get(monday(t)); if (w) w.tasks++; }
  for (const c of done) { const w = slot.get(monday(new Date(c.at))); if (w) w.focuses++; }
  for (const s of timed) { const w = slot.get(monday(s.at)); if (w) w.minutes += s.min; }

  const have = new Set([...ticks, ...timed.map(s => s.at)].map(d => dayNum(dayKey(d)))), t0 = dayNum(dayKey(now));
  // Counts back from a day; a missed day is passed over when the last one passed over was 7 or more days later.
  const back = from => {
    let n = 0, rest = Infinity, first = null;
    for (let d = from; ; d--) {
      if (have.has(d)) n++;
      else if (have.has(d - 1) && rest - d >= 7) { rest = d; first ??= d; } else return { n, first };
    }
  };
  const { n: streak, first } = back(have.has(t0) ? t0 : t0 - 1);
  const longest = Math.max(0, ...[...have].map(d => back(d).n));

  done.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { weeks, week: weeks[7], ticks: ticks.length, undated, streak, longest, rested: first !== null && t0 - first < 7, minutes: timed.reduce((n, s) => n + s.min, 0), completed: done.length, recent: done.slice(0, 5) };
}

/* ---------- the Today list ---------- */

/** At most this many unfinished tasks: a list of everything is no choice at all. */
export const TODAY_MAX = 5;

/**
 * The Today list, from tasks with `today` (the day they were picked): open ones to do, soonest due
 * first, and done ones ticked today. Each is { tree, focus, st, task, index, days }, days since it was
 * picked. A pick whose focus is locked or closed is left out until it opens again.
 */
export function todayList(doc, now = new Date()) {
  const out = { open: [], done: [] };
  for (const tree of doc.trees) {
    const m = byId(tree);
    for (const focus of tree.focuses) focus.tasks.forEach((task, index) => {
      if (!task.today) return;
      const st = status(focus, m), x = { tree, focus, st, task, index, days: Math.max(0, dayNum(dayKey(now)) - dayNum(task.today)) };
      if (task.done) out.done.push(x); else if (st === 'avail' || st === 'active') out.open.push(x);
    });
  }
  const due = x => x.task.due || x.focus.due || '9999';
  out.open.sort((a, b) => due(a).localeCompare(due(b)));
  return out;
}

/** Puts a task on the Today list or takes it off. */
export function setToday(task, on, now = new Date()) { if (on) task.today = dayKey(now); else delete task.today; }

/**
 * Takes tasks ticked before today off the list. Unfinished ones stay until they're ticked or removed.
 * Run it before resetRepeats, which unticks yesterday's daily tasks. Changes doc; returns how many.
 */
export function tidyToday(doc, now = new Date()) {
  const today = dayKey(now);
  let n = 0;
  for (const t of doc.trees) for (const f of t.focuses) for (const k of f.tasks) {
    if (!k.today) continue;
    const ticks = [k.done ? k.doneAt : null, ...(k.history || [])].filter(Boolean).map(at => dayKey(new Date(at)));
    // Done without a time counts as old. A tick from before it was picked says nothing about this pick.
    if (!(k.done && !k.doneAt) && !(ticks.some(d => d >= k.today && d < today) && !ticks.includes(today))) continue;
    delete k.today; n++;
  }
  return n;
}

/* ---------- timer minutes ---------- */

/** Minutes logged to a focus by the grind timer: its `sessions`, each { at (ISO start time), min }. */
export const minutesOf = f => (f.sessions || []).reduce((n, s) => n + s.min, 0);
export const timeText = min => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);
export function logSession(f, at, min) { f.sessions = [...(f.sessions || []), { at, min }]; }
// When something last happened in a focus counts sessions as well as ticks.
const activity = f => [...f.tasks.flatMap(k => [k.done && k.doneAt, ...(k.history || [])]), ...(f.sessions || []).map(s => s.at)].filter(Boolean);

/* ---------- XP and levels ---------- */

export const XP_TICK = 10, XP_FOCUS = 50, XP_TIME = 25; // XP_TIME: this many timer minutes earn as much as a tick
/**
 * XP in these trees: XP_TICK for each tick, XP_FOCUS for each completed focus,
 * and XP_TICK for every XP_TIME minutes on the timer. A repeating task earns once
 * for each day or week it was ticked in. Worked out from the ticks every time and never stored, so unticking
 * takes it back, and a merge can't count anything twice.
 */
export function xp(trees) {
  let n = 0;
  for (const t of trees) for (const f of t.focuses) {
    for (const k of f.tasks) n += XP_TICK * (k.repeat ? goalCount(k) : +k.done + (k.history?.length || 0));
    if (isDone(f)) n += XP_FOCUS;
    n += XP_TICK * Math.floor(minutesOf(f) / XP_TIME);
  }
  return n;
}
/** The level for an amount of XP: level 2 takes 100, and each level after that 100 more than the one before. */
export function levelOf(total) {
  const level = Math.floor((1 + Math.sqrt(1 + total / 12.5)) / 2), start = 50 * level * (level - 1);
  return { level, total, into: total - start, need: 100 * level };
}

/* ---------- daily quests ---------- */

/**
 * Up to three tasks proposed for today, each from a different focus: one that is due or stuck, one towards
 * the focus that opens the most others (big), and a quick win (easy). A gap is filled with other open work
 * (more). Each is { kind, tree, focus, task, index, due, opens, left }. Empty once a task was picked today.
 * Nothing is saved: taking a quest puts it on the Today list. The choice stays the same all day; `skip` holds
 * "tree id/focus id" of ones swapped away. A focus that would close another path is never proposed.
 */
export function quests(doc, now = new Date(), skip = new Set()) {
  const day = dayKey(now), today = dayNum(day);
  if (doc.trees.some(t => t.focuses.some(f => f.tasks.some(k => k.today === day)))) return [];
  const room = Math.min(3, TODAY_MAX - todayList(doc, now).open.length);
  const all = openNow(doc).flatMap(({ tree, focus, st }) => {
    if (skip.has(tree.id + '/' + focus.id) || (st === 'avail' && wouldClose(focus, byId(tree)).length)) return [];
    const todo = focus.tasks.filter(k => !k.done && !taskDone(k) && !k.today);
    if (!todo.length) return [];
    const due = dueInfo(focus, now), next = nextDue(focus), m = byId(tree);
    const task = todo.find(k => k.due && k.due === next) || todo[0];
    const last = Math.max(...activity(focus).map(at => dayNum(dayKey(new Date(at)))));
    return [{
      tree, focus, st, task, index: focus.tasks.indexOf(task), due: due && due.days <= 7 ? due : null,
      stuck: st === 'active' && Number.isFinite(last) && today - last >= STUCK_DAYS,
      opens: [...dependents(tree, focus.id)].filter(id => !isDone(m.get(id))).length, left: focus.tasks.filter(k => !taskDone(k)).length,
    }];
  });
  const out = [], used = x => out.some(o => o.focus === x.focus);
  // The best by score; equals take turns from day to day, so a quiet tree doesn't propose the same thing each morning.
  const take = (kind, list, score) => {
    const free = list.filter(x => !used(x));
    if (!free.length || out.length >= room) return;
    const best = Math.min(...free.map(score)), ties = free.filter(x => score(x) === best);
    out.push({ kind, ...ties[today % ties.length] });
  };
  const due = all.filter(x => x.due);
  if (due.length) take('due', due, x => x.due.days); else take('stuck', all.filter(x => x.stuck), () => 0);
  take('big', all.filter(x => x.opens), x => -x.opens);
  take('easy', all.filter(x => !x.task.goal), x => x.left * 2 + (x.st === 'active' ? 0 : 1));
  while (out.length < room && all.some(x => !used(x))) take('more', all, x => (x.st === 'active' ? 0 : 1));
  const order = ['easy', 'due', 'stuck', 'more', 'big'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/* ---------- weekly review ---------- */

const STUCK_DAYS = 14;

/**
 * The last 7 days, today included, across all trees. tasks and before: ticks in these 7 days and the 7
 * before them. finished: focuses completed, newest first. stuck: in progress, but the last tick was 14
 * or more days ago ({ tree, focus, days }); a focus never ticked isn't listed, since the app doesn't
 * know when it was started. due: overdue or due within 7 days, soonest first. picks: up to 3 open
 * focuses for the week ahead, each with why: due | stuck | almost | active | avail.
 */
export function review(doc, now = new Date()) {
  const today = dayNum(dayKey(now)), ago = at => today - dayNum(dayKey(new Date(at)));
  const out = { tasks: 0, before: 0, finished: [], stuck: [], due: [], picks: [] };
  for (const tree of doc.trees) for (const focus of tree.focuses) {
    for (const k of focus.tasks) for (const at of [k.done && k.doneAt, ...(k.history || [])]) {
      if (!at) continue;
      const d = ago(at);
      if (d >= 0 && d < 7) out.tasks++; else if (d >= 7 && d < 14) out.before++;
    }
    const at = completedAt(focus);
    if (at && ago(at) >= 0 && ago(at) < 7) out.finished.push({ tree, focus, at });
  }
  out.finished.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const open = openNow(doc).filter(x => x.focus.tasks.length).map(x => {
    const due = dueInfo(x.focus, now), last = Math.min(...activity(x.focus).map(ago));
    const left = x.focus.tasks.filter(k => !taskDone(k));
    const why = due && due.days <= 7 ? 'due' : x.st !== 'active' ? 'avail' : Number.isFinite(last) && last >= STUCK_DAYS ? 'stuck' : left.length === 1 && x.focus.tasks.length > 1 && !left[0].goal ? 'almost' : 'active';
    return { ...x, due, days: last, why, next: left.find(k => !k.done)?.text || '' };
  });
  out.due = open.filter(x => x.why === 'due').sort((a, b) => a.due.days - b.due.days);
  out.stuck = open.filter(x => x.st === 'active' && Number.isFinite(x.days) && x.days >= STUCK_DAYS).sort((a, b) => b.days - a.days);

  const pick = x => { if (x && out.picks.length < 3 && !out.picks.includes(x)) out.picks.push(x); };
  out.due.slice(0, 2).forEach(pick);
  pick(out.stuck.find(x => x.why === 'stuck')); // one is enough: a week of only stuck work is no fun
  const rest = ['almost', 'active', 'avail'].flatMap(w => open.filter(x => x.why === w));
  for (const x of rest) if (!out.picks.some(p => p.tree === x.tree)) pick(x); // different trees first
  [...rest, ...out.due, ...out.stuck].forEach(pick);
  return out;
}

/** The Sunday (YYYY-MM-DD) whose review is on offer: on that Sunday and the two days after. Otherwise null. */
export function reviewSunday(now = new Date()) {
  return now.getDay() <= 2 ? dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())) : null;
}

/** Ids of every focus that depends on this one, directly or not. Requiring any of them would make a loop. */
export function dependents(tree, id) {
  const out = new Set(), todo = [id];
  while (todo.length) {
    const p = todo.pop();
    for (const f of tree.focuses) if (f.requires.includes(p) && !out.has(f.id)) { out.add(f.id); todo.push(f.id); }
  }
  return out;
}

/* ---------- repeating tasks ---------- */

/** Start of the period a repeating task's tick counts for: local midnight today, or this Monday. */
export function periodStart(repeat, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (repeat === 'weekly') d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return d.getTime();
}

/**
 * Unticks repeating tasks ticked before the current day (daily) or week (weekly), moving the old
 * tick time to "history". Completed focuses are left alone: completing a focus is for good.
 * Changes doc in place; returns how many tasks were reset.
 */
export function resetRepeats(doc, now = new Date(), keep = 400) {
  let n = 0;
  for (const tree of doc.trees) for (const f of tree.focuses) {
    if (isDone(f)) continue;
    for (const k of f.tasks) {
      if (!k.repeat || !k.done || (k.goal && taskDone(k))) continue; // a reached goal stays ticked
      if (k.doneAt && Date.parse(k.doneAt) >= periodStart(k.repeat, now)) continue;
      if (k.doneAt) k.history = [...(k.history || []), k.doneAt].slice(-keep);
      k.done = false;
      delete k.doneAt;
      n++;
    }
  }
  return n;
}

/* ---------- home-screen widget ---------- */

/**
 * What the Android widget shows: up to 8 open focuses, those with a due date first (soonest first),
 * then the ones in progress, then the rest. The widget redraws while the app is closed, so it gets
 * dates rather than words, and for a ticked repeating task `from`, when it can be ticked again.
 * It can also tick tasks (applyTicks), so each task says what a tick would do: `gain` in percent and,
 * with a goal, how many days or weeks are `left`. `ask`: starting the focus closes another path, so
 * that has to happen in the app.
 * Focuses with tasks on the Today list come before all of these. Such an item has `today`, and its
 * picked tasks have `pick`: the widget offers only those, then moves on to the next focus.
 */
export function widgetData(doc, limit = 8) {
  const rank = x => (nextDue(x.focus) ? 0 : x.st === 'active' ? 1 : 2);
  const picks = new Map(); // focus => its picked tasks, in the list's order
  for (const x of todayList(doc).open) picks.set(x.focus, [...(picks.get(x.focus) || []), x.task]);
  const place = x => { const i = [...picks.keys()].indexOf(x.focus); return i < 0 ? picks.size : i; };
  const items = openNow(doc).sort((a, b) => place(a) - place(b) || rank(a) - rank(b) || (nextDue(a.focus) || '').localeCompare(nextDue(b.focus) || ''));
  const again = (k, at = k.doneAt || Date.now()) => {
    const d = new Date(periodStart(k.repeat, new Date(at)));
    d.setDate(d.getDate() + (k.repeat === 'weekly' ? 7 : 1));
    return d.getTime();
  };
  return { items: items.slice(0, limit).map(({ tree, focus: f, st }) => ({
    tree: tree.id, treeName: (picks.has(f) ? 'Today \u00b7 ' : '') + tree.name, today: picks.has(f), color: tree.color, focus: f.id, title: f.title, icon: f.icon,
    due: nextDue(f) || '', percent: taskProgress(f).share * 100, ask: st === 'avail' && wouldClose(f, byId(tree)).length > 0,
    tasks: f.tasks.filter(k => !k.done || (k.repeat && !(k.goal && taskDone(k)))).slice(0, 50).map(k => ({
      text: k.text, pick: !!picks.get(f)?.includes(k), done: k.done, repeat: k.repeat || '', from: k.done && k.repeat ? again(k) : 0,
      goal: !!k.goal, left: k.goal ? k.goal - goalCount(k) : 0, gain: 100 / f.tasks.length / (k.goal || 1),
      // Days or weeks already counted, so a widget tick the app has applied isn't counted again.
      known: k.goal ? [...new Set((k.history || []).slice(-60).map(h => again(k, h)))] : [],
    })),
  })) };
}

/**
 * Applies ticks made on the widget: [{ tree, focus, text, at (ms) }], oldest first. Each keeps the time
 * it was made. Safe to run twice on the same ticks. Changes doc in place; returns how many were
 * applied, the focuses they completed, and the texts of those that no longer fit (the task was
 * renamed or removed, or its path is closed).
 */
export function applyTicks(doc, ticks) {
  const out = { applied: 0, completed: [], missed: [] };
  for (const t of [...ticks].sort((a, b) => a.at - b.at)) {
    const tree = doc.trees.find(x => x.id === t.tree), m = tree && byId(tree), f = m?.get(t.focus);
    const same = f ? f.tasks.filter(k => k.text === t.text) : [], k = same.find(x => !x.done) || same[0];
    const at = new Date(t.at).toISOString();
    if (!k) { out.missed.push(t.text); continue; }
    if (k.doneAt === at || k.history?.includes(at) || isDone(f)) continue; // applied before, or nothing left to do
    const st = status(f, m);
    if (st === 'locked' || st === 'closed' || (st === 'avail' && wouldClose(f, m).length)) { out.missed.push(t.text); continue; }
    if (k.done) {
      if (!k.repeat) continue;
      // Ticked in another day or week too: the later tick is the current one, the other is history.
      const [now, was] = [periodStart(k.repeat, new Date(t.at)), k.doneAt ? periodStart(k.repeat, new Date(k.doneAt)) : NaN];
      if (now === was) continue;
      const old = now > was ? k.doneAt : at;
      if (old) k.history = [...(k.history || []), old].sort((a, b) => Date.parse(a) - Date.parse(b)).slice(-400);
      if (old !== at) k.doneAt = at;
    } else { k.done = true; k.doneAt = at; }
    f.started = true;
    out.applied++;
    if (isDone(f)) out.completed.push(f.title);
  }
  return out;
}

/** What clearing progress would undo in these trees: focuses started and tasks ticked (now or earlier). */
export const progressCount = trees => ({
  started: trees.reduce((n, t) => n + t.focuses.filter(f => f.started).length, 0),
  ticked: trees.reduce((n, t) => n + t.focuses.reduce((m, f) => m + f.tasks.filter(k => k.done || k.history?.length).length, 0), 0),
});
/** Back to a fresh start: nothing started, nothing ticked, no timer minutes. Focuses, tasks, links and due dates stay. */
export function clearProgress(trees) {
  for (const t of trees) for (const f of t.focuses) {
    f.started = false;
    delete f.sessions;
    for (const k of f.tasks) { k.done = false; delete k.doneAt; delete k.history; }
  }
}

/* ---------- layout ---------- */

/**
 * Tidy grid spots for a tree: a Map of focus id to [col, row]. Each focus sits one row below its
 * lowest requirement, and a parent sits over the middle of its children. Branches keep their
 * left-to-right order. Needs a tree without requirement loops.
 */
export function tidyLayout(tree) {
  const m = byId(tree), rows = new Map(), kids = new Map(tree.focuses.map(f => [f.id, []])), roots = [];
  const row = id => {
    if (!rows.has(id)) rows.set(id, Math.max(-1, ...m.get(id).requires.filter(r => m.has(r)).map(row)) + 1);
    return rows.get(id);
  };
  for (const f of [...tree.focuses].sort((a, b) => a.col - b.col || a.row - b.row)) {
    const parents = f.requires.filter(r => m.has(r)), r = row(f.id);
    // With several parents, it hangs under the nearest of those right above it.
    const near = parents.filter(p => row(p) === r - 1).sort((a, b) => Math.abs(m.get(a).col - f.col) - Math.abs(m.get(b).col - f.col))[0];
    (near ? kids.get(near) : roots).push(f.id);
  }
  const col = new Map(), next = []; // next free column in each row
  const shift = (id, by) => { col.set(id, col.get(id) + by); next[row(id)] = Math.max(next[row(id)], col.get(id) + 1); kids.get(id).forEach(k => shift(k, by)); };
  const place = id => {
    const r = row(id), ks = kids.get(id), free = next[r] ?? 0;
    ks.forEach(place);
    const mid = ks.length ? Math.floor((col.get(ks[0]) + col.get(ks.at(-1))) / 2) : free;
    col.set(id, mid); next[r] = Math.max(free, mid + 1);
    // The branch is the rightmost thing in each of its rows so far, so moving it right is always safe.
    if (mid < free) shift(id, free - mid);
  };
  roots.forEach(place);
  return new Map(tree.focuses.map(f => [f.id, [col.get(f.id), row(f.id)]]));
}

/* ---------- search ---------- */

const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Focuses in any tree whose title, description, reward or tasks hold every word of the query
 * (ignoring case and accents). Title matches come first; `task` is the first matching task otherwise.
 */
export function search(doc, query, limit = 40) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const tree of doc.trees) {
    const m = byId(tree);
    for (const focus of tree.focuses) {
      const title = fold(focus.title);
      const text = [title, fold(focus.description), fold(focus.reward), ...focus.tasks.map(k => fold(k.text))].join('\n');
      if (!words.every(w => text.includes(w))) continue;
      const inTitle = words.every(w => title.includes(w));
      const task = inTitle ? null : focus.tasks.find(k => words.some(w => fold(k.text).includes(w)));
      out.push({ tree, focus, st: status(focus, m), inTitle, task: task ? task.text : null });
    }
  }
  out.sort((a, b) => b.inTitle - a.inTitle);
  return out.slice(0, limit);
}

/** Exclusive partners that starting this focus would close. */
export const wouldClose = (f, m) => f.exclusiveWith.map(id => m.get(id)).filter(o => o && !o.started);

/** Focuses that became available because `f` was completed. `beforeDone` = ids done before the change. */
export function unlockedBy(tree, f, beforeDone) {
  const m = byId(tree);
  return tree.focuses.filter(x => x.id !== f.id && !beforeDone.has(x.id) && x.requires.includes(f.id) && status(x, m) === 'avail');
}
