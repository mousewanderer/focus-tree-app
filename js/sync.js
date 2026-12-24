// Moving trees between devices and AI chats (plan: "Moving trees between phone and laptop",
// "Editing trees with AI"). Pure functions: Node tests import this module.
//
// Both import modes work per tree: trees that aren't in the file are left alone unless the
// caller asks to drop them, so importing a one-tree file never wipes the other trees.
//   merge:   focuses matched by id. Content (titles, links, task list) comes from whichever
//            file changed last (doc.savedAt). Progress is a union: a task ticked on either
//            side stays ticked (with the earlier tick time), a focus started on either side
//            stays started.
//            Focuses only on this device are kept; focuses only in the file are added.
//   replace: each tree in the file becomes exactly the file's version.

import { ICON_NAMES } from './icons.js';
import { normalize, cleanSessions, HISTORY } from './format.js';

const clone = o => JSON.parse(JSON.stringify(o));
const taskKey = t => t.text.trim().toLowerCase();
/** Each task's key: its text, plus a number when an earlier task in the focus has the same text. */
const taskKeys = tasks => { const n = new Map(); return tasks.map(t => { const k = taskKey(t), i = n.get(k) || 0; n.set(k, i + 1); return i ? `${k}\n${i}` : k; }); };
const doneKeys = tasks => { const keys = taskKeys(tasks); return new Set(keys.filter((_, i) => tasks[i].done)); };

/** True when the incoming file's last change is older than this device's. */
export const isOlder = (incoming, local) => !!(incoming.savedAt && local.savedAt && incoming.savedAt < local.savedAt);

// A ticked task keeps the earlier of the two tick times, so stats count it once, on the day it was
// done. A repeating task keeps the later one (this period's tick) and files the other in its history.
const earlier = (a, b) => (!a ? b : !b ? a : Date.parse(a) <= Date.parse(b) ? a : b);
const later = (a, b) => (earlier(a, b) === a ? b || a : a);
const joinHistory = (...lists) => [...new Set(lists.flat().filter(Boolean))].sort((x, y) => Date.parse(x) - Date.parse(y)).slice(-HISTORY);

function tick(k, done, at, history) {
  const t = { text: k.text, done };
  if (done && at) t.doneAt = at;
  if (k.repeat) t.repeat = k.repeat;
  if (k.goal) t.goal = k.goal;
  if (k.due) t.due = k.due;
  const h = joinHistory(history || [], k.history || []).filter(x => x !== t.doneAt);
  if (h.length) t.history = h;
  if (k.today) t.today = k.today; // the Today list comes from the newer side
  return t;
}

function mergeFocus(win, lose) {
  const winKeys = taskKeys(win.tasks), loseKeys = taskKeys(lose.tasks);
  const other = new Map(lose.tasks.map((k, i) => [loseKeys[i], k]));
  const tasks = win.tasks.map((k, i) => {
    const o = other.get(winKeys[i]), a = k.done ? k.doneAt : '', b = o?.done ? o.doneAt : '';
    const done = k.done || !!o?.done;
    if (!k.repeat) return tick(k, done, earlier(a, b), o?.history);
    const at = later(a, b);
    return tick(k, done, at, [...(o?.history || []), a !== at ? a : '', b !== at ? b : '']);
  });
  // A task ticked on the other side survives even if this side renamed or removed it.
  const have = new Set(winKeys);
  lose.tasks.forEach((k, i) => { if (k.done && !have.has(loseKeys[i])) tasks.push(tick(k, true, k.doneAt)); });
  // Timer minutes from both sides add up; the same session on both counts once.
  const sessions = cleanSessions([...(win.sessions || []), ...(lose.sessions || [])]);
  return { ...clone(win), started: win.started || lose.started, tasks, ...(sessions.length ? { sessions } : {}) };
}

// An AI (or another device) may give a focus a new id while keeping its title. A focus in the file
// whose id isn't here, with the same title as exactly one focus here that the file lacks, is treated
// as that focus: the file's copy takes the id used here, and links to it are updated.
const titleKey = s => String(s).trim().toLowerCase();
function renamedIds(local, incoming) {
  const inIds = new Set(incoming.focuses.map(f => f.id)), loIds = new Set(local.focuses.map(f => f.id));
  const loOnly = local.focuses.filter(f => !inIds.has(f.id)), inOnly = incoming.focuses.filter(f => !loIds.has(f.id));
  const tally = list => list.reduce((m, f) => m.set(titleKey(f.title), (m.get(titleKey(f.title)) || 0) + 1), new Map());
  const loN = tally(loOnly), inN = tally(inOnly), map = new Map();
  for (const f of inOnly) {
    const key = titleKey(f.title);
    if (inN.get(key) === 1 && loN.get(key) === 1) map.set(f.id, loOnly.find(o => titleKey(o.title) === key).id);
  }
  return map;
}
function keepIds(local, incoming, renamed) {
  const map = renamedIds(local, incoming);
  if (!map.size) return incoming;
  for (const [from, to] of map) renamed.push({ tree: incoming.name, title: incoming.focuses.find(f => f.id === from).title, from, to });
  const r = id => map.get(id) ?? id;
  return { ...incoming, focuses: incoming.focuses.map(f => ({ ...f, id: r(f.id), requires: f.requires.map(r), exclusiveWith: f.exclusiveWith.map(r) })) };
}

