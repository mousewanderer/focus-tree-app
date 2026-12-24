// The focustree file format (plan: "JSON file format") and converters.
// Pure functions only: Node tests import this module directly.
//
// The app keeps its state in this format, so an export is the state itself.
// The prototype ("Life focus tree.html") used short keys; fromPrototype/toPrototype map them 1:1.

import { ICON_NAMES, DEFAULT_ICON } from './icons.js';

export const FORMAT = 'focustree';
export const VERSION = 1;
/** How often a task can repeat. A repeating task unticks itself at the start of each day or week. */
export const REPEATS = ['daily', 'weekly'];
export const PALETTE = ['#6e2626', '#5d4d1d', '#2e4450', '#2b3564', '#4a2b55', '#5a3a20', '#3a3f45'];
const PROTOTYPE_VERSION = 26;

/* ---------- prototype <-> focustree ---------- */

const list = v => (Array.isArray(v) ? v : []);
export function fromPrototype(p) {
  return {
    format: FORMAT,
    version: VERSION,
    trees: p.trees.map(t => ({
      id: t.id,
      name: t.name,
      color: t.c,
      focuses: t.nodes.map(n => n && ({
        id: n.id,
        title: n.t,
        icon: n.ic,
        col: n.x,
        row: n.y,
        requires: [...list(n.req)],
        requireAny: !!n.any,
        exclusiveWith: [...list(n.ex)],
        started: n.st === 'on',
        description: n.d ?? '',
        reward: n.r ?? '',
        tasks: list(n.tasks).map(k => ({ text: k?.t, done: !!k?.done })),
      })),
    })),
  };
}

export function toPrototype(doc) {
  return {
    v: PROTOTYPE_VERSION,
    trees: doc.trees.map(t => ({
      id: t.id,
      name: t.name,
      c: t.color,
      nodes: t.focuses.map(f => ({
        id: f.id,
        t: f.title,
        ic: f.icon,
        x: f.col,
        y: f.row,
        req: [...f.requires],
        any: !!f.requireAny,
        ex: [...f.exclusiveWith],
        st: f.started ? 'on' : 'idle',
        d: f.description,
        r: f.reward,
        tasks: f.tasks.map(k => ({ t: k.text, done: !!k.done })),
      })),
    })),
  };
}

/** 'focustree', 'prototype', or null for anything else. */
export function detect(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.trees)) return null;
  if (o.format === FORMAT) return 'focustree';
  if (o.trees.every(t => t && Array.isArray(t.nodes))) return 'prototype';
  if (o.trees.every(t => t && Array.isArray(t.focuses))) return 'focustree';
  return null;
}

/* ---------- reading text ---------- */

/** JSON.parse that reports the line and column where reading failed. */
export function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    // Engines word (and sometimes omit) the error position differently, so find it ourselves.
    const at = jsonErrorOffset(text);
    if (at === null) return { ok: false, error: 'The file is not valid JSON.' };
    const before = text.slice(0, at).split('\n');
    return { ok: false, error: `The file is not valid JSON: reading stopped at line ${before.length}, column ${before[before.length - 1].length + 1}.` };
  }
}

/**
 * Like parseJson, but also reads a file pasted from an AI chat: JSON inside a ``` code fence,
 * or with a sentence before or after it.
 */
export function parseImport(text) {
  text = String(text).replace(/^\uFEFF/, '').trim();
  const direct = parseJson(text);
  if (direct.ok) return direct;
  const fence = text.match(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/);
  if (fence) return parseJson(fence[1]);
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a > 0 || (b >= 0 && b < text.length - 1)) {
    const inner = parseJson(text.slice(a, b + 1));
    if (inner.ok) return inner;
  }
  return direct;
}

