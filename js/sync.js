// Moving trees between devices and AI chats (plan: "Moving trees between phone and laptop",
// "Editing trees with AI"). Pure functions: Node tests import this module.
//
// Both import modes work per tree: trees that aren't in the file are left alone unless the
// caller asks to drop them, so importing a one-tree file never wipes the other trees.
//   merge:   focuses matched by id. Content (titles, links, task list) comes from whichever
//            file changed last (doc.savedAt). Progress is a union: a task ticked on either
//            side stays ticked, a focus started on either side stays started.
//            Focuses only on this device are kept; focuses only in the file are added.
//   replace: each tree in the file becomes exactly the file's version.

import { ICON_NAMES } from './icons.js';
import { normalize } from './format.js';

const clone = o => JSON.parse(JSON.stringify(o));
const taskKey = t => t.text.trim().toLowerCase();

/** True when the incoming file's last change is older than this device's. */
export const isOlder = (incoming, local) => !!(incoming.savedAt && local.savedAt && incoming.savedAt < local.savedAt);

function mergeFocus(win, lose) {
  const loseDone = new Set(lose.tasks.filter(k => k.done).map(taskKey));
  const tasks = win.tasks.map(k => ({ text: k.text, done: k.done || loseDone.has(taskKey(k)) }));
  // A task ticked on the other side survives even if this side renamed or removed it.
  const have = new Set(tasks.map(taskKey));
  for (const k of lose.tasks) if (k.done && !have.has(taskKey(k))) tasks.push({ text: k.text, done: true });
  return { ...clone(win), started: win.started || lose.started, tasks };
}

function dropTrees(out, incoming, drop) {
  if (!drop) return;
  const keep = new Set(incoming.trees.map(t => t.id));
  out.trees = out.trees.filter(t => keep.has(t.id));
}

/** Returns { doc, fixes }: the merged document and anything normalize() had to repair. */
export function mergeDocs(local, incoming, { dropMissing = false } = {}) {
  const incomingWins = !isOlder(incoming, local) && (incoming.savedAt || '') > (local.savedAt || '');
  const out = clone(local);
  for (const it of incoming.trees) {
    const lt = out.trees.find(t => t.id === it.id);
    if (!lt) { out.trees.push(clone(it)); continue; }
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
  return settle(out);
}

export function replaceDocs(local, incoming, { dropMissing = false } = {}) {
  const out = clone(local);
  for (const it of incoming.trees) {
    const i = out.trees.findIndex(t => t.id === it.id);
    if (i < 0) out.trees.push(clone(it)); else out.trees[i] = clone(it);
  }
  dropTrees(out, incoming, dropMissing);
  return settle(out);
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
      if (JSON.stringify(old) !== JSON.stringify(f)) d.changed.push({ tree: at.name, title: f.title });
      const was = new Set(old.tasks.filter(k => k.done).map(taskKey)), now = new Set(f.tasks.filter(k => k.done).map(taskKey));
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

/** Instruction block plus the JSON, ready to paste into any AI chat. */
export function aiPrompt(doc, treeIds) {
  const trees = treeIds ? doc.trees.filter(t => treeIds.includes(t.id)) : doc.trees;
  const file = { format: 'focustree', version: 1, trees };
  return `I use a to-do app called Focus tree. It works like a strategy-game focus tree: each focus holds a checklist of tasks, and finishing every task completes the focus and unlocks the focuses that require it. Below is my file. Please change it as I ask and reply with ONLY the complete JSON file, in one code block, with no explanation.

Rules for the file:
- Keep every existing "id" exactly as it is. Ids link focuses together and carry my progress.
- Keep every "done" and "started" value as it is unless I ask you to change it.
- Each new focus needs a new short id (lowercase letters, digits or dashes, unique within its tree), a "title", and at least one task.
- "tasks" is a list of { "text": "...", "done": false }.
- "requires" lists the ids that must be completed first; [] means it is open from the start. "requireAny": true means any one of them is enough.
- "exclusiveWith" lists ids that get closed when this focus is started. Put the link on both focuses.
- "col" and "row" place the focus on a grid; row 0 is the top and children usually sit one row below their parent. Two focuses can't share a spot. You may leave col and row out and the app will place the focus under its parent.
- "icon" must be one of: ${ICON_NAMES.join(', ')}.
- "description" and "reward" are short plain-text lines. "reward" says what finishing the focus brings.
- To add a whole new tree, add an object to "trees" with a new "id", a "name" and its "focuses".
- Keep "format": "focustree" and "version": 1 at the top.

My request: WRITE WHAT YOU WANT CHANGED HERE

\`\`\`json
${JSON.stringify(file, null, 1)}
\`\`\`
`;
}