function dropTrees(out, incoming, drop) {
  if (!drop) return;
  const keep = new Set(incoming.trees.map(t => t.id));
  out.trees = out.trees.filter(t => keep.has(t.id));
}

/**
 * Returns { doc, fixes, renamed }: the merged document, anything normalize() had to repair, and
 * focuses whose new id in the file was mapped back to the id used here (see keepIds).
 */
export function mergeDocs(local, incoming, { dropMissing = false } = {}) {
  const incomingWins = !isOlder(incoming, local) && (incoming.savedAt || '') > (local.savedAt || '');
  const out = clone(local), renamed = [];
  for (const it0 of incoming.trees) {
    const lt = out.trees.find(t => t.id === it0.id);
    if (!lt) { out.trees.push(clone(it0)); continue; }
    const it = keepIds(lt, it0, renamed);
    if (incomingWins) { lt.name = it.name; lt.color = it.color; }
    const byId = new Map(lt.focuses.map((f, i) => [f.id, i]));
    for (const inF of it.focuses) {
      const i = byId.get(inF.id);
      if (i === undefined) { lt.focuses.push(clone(inF)); continue; }
      const loF = lt.focuses[i];
      lt.focuses[i] = incomingWins ? mergeFocus(inF, loF) : mergeFocus(loF, inF);
    }
  }
  dropTrees(out, incoming, dropMissing);
  return { ...settle(out), renamed };
}

export function replaceDocs(local, incoming, { dropMissing = false } = {}) {
  const out = clone(local), renamed = [];
  for (const it of incoming.trees) {
    const i = out.trees.findIndex(t => t.id === it.id);
    if (i < 0) out.trees.push(clone(it)); else out.trees[i] = clone(keepIds(out.trees[i], it, renamed));
  }
  dropTrees(out, incoming, dropMissing);
  return { ...settle(out), renamed };
}

// Re-run the import checks on the result: a focus added from the file can land on a grid
// spot that a focus only on this device already uses.
function settle(out) {
  const { doc, fixes } = normalize(out);
  if (doc) { doc.savedAt = out.savedAt; if (out.device) doc.device = out.device; }
  return { doc: doc || out, fixes };
}

/**
 * What changes when `before` becomes `after`: lists of { tree, title } plus tick counts.
 * conflicts: exclusive pairs that are both started in `after` but weren't in `before`.
 */
// Compare focuses by content, not key order (the app and the import checks can order keys differently).
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

export function diffDocs(before, after) {
  const d = { treesAdded: [], treesRemoved: [], added: [], removed: [], changed: [], ticksGained: 0, ticksLost: 0, conflicts: [] };
  const bTrees = new Map(before.trees.map(t => [t.id, t]));
  const aIds = new Set(after.trees.map(t => t.id));
  for (const t of before.trees) if (!aIds.has(t.id)) d.treesRemoved.push(t.name);
  for (const at of after.trees) {
    const bt = bTrees.get(at.id);
    if (!bt) d.treesAdded.push(at.name);
    const bf = new Map((bt?.focuses || []).map(f => [f.id, f]));
    const af = new Map(at.focuses.map(f => [f.id, f]));
    for (const f of at.focuses) {
      const old = bf.get(f.id);
      if (!old) { d.added.push({ tree: at.name, title: f.title }); continue; }
      if (!same(old, f)) d.changed.push({ tree: at.name, title: f.title });
      const was = doneKeys(old.tasks), now = doneKeys(f.tasks);
      for (const k of now) if (!was.has(k)) d.ticksGained++;
      for (const k of was) if (!now.has(k)) d.ticksLost++;
    }
    if (bt) for (const f of bt.focuses) if (!af.has(f.id)) d.removed.push({ tree: at.name, title: f.title });
    for (const f of at.focuses) for (const id of f.exclusiveWith) {
      const o = af.get(id);
      if (o && f.id < o.id && f.started && o.started && !(bf.get(f.id)?.started && bf.get(id)?.started)) d.conflicts.push({ tree: at.name, a: f.title, b: o.title });
    }
  }
  return d;
}