/** Offset of the first JSON syntax error in s, or null if s is valid JSON. */
function jsonErrorOffset(s) {
  let i = 0;
  const NUM = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
  const ws = () => { while (i < s.length && ' \t\n\r'.includes(s[i])) i++; };
  const fail = () => { throw i; };
  const string = () => {
    i++;
    while (i < s.length) {
      const c = s[i];
      if (c === '"') { i++; return; }
      if (c === '\\') { i += 2; continue; }
      if (c < ' ') fail();
      i++;
    }
    fail();
  };
  const value = () => {
    ws();
    const c = s[i];
    if (c === '{' || c === '[') {
      const close = c === '{' ? '}' : ']';
      i++; ws();
      if (s[i] === close) { i++; return; }
      for (;;) {
        if (c === '{') { ws(); if (s[i] !== '"') fail(); string(); ws(); if (s[i] !== ':') fail(); i++; }
        value(); ws();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === close) { i++; return; }
        fail();
      }
    }
    if (c === '"') return string();
    NUM.lastIndex = i;
    const n = NUM.exec(s);
    if (n) { i += n[0].length; return; }
    for (const w of ['true', 'false', 'null']) if (s.startsWith(w, i)) { i += w.length; return; }
    fail();
  };
  try { value(); ws(); if (i < s.length) fail(); return null; }
  catch (e) { if (typeof e === 'number') return Math.min(e, s.length); throw e; }
}

/* ---------- checks before import (plan: "Checks before import") ---------- */

const str = v => (typeof v === 'string' ? v : v == null ? '' : String(v));
const isTime = v => typeof v === 'string' && !Number.isNaN(Date.parse(v));
export const HISTORY = 400; // earlier tick times kept per repeating task; more than GOAL_MAX, so a goal can always be reached
export const SESSIONS = 1000; // timer sessions kept per focus
export const GOAL_MAX = 365; // a repeating task's goal: 2 to this many days or weeks
/** True for a real calendar date written YYYY-MM-DD, the form a focus's "due" uses. */
export function isDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
// Read the way a focus's own id is read (as text, trimmed), so a link and its focus still match.
/** Timer sessions that can be used: a start time and 1 to 600 whole minutes, one per start time, oldest first. */
export function cleanSessions(v) {
  const m = new Map();
  for (const s of list(v)) if (s && isTime(s.at) && Number.isInteger(s.min) && s.min >= 1 && s.min <= 600) m.set(s.at, Math.max(s.min, m.get(s.at) || 0));
  return [...m].map(([at, min]) => ({ at, min })).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-SESSIONS);
}
const idList = v => list(v).filter(x => typeof x === 'string' || typeof x === 'number').map(x => String(x).trim()).filter(Boolean);

/**
 * Accepts a focustree or prototype object and returns a clean focustree document.
 * errors: problems that block the import (duplicate ids, requirement loops, unreadable shape).
 * fixes:  problems repaired on the way (broken links dropped, exclusive links mirrored,
 *         clashing grid spots moved, missing positions placed under their parent).
 * Optional keys are kept only when valid: a ticked task's "doneAt" time, a task's "repeat" and its
 * "history" of earlier tick times, and a focus's "due" date.
 */
export function normalize(input, { breakLoops = false } = {}) {
  const errors = [], fixes = [];
  const kind = detect(input);
  if (!kind) return { doc: null, errors: ['This is not a focus tree file: it needs a "trees" list.'], fixes };
  const src = kind === 'prototype' ? fromPrototype(input) : input;

  const doc = { format: FORMAT, version: VERSION, trees: [] };
  if (src.savedAt) doc.savedAt = str(src.savedAt);
  if (src.device) doc.device = str(src.device);

  const treeIds = new Set();
  src.trees.forEach((t, ti) => {
    if (!t || typeof t !== 'object') { errors.push(`Tree ${ti + 1} is not an object.`); return; }
    const tid = str(t.id).trim();
    if (!tid) { errors.push(`Tree ${ti + 1} (${str(t.name) || 'no name'}) has no id.`); return; }
    if (treeIds.has(tid)) { errors.push(`Two trees share the id "${tid}".`); return; }
    treeIds.add(tid);
    const tree = { id: tid, name: str(t.name) || tid, color: str(t.color) || PALETTE[ti % PALETTE.length], focuses: [] };
    const where = `In ${tree.name}`;

    const seen = new Map();
    for (const [fi, f] of (Array.isArray(t.focuses) ? t.focuses : []).entries()) {
      if (!f || typeof f !== 'object') { errors.push(`${where}, focus ${fi + 1} is not an object.`); continue; }
      const id = str(f.id).trim();
      if (!id) { errors.push(`${where}, focus ${fi + 1} (${str(f.title) || 'no title'}) has no id.`); continue; }
      const title = str(f.title) || id;
      if (seen.has(id)) { errors.push(`${where}, two focuses share the id "${id}": "${seen.get(id)}" and "${title}".`); continue; }
      seen.set(id, title);
      let icon = str(f.icon) || DEFAULT_ICON;
      if (!ICON_NAMES.includes(icon)) { fixes.push(`${where}, "${title}" used the unknown icon "${icon}"; it now uses a star.`); icon = DEFAULT_ICON; }
      const tasks = list(f.tasks).filter(k => k !== null && k !== undefined)
        .map(k => {
          if (typeof k === 'string') return { text: k, done: false };
          const out = { text: str(k?.text), done: !!k?.done };
          if (out.done && isTime(k.doneAt)) out.doneAt = k.doneAt;
          if (REPEATS.includes(k.repeat)) out.repeat = k.repeat;
          else if (k.repeat) fixes.push(`${where}, the task "${out.text}" in "${title}" repeats "${str(k.repeat)}", which the app doesn't support; it now happens once.`);
          if (k.goal !== undefined && k.goal !== null) {
            if (out.repeat && Number.isInteger(k.goal) && k.goal >= 2 && k.goal <= GOAL_MAX) out.goal = k.goal;
            else fixes.push(`${where}, the task "${out.text}" in "${title}" had a goal that can't be used (it needs "repeat" and a whole number from 2 to ${GOAL_MAX}); it was dropped.`);
          }
          const kd = str(k?.due).trim();
          if (kd && isDay(kd) && !out.repeat) out.due = kd;
          else if (kd) fixes.push(`${where}, the task "${out.text}" in "${title}" had a due date that can't be used ("${kd}"${out.repeat ? ', on a repeating task' : ''}); it was dropped.`);
          const history = Array.isArray(k.history) ? k.history.filter(isTime).sort((a, b) => Date.parse(a) - Date.parse(b)).slice(-HISTORY) : [];
          if (history.length) out.history = history;
          if (isDay(k.today)) out.today = k.today; // the day it was put on the Today list
          return out;
        })
        .filter(k => k.text.trim());
      const due = str(f.due).trim();
      if (due && !isDay(due)) fixes.push(`${where}, "${title}" had a due date that isn't a date ("${due}"); it was dropped.`);
      if (!tasks.length) fixes.push(`${where}, "${title}" has no tasks, so it can't be completed until one is added.`);
      const sessions = cleanSessions(f.sessions);
      tree.focuses.push({
        id, title, icon,
        col: Number.isInteger(f.col) && f.col >= 0 ? f.col : null,
        row: Number.isInteger(f.row) && f.row >= 0 ? f.row : null,
        requires: idList(f.requires),
        requireAny: !!f.requireAny,
        exclusiveWith: idList(f.exclusiveWith),
        started: !!f.started,
        description: str(f.description),
        reward: str(f.reward),
        tasks,
        ...(sessions.length ? { sessions } : {}),
        ...(isDay(due) ? { due } : {}), // last, where the app adds it, so key order matches
      });
    }

    const m = new Map(tree.focuses.map(f => [f.id, f]));
    // Broken and self links: drop them and say which.
    for (const f of tree.focuses) {
      for (const key of ['requires', 'exclusiveWith']) {
        const keep = [];
        for (const id of new Set(f[key])) {
          if (id === f.id) fixes.push(`${where}, "${f.title}" linked to itself; the link was dropped.`);
          else if (!m.has(id)) fixes.push(`${where}, "${f.title}" pointed to a missing focus "${id}"; the link was dropped.`);
          else keep.push(id);
        }
        f[key] = keep;
      }
    }
    // Exclusive links hold on both sides.
    for (const f of tree.focuses) for (const id of f.exclusiveWith) {
      const o = m.get(id);
      if (!o.exclusiveWith.includes(f.id)) { o.exclusiveWith.push(f.id); fixes.push(`${where}, the exclusive link between "${f.title}" and "${o.title}" was only on one side; it now holds on both.`); }
    }
    let loop = findLoop(tree.focuses);
    // Opening saved data must never fail over a loop, so there one link of it is dropped instead.
    while (loop && breakLoops) {
      const f = m.get(loop.at(-2)), id = loop.at(-1);
      f.requires = f.requires.filter(x => x !== id);
      fixes.push(`${where}, "${f.title}" no longer requires "${m.get(id).title}", because the two depended on each other.`);
      loop = findLoop(tree.focuses);
    }
    if (loop) errors.push(`${where}, the requirements form a loop: ${loop.map(id => `"${m.get(id).title}"`).join(' → ')}.`);
    else placeFocuses(tree, m, where, fixes);
    doc.trees.push(tree);
  });

  if (!doc.trees.length && !errors.length) errors.push('The file has no trees.');
  return { doc: errors.length ? null : doc, errors, fixes };
}