/** The example tree a new device starts with, untouched: safe to drop when importing real trees. */
export const isUntouchedExample = t => t.id === 'start' && t.focuses.every(f => !f.started && f.tasks.every(k => !k.done));

/* ---------- Copy for AI ---------- */

const ASK_HERE = 'WRITE WHAT YOU WANT CHANGED HERE';

/** Ready-made requests for Copy for AI. The first leaves a line for the person to fill in. */
export const AI_REQUESTS = [
  { id: 'own', label: 'My own request (I\u2019ll write it in the chat)', text: ASK_HERE },
  { id: 'organize', label: 'Organize the layout', text: 'Organize the layout of each tree. Change only "col" and "row": put every focus at least one row below everything it requires, keep each branch in its own columns, place parents above the middle of their children, avoid lines crossing where you can, and close up empty rows and columns. Keep each tree at most 7 columns wide. Change nothing else.' },
  { id: 'split', label: 'Split big tasks into smaller ones', text: 'Where a task is vague or too big to do in one sitting, replace it with 2 to 4 concrete tasks that each start with a verb. Leave ticked tasks exactly as they are, and keep every focus\u2019s id, links and position.' },
  { id: 'next', label: 'Suggest what comes next', text: 'Add 3 to 5 new focuses that follow on from the ones I have completed or started, each with 2 to 4 tasks. Place them below the focuses they require, without moving the existing focuses.' },
  { id: 'tidy', label: 'Tidy the wording', text: 'Tidy the wording: fix spelling, make titles short (2 to 5 words), start every task with a verb, and fill in a one-line "description" and "reward" where they are empty. Don\u2019t change ids, links, positions, or which tasks are ticked.' },
];

/** Instruction block plus the JSON, ready to paste into any AI chat. `request` replaces the fill-in line. */
export function aiPrompt(doc, treeIds, request = ASK_HERE) {
  const trees = treeIds ? doc.trees.filter(t => treeIds.includes(t.id)) : doc.trees;
  const file = { format: 'focustree', version: 1, trees };
  return `I use a to-do app called Focus tree. It works like a strategy-game focus tree: each focus holds a checklist of tasks, and finishing every task completes the focus and unlocks the focuses that require it. Below is my file. Please change it as I ask and reply with ONLY the complete JSON file, in one code block, with no explanation.

Rules for the file:
- Reply with the whole file: every tree and every focus I sent, including the ones you didn't change. Leave a focus out only if I ask you to delete it.
- Never change an "id", not even to match a new title. To rename a focus, change only its "title". Ids link focuses together and carry my progress.
- Keep every "done", "doneAt" and "started" value exactly as it is unless I ask you to change it. Never add "doneAt" yourself.
- Keep the focuses in the order I sent them. Put each new focus after the focuses it requires.
- Each new focus needs a new short id (lowercase letters, digits or dashes, unique within its tree), a "title", and at least one task.
- "tasks" is a list of { "text": "...", "done": false }. Each task is one action and starts with a verb.
- "requires" lists the ids that must be completed first; [] means it is open from the start. "requireAny": true means any one of them is enough.
- "exclusiveWith" lists ids that get closed when this focus is started. Put the link on both focuses.
- "col" and "row" place the focus on a grid. Row 0 is the top, and a focus sits at least one row below everything it requires. Two focuses can't share a spot. Keep each tree at most 7 columns wide so it fits a phone screen; if a tree would grow past about 30 focuses, put the new part in a new tree instead.
- "due" is optional, on a focus or on a task without "repeat": a date written as YYYY-MM-DD. Keep existing due dates unless I ask you to change them.
- A task may have "repeat": "daily" or "weekly" (it unticks itself each day or week) a "goal" (a whole number from 2 to 365: the days or weeks to tick it before it counts as finished; only with "repeat") and a "history" of earlier tick times. Keep all three as they are unless I ask for a habit, and never write "history" yourself. Keep a task's "today" and a focus's "sessions" (time spent) as they are too, and never write them yourself.
- "icon" must be one of: ${ICON_NAMES.join(', ')}.
- "description" and "reward" are short plain-text lines. "reward" says what finishing the focus brings.
- To add a whole new tree, add an object to "trees" with a new "id", a "name" and its "focuses".
- Keep "format": "focustree" and "version": 1 at the top. Write plain JSON: no comments and no trailing commas.

My request: ${request}

\`\`\`json
${JSON.stringify(file, null, 1)}
\`\`\`
`;
}