/** Returns the ids along a requirement loop (first id repeated at the end), or null. */
export function findLoop(focuses) {
  const m = new Map(focuses.map(f => [f.id, f]));
  const state = new Map(); // 1 = on the current path, 2 = finished
  const path = [];
  const visit = id => {
    state.set(id, 1); path.push(id);
    for (const p of m.get(id)?.requires || []) {
      if (!m.has(p)) continue;
      if (state.get(p) === 1) return [...path.slice(path.indexOf(p)), p];
      if (!state.get(p)) { const found = visit(p); if (found) return found; }
    }
    state.set(id, 2); path.pop();
    return null;
  };
  for (const f of focuses) if (!state.get(f.id)) { const found = visit(f.id); if (found) return found; }
  return null;
}

function placeFocuses(tree, m, where, fixes) {
  const taken = new Set();
  const free = (x, y) => { while (taken.has(x + ',' + y)) x++; return [x, y]; };
  for (const f of tree.focuses) {
    if (f.col === null || f.row === null) continue;
    const key = f.col + ',' + f.row;
    if (taken.has(key)) {
      [f.col, f.row] = free(f.col, f.row);
      fixes.push(`${where}, "${f.title}" shared a grid spot with another focus; it moved to column ${f.col}, row ${f.row}.`);
    }
    taken.add(f.col + ',' + f.row);
  }
  // Missing positions: under the first placed parent, else on the top row. Parents go first.
  const pending = tree.focuses.filter(f => f.col === null || f.row === null);
  while (pending.length) {
    const i = Math.max(0, pending.findIndex(f => f.requires.every(id => m.get(id).col !== null)));
    const f = pending.splice(i, 1)[0];
    const parent = f.requires.map(id => m.get(id)).find(p => p.col !== null);
    [f.col, f.row] = parent ? free(parent.col, parent.row + 1) : free(0, 0);
    taken.add(f.col + ',' + f.row);
  }
}

/** A blank focus, as edit mode creates it. */
export function newFocus(id, col, row, parentId) {
  return { id, title: 'New focus', icon: 'target', col, row, requires: parentId ? [parentId] : [], requireAny: false, exclusiveWith: [], started: false, description: '', reward: '', tasks: [{ text: 'First task', done: false }] };
}
