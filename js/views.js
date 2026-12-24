// HTML builders for the sheet, the Open now list, the edit forms, the stats screen and the
// template picker. No event handling here:
// app.js delegates events by data-act / data-task / data-f attributes on the markup below.

import { badge, iconSvg, ICON_NAMES } from './icons.js';
import { byId, status, isDone, progress, openNow, LABEL, completedAt, dueInfo, dueText, dependents, taskProgress, goalCount, taskDue, nextDue, taskDone, todayList, quests, xp, levelOf, minutesOf, timeText, XP_TICK, XP_FOCUS, XP_TIME, TODAY_MAX } from './logic.js';

const REPEAT_LABEL = { daily: 'Daily', weekly: 'Weekly' };
import { PALETTE, GOAL_MAX } from './format.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => (b ? a / b * 100 : 0);
// Progress bar; the status class colours it like the medal ring (verdigris in progress, brass when done).
const bar = (a, b, st = '') => `<div class="bar ${st}"><i style="width:${pct(a, b)}%"></i></div>`;
const closeBtn = '<button class="x" data-act="close" aria-label="Close">×</button>';

// Dates in the device's language. A due date (YYYY-MM-DD) is read as local noon, so it never shifts a day.
const asDate = s => new Date(s.length === 10 ? s + 'T12:00:00' : s);
const fmtDay = s => asDate(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtLong = s => asDate(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function dueChip(f) {
  const d = dueInfo(f);
  return d ? ` <span class="chip due ${d.level}" title="${esc(fmtLong(nextDue(f)))}">${dueText(d)}</span>` : '';
}
function taskDueChip(k) {
  const d = taskDue(k);
  return d ? `<small class="chip due ${d.level}" title="${esc(fmtLong(k.due))}">${d.level === 'later' ? esc(fmtDay(k.due)) : dueText(d)}</small>` : '';
}
// The due date field, in the sheet and in the edit form. Completed focuses show when they were done instead.
function dueField(f) {
  if (isDone(f)) { const at = completedAt(f); return at ? `<p class="hint">Completed on ${esc(fmtLong(at))}.</p>` : ''; }
  return `<div class="due-row"><label class="f"><span>Due date</span><input type="date" data-due value="${esc(f.due || '')}"></label>${f.due ? '<button class="btn" data-act="clearDue">Clear</button>' : ''}</div>`;
}

const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
function taskList(f, off, attrs = '') {
  if (!f.tasks.length) return '<p class="hint">No tasks yet. Use Edit to add some.</p>';
  return `<ul class="tasks${off ? ' off' : ''}">${f.tasks.map((k, i) => `<li><label class="${k.done ? 'dn' : ''}"><input type="checkbox" data-task="${i}"${attrs} ${k.done ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${esc(k.text)}</span>${taskDueChip(k)}${k.repeat ? `<small class="rep">${REPEAT_LABEL[k.repeat]}${k.goal ? ` ${Math.min(goalCount(k), k.goal)}/${k.goal}` : ''}</small>` : ''}</label>${off || k.done || taskDone(k) ? '' : `<button class="sun" data-act="today" data-i="${i}"${attrs} aria-pressed="${!!k.today}" aria-label="On today\u2019s list: ${esc(k.text)}" title="${k.today ? 'Take off today\u2019s list' : 'Put on today\u2019s list'}">${SUN}</button>`}</li>`).join('')}</ul>`;
}

// The grind timer: lengths to start, and the time spent so far.
function timerField(f, st) {
  const spent = minutesOf(f), open = st === 'avail' || st === 'active';
  if (!open && !spent) return '';
  return `<h3>Grind timer</h3>${open ? `<div class="quick">${[15, 25, 50].map(n => `<button data-act="timer" data-min="${n}">${n} min</button>`).join('')}</div>` : ''}<p class="hint">${spent ? `${timeText(spent)} spent on this focus.` : 'Pick a length and work until it ends. The time is logged here.'}</p>`;
}

/** Detail of one focus: what the sheet shows when a focus is tapped. */
export function detail(tree, f) {
  const m = byId(tree), st = status(f, m), { done: dn, total: tot, share } = taskProgress(f);
  const off = st === 'locked' || st === 'closed';
  const reqs = f.requires.filter(id => m.has(id)), exs = f.exclusiveWith.filter(id => m.has(id));
  return `<div class="sh-head">${badge(f.icon, st, tree.color, 72)}<div class="grow"><h2>${esc(f.title)}</h2><span class="chip ${st}">${LABEL[st]}</span>${dueChip(f)}<span class="crumb">${esc(tree.name)}</span></div>${closeBtn}</div>
${f.description ? `<p class="desc">${esc(f.description)}</p>` : ''}
${reqs.length ? `<h3>Requires ${f.requireAny && reqs.length > 1 ? 'any one of' : 'all of'}</h3><ul class="reqs">${reqs.map(id => `<li><span class="dot ${isDone(m.get(id)) ? 'on' : ''}"></span><button class="link" data-act="pick" data-id="${esc(id)}">${esc(m.get(id).title)}</button></li>`).join('')}</ul>` : ''}
${exs.length ? `<h3>Mutually exclusive with</h3><ul class="reqs">${exs.map(id => `<li><span class="dot x"></span><button class="link" data-act="pick" data-id="${esc(id)}">${esc(m.get(id).title)}</button>${m.get(id).started ? ' (taken)' : ''}</li>`).join('')}</ul>` : ''}
<h3>Tasks</h3><div class="prog"><span>${dn} of ${tot} done</span><span>${Math.round(share * 100)}%</span></div>${bar(share, 1, st)}
${taskList(f, off)}
${st === 'done' ? '' : '<div class="trow quick-add"><input type="text" id="newTask" placeholder="Add a task" aria-label="Add a task" enterkeyhint="done"><button data-act="taskAdd" aria-label="Add task">+</button></div>'}
${off ? `<p class="hint">${st === 'closed' ? 'Another path was taken, so this one is closed. To reopen this one, use the undo arrow, or remove the red link in Edit.' : 'Finish the required focuses first.'}</p>` : ''}
${timerField(f, st)}
${dueField(f)}
${f.reward ? `<h3>On completion</h3><div class="reward">${esc(f.reward)}</div>` : ''}
<div class="acts">${st === 'avail' ? '<button class="btn pri" data-act="start">Start focus</button>' : ''}</div>`;
}

/** Tree summary for the docked panel on wide screens when nothing is selected. */
export function overview(tree) {
  const m = byId(tree), { done, total } = progress(tree.focuses);
  const open = tree.focuses.filter(f => ['avail', 'active'].includes(status(f, m)));
  const l = levelOf(xp([tree]));
  return `<h2 class="big">${esc(tree.name)}</h2>
<p class="hint">Level ${l.level}, ${l.total} XP. ${l.need - l.into} more to level ${l.level + 1}.</p>
<div class="prog"><span>Focuses completed</span><span>${done} of ${total}</span></div>${bar(done, total)}
<h3>Open now in this tree</h3>${open.length ? `<div class="quick">${open.map(f => `<button data-act="pick" data-id="${esc(f.id)}">${esc(f.title)}</button>`).join('')}</div>` : '<p class="hint">Nothing open in this tree right now.</p>'}
<h3>How it works</h3><p class="hint">Pick a focus and tick its tasks. When every task is ticked the focus completes and the focuses below it unlock. Solid lines need all parents; dashed lines need any one. A red line joins focuses that can't both be taken: starting one closes the other.</p>`;
}

function card({ tree, focus: f, st }, showTree) {
  const { done: dn, total: tot, share } = taskProgress(f), ref = ` data-tree="${esc(tree.id)}" data-focus="${esc(f.id)}"`;
  return `<article class="card ${st}"><button class="card-head" data-act="open"${ref}>${badge(f.icon, st, tree.color, 48)}<span class="grow"><b>${esc(f.title)}</b><span class="chip ${st}">${LABEL[st]}</span>${dueChip(f)} <span class="crumb">${showTree ? esc(tree.name) + ', ' : ''}${dn} of ${tot}</span></span></button>
${st === 'active' ? bar(share, 1, st) : ''}${taskList(f, false, ref)}</article>`;
}

/** The Open now view: every available or in-progress focus, tasks inline. Ones with a due date, their own or a task's, come first, soonest first. */
export function openList(doc) {
  const items = openNow(doc);
  if (!items.length) return '<div class="empty"><h2>Nothing open</h2><p class="hint">Every focus is either done or waiting on another. Switch to the tree to see what comes next.</p></div>';
  const dated = items.filter(x => nextDue(x.focus)).sort((a, b) => nextDue(a.focus).localeCompare(nextDue(b.focus)));
  let html = dated.length ? '<h3 class="group">Due dates</h3>' + dated.map(x => card(x, true)).join('') : '', last = null;
  for (const x of items) {
    if (nextDue(x.focus)) continue;
    if (x.tree !== last) { html += `<h3 class="group">${esc(x.tree.name)}</h3>`; last = x.tree; }
    html += card(x);
  }
  return html;
}

const QUEST = { easy: 'Quick win', due: 'Due', stuck: 'Stuck', big: 'Big goal', more: 'Next step' };
const questWhy = q => (q.kind === 'due' ? dueText(q.due) : q.kind === 'stuck' ? 'No tick for two weeks or more' : q.kind === 'big' ? `Leads to ${q.opens} more ${q.opens === 1 ? 'focus' : 'focuses'}`
  : q.left === 1 ? 'The last task: ticking it completes the focus' : `${q.left} tasks left in this focus`);
/** The daily quests: tasks proposed for today, to take together or swap one by one. Empty once something was picked today. */
function questBoard(list) {
  if (!list.length) return '';
  return `<section class="quests" aria-label="Daily quests"><h3 class="group">Daily quests</h3>${list.map(q => {
    const ref = ` data-tree="${esc(q.tree.id)}" data-focus="${esc(q.focus.id)}"`;
    return `<article class="card quest ${q.kind}"><div class="grow"><span class="chip">${QUEST[q.kind]}</span><b>${esc(q.task.text)}</b><button class="link crumb" data-act="open"${ref}>${esc(q.focus.title)}, ${esc(q.tree.name)}</button><span class="hint">${questWhy(q)}</span></div><button class="btn" data-act="swapQuest"${ref} aria-label="Swap: ${esc(q.task.text)}">Swap</button></article>`;
  }).join('')}<div class="acts"><button class="btn pri" data-act="takeQuests">${list.length === 1 ? 'Take this quest' : `Take these ${list.length} quests`}</button></div></section>`;
}

/** The Today view: the daily quests, the picked tasks, then the ones ticked today. */
export function todayView(doc, skip) {
  const { open, done } = todayList(doc);
  const row = x => {
    const ref = ` data-tree="${esc(x.tree.id)}" data-focus="${esc(x.focus.id)}"`, k = x.task;
    const since = k.done || !x.days ? '' : x.days === 1 ? 'since yesterday' : `for ${x.days} days`;
    return `<article class="card ${x.st} pick"><ul class="tasks"><li><label class="${k.done ? 'dn' : ''}"><input type="checkbox" data-task="${x.index}"${ref} ${k.done ? 'checked' : ''}><span>${esc(k.text)}</span>${taskDueChip(k)}</label>${k.done ? '' : `<button class="sun" data-act="today" data-i="${x.index}"${ref} aria-pressed="true" aria-label="Take off today\u2019s list: ${esc(k.text)}" title="Take off today\u2019s list">${SUN}</button>`}</li></ul>
<button class="link crumb" data-act="open"${ref}>${esc(x.focus.title)}, ${esc(x.tree.name)}${since ? `, on the list ${since}` : ''}</button></article>`;
  };
  const head = `<h2 class="big">Today</h2><p class="hint">${esc(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>`;
  const more = open.length < TODAY_MAX ? `<div class="acts"><button class="btn${open.length ? '' : ' pri'}" data-act="pickToday">${open.length || done.length ? 'Pick more tasks' : 'Pick tasks'}</button></div>` : `<p class="hint">That\u2019s ${TODAY_MAX}, a full day. Finish one before adding another.</p>`;
  const body = open.length ? open.map(row).join('') : done.length ? '<p>Everything on today\u2019s list is done. Well done.</p>'
    : `<p>What matters today? Pick up to ${TODAY_MAX} tasks from any tree. They stay here until you tick them or take them off.</p>`;
  const board = questBoard(quests(doc, new Date(), skip));
  return head + board + (board && !open.length && !done.length ? '' : body) + (board ? more.replace(' pri', '') : more) + (done.length ? `<h3 class="group">Done today</h3>${done.map(row).join('')}` : '');
}

/** The dialog to pick from: every open focus with its unfinished tasks, due dates and work in progress first. */
export function todayPicker(doc) {
  const rank = x => (nextDue(x.focus) ? 0 : x.st === 'active' ? 1 : 2);
  const items = openNow(doc).filter(x => x.focus.tasks.some(k => !k.done && !taskDone(k))).sort((a, b) => rank(a) - rank(b) || (nextDue(a.focus) || '').localeCompare(nextDue(b.focus) || ''));
  return `<h2>Pick for today</h2><p class="hint" id="pickMsg" role="status"></p>
${items.length ? items.map(({ tree, focus: f }) => `<h3 class="pick-h">${esc(f.title)} <span class="crumb">${esc(tree.name)}</span>${dueChip(f)}</h3><div class="checks">${f.tasks.map((k, i) => (k.done || taskDone(k) ? '' : `<label><input type="checkbox" data-pick="${i}" data-tree="${esc(tree.id)}" data-focus="${esc(f.id)}" ${k.today ? 'checked' : ''}><span>${esc(k.text)}</span>${taskDueChip(k)}</label>`)).join('')}</div>`).join('') : '<p>No open tasks right now.</p>'}
<div class="acts stick"><button class="btn pri" data-m="close">Done</button></div>`;
}

/* ---------- edit forms ---------- */

export function editTree(tree, canDelete) {
  return `<div class="sh-head"><h2 class="grow">Edit this tree</h2>${closeBtn}</div>
<label class="f"><span>Tree name</span><input type="text" data-tf="name" value="${esc(tree.name)}"></label>
<div class="f"><span>Medal colour</span><div class="swatches">${PALETTE.map(c => `<button data-act="color" data-c="${c}" aria-label="Colour ${c}" aria-pressed="${tree.color === c}" style="background:${c}"></button>`).join('')}</div></div>
<div class="acts"><button class="btn pri" data-act="addFocus">Add a focus</button>${canDelete ? '<button class="btn warn" data-act="delTree">Delete tree</button>' : ''}</div>
${tree.focuses.length > 1 ? '<div class="acts"><button class="btn" data-act="tidy">Tidy layout</button></div><p class="hint">Tidy layout lines focuses up under what they require. It changes positions only.</p>' : ''}
<div class="acts"><button class="btn warn" data-act="clear">Clear progress</button></div>
<p class="hint">Tap a focus to edit it, or drag it to a new spot on the grid.</p>`;
}

export function editFocus(tree, f) {
  const others = tree.focuses.filter(x => x.id !== f.id);
  const below = dependents(tree, f.id); // requiring one of these would make a loop
  const checks = (attr, list, off = new Set()) => others.length
    ? `<div class="checks">${others.map(x => `<label><input type="checkbox" data-${attr}="${esc(x.id)}" ${list.includes(x.id) ? 'checked' : ''}${off.has(x.id) && !list.includes(x.id) ? ' disabled' : ''}>${esc(x.title)}</label>`).join('')}</div>`
    : '<span class="hint">No other focuses yet.</span>';
  return `<div class="sh-head"><h2 class="grow">Edit focus</h2>${closeBtn}</div>
<label class="f"><span>Title</span><input type="text" data-f="title" value="${esc(f.title)}"></label>
<label class="f"><span>Description</span><textarea data-f="description">${esc(f.description)}</textarea></label>
<label class="f"><span>On completion</span><textarea data-f="reward">${esc(f.reward)}</textarea></label>
${dueField(f)}
<div class="f"><span>Tasks</span>${f.tasks.map((k, i) => `<div class="trow task"><span class="grip" data-grip aria-hidden="true" title="Drag to reorder"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M5 7h14v2H5zM5 11h14v2H5zM5 15h14v2H5z"/></svg></span><input type="text" data-tt="${i}" value="${esc(k.text)}" aria-label="Task ${i + 1}"><select data-rep="${i}" aria-label="How often task ${i + 1} repeats"><option value="">Once</option>${Object.entries(REPEAT_LABEL).map(([v, l]) => `<option value="${v}"${k.repeat === v ? ' selected' : ''}>${l}</option>`).join('')}</select>${k.repeat ? `<input type="number" class="goal" data-goal="${i}" min="2" max="${GOAL_MAX}" inputmode="numeric" placeholder="Goal" value="${k.goal || ''}" aria-label="Goal for task ${i + 1}: how many ${k.repeat === 'daily' ? 'days' : 'weeks'}">` : `<input type="date" class="tdue" data-tdue="${i}" value="${k.due || ''}" aria-label="Due date for task ${i + 1}">`}<button data-act="taskUp" data-i="${i}" aria-label="Move up">↑</button><button data-act="taskDel" data-i="${i}" aria-label="Delete task">×</button></div>`).join('')}
<div class="trow"><input type="text" id="newTask" placeholder="New task" enterkeyhint="done"><button data-act="taskAdd" aria-label="Add task">+</button></div>
<p class="hint">Drag the handle to reorder. The date is when a task is due.</p><p class="hint">A daily or weekly task unticks itself when a new day or week starts. Give it a goal, such as 14, and it counts as finished after 14 days or weeks. Without a goal, one tick is enough to finish it.</p></div>
<div class="f"><span>Icon</span><div class="icons">${ICON_NAMES.map(k => `<button data-act="icon" data-ic="${k}" aria-label="${k}" aria-pressed="${f.icon === k}">${iconSvg(k)}</button>`).join('')}</div></div>
<div class="f"><span>Requires</span>${checks('req', f.requires, below)}${below.size ? '<p class="hint">Greyed-out focuses already depend on this one.</p>' : ''}
<label class="sw"><input type="checkbox" data-f="requireAny" ${f.requireAny ? 'checked' : ''}>Any one is enough (dashed line)</label></div>
<div class="f"><span>Mutually exclusive with</span>${checks('ex', f.exclusiveWith)}</div>
<div class="pos"><label class="f"><span>Column</span><input type="number" min="0" max="40" inputmode="numeric" data-f="col" value="${f.col}"></label><label class="f"><span>Row</span><input type="number" min="0" max="40" inputmode="numeric" data-f="row" value="${f.row}"></label>
<button class="mini" data-act="mv" data-d="-1,0" aria-label="Left">←</button><button class="mini" data-act="mv" data-d="1,0" aria-label="Right">→</button><button class="mini" data-act="mv" data-d="0,-1" aria-label="Up">↑</button><button class="mini" data-act="mv" data-d="0,1" aria-label="Down">↓</button></div>
<div class="acts"><button class="btn pri" data-act="addChild">Add focus below</button><button class="btn warn" data-act="delFocus">Delete focus</button></div>`;
}

/* ---------- import preview ---------- */

const when = iso => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'not changed yet');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

function changeList(d) {
  const rows = [];
  const items = (list, label, cls = '') => {
    if (!list.length) return;
    rows.push(`<details class="chg ${cls}"><summary>${label}</summary><ul>${list.map(x => `<li>${esc(x.title)} <span class="crumb">${esc(x.tree)}</span></li>`).join('')}</ul></details>`);
  };
  if (d.treesAdded.length) rows.push(`<p class="chg">New trees: ${d.treesAdded.map(esc).join(', ')}</p>`);
  if (d.treesRemoved.length) rows.push(`<p class="chg warn">Trees removed: ${d.treesRemoved.map(esc).join(', ')}</p>`);
  items(d.added, plural(d.added.length, 'focus', 'focuses') + ' added');
  items(d.changed, plural(d.changed.length, 'focus', 'focuses') + ' changed');
  items(d.removed, plural(d.removed.length, 'focus', 'focuses') + ' removed', 'warn');
  if (d.ticksGained) rows.push(`<p class="chg">${plural(d.ticksGained, 'task')} newly ticked</p>`);
  if (d.ticksLost) rows.push(`<p class="chg warn">${plural(d.ticksLost, 'task')} unticked</p>`);
  for (const c of d.conflicts) rows.push(`<p class="chg warn">Both "${esc(c.a)}" and "${esc(c.b)}" are started, though they exclude each other. If you want both, remove the link between them in Edit, in ${esc(c.tree)}.</p>`);
  return rows.length ? rows.join('') : '<p class="chg">Nothing changes.</p>';
}

/** The preview before an import: where the file came from, and what Merge and Replace would each do. */
export function importPreview({ incoming, local, older, merge, replace, fixes, others, drop, renamed = [] }) {
  const n = incoming.trees.reduce((a, t) => a + t.focuses.length, 0);
  return `<h2>Import preview</h2>
<p>The file has ${plural(incoming.trees.length, 'tree')} and ${plural(n, 'focus', 'focuses')}${incoming.device ? `, exported from <b>${esc(incoming.device)}</b>` : ''}.<br>
<span class="hint">File last changed: ${when(incoming.savedAt)}. This device: ${when(local.savedAt)}.</span></p>
${older ? '<p class="note warn">This file is older than what is on this device. Merge keeps your newer changes; Replace would lose them.</p>' : ''}
${incoming.savedAt ? '' : '<p class="note info">This file has no save time, like an answer from an AI chat. Replace applies its changes. Merge keeps this device\u2019s version of every focus that is in both and only adds the new ones.</p>'}
${renamed.length ? `<details class="chg"><summary>${plural(renamed.length, 'focus', 'focuses')} kept ${renamed.length === 1 ? 'its' : 'their'} id</summary><p class="hint">The file gave ${renamed.length === 1 ? 'this focus a new id' : 'these focuses new ids'} but the same title, so ${renamed.length === 1 ? 'it is' : 'they are'} treated as the same and keep progress and links.</p><ul>${renamed.map(r => `<li>${esc(r.title)} <span class="crumb">${esc(r.tree)}</span></li>`).join('')}</ul></details>` : ''}
${fixes.length ? `<details class="chg"><summary>${plural(fixes.length, 'problem')} fixed on the way</summary><ul class="fixes">${fixes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
${others.length ? `<label class="sw"><input type="checkbox" id="impDrop" ${drop ? 'checked' : ''}> Also remove trees that aren't in this file: ${others.map(esc).join(', ')}</label>` : ''}
<div class="modes">
<section class="mode"><h3>Merge</h3><p class="hint">Keeps progress from both sides: a task ticked on either stays ticked. Focuses only on this device are kept.</p>${changeList(merge)}<button class="btn pri" id="impMerge">Merge</button></section>
<section class="mode"><h3>Replace</h3><p class="hint">Each tree in the file becomes exactly as it is in the file, including its ticks.</p>${changeList(replace)}<button class="btn" id="impReplace">Replace</button></section>
</div>
<div class="acts"><button class="btn" id="impBack">Back</button><button class="btn" data-m="close">Cancel</button></div>`;
}

/* ---------- stats ---------- */

/** Stats screen: this week in figures, tasks ticked per week as a bar chart (with a table view), recent completions. */
/** The overall level with its bar, then the level of each tree that has earned XP, highest first. */
function levels(trees) {
  const all = levelOf(xp(trees)), each = trees.map(t => ({ t, l: levelOf(xp([t])) })).filter(x => x.l.total).sort((a, b) => b.l.total - a.l.total);
  return `<h3>Level ${all.level}</h3><div class="prog"><span>${all.total} XP</span><span>${all.need - all.into} to level ${all.level + 1}</span></div>${bar(all.into, all.need)}
<p class="hint">Each tick earns ${XP_TICK} XP, each ${XP_TIME} timer minutes on a focus ${XP_TICK}, and each completed focus ${XP_FOCUS}.</p>
${each.length > 1 ? `<details class="chg"><summary>Level of each tree</summary><ul class="recent">${each.map(({ t, l }) => `<li><b>${esc(t.name)}</b><span class="crumb">Level ${l.level}, ${l.total} XP</span></li>`).join('')}</ul></details>` : ''}`;
}

export function statsView(s, overall, trees) {
  const tip = w => `Week of ${fmtDay(w.start)}: ${plural(w.tasks, 'task')} ticked, ${plural(w.focuses, 'focus', 'focuses')} completed`;
  const max = Math.max(1, ...s.weeks.map(w => w.tasks));
  // One series, so no legend. Only this week's bar is labelled; every bar has a tooltip and the table has the rest.
  const cols = s.weeks.map((w, i) => `<div class="wk-col" tabindex="0" aria-label="${esc(tip(w))}"><span class="wk-tip" aria-hidden="true">${esc(tip(w))}</span>`
    + `<div class="wk-plot">${i === 7 && w.tasks ? `<span class="wk-val">${w.tasks}</span>` : ''}<i style="height:${w.tasks / max * 100}%"></i></div>`
    + `<small aria-hidden="true">${i === 7 ? 'This week' : i % 2 ? esc(fmtDay(w.start)) : ''}</small></div>`).join('');
  const chart = s.ticks
    ? `<div class="wk" role="group" aria-label="Tasks ticked per week, last 8 weeks">${cols}</div>
<details class="chg"><summary>Show as a table</summary><table class="wk-table"><thead><tr><th>Week of</th><th>Tasks ticked</th><th>Focuses completed</th></tr></thead><tbody>${s.weeks.map(w => `<tr><td>${esc(fmtDay(w.start))}</td><td>${w.tasks}</td><td>${w.focuses}</td></tr>`).join('')}</tbody></table></details>`
    : '<p class="hint">Nothing to show yet. Tick a task and it shows up here.</p>';
  return `<h2>Stats</h2>
<div class="figs">
<div class="fig"><b>${s.week.tasks}</b><span>${s.week.tasks === 1 ? 'task' : 'tasks'} ticked this week</span></div>
<div class="fig"><b>${s.week.focuses}</b><span>${s.week.focuses === 1 ? 'focus' : 'focuses'} completed this week</span></div>
<div class="fig"><b>${s.streak}</b><span>${s.streak === 1 ? 'day' : 'days'} in a row${s.longest > s.streak ? `; best ${s.longest}` : ''}</span></div>
</div>
<p class="hint">${s.rested ? 'You had your rest day this week. The next missed day ends the streak.' : 'One missed day a week is a rest day and doesn\u2019t end the streak.'}${s.minutes ? ` Timer: ${timeText(s.week.minutes)} this week, ${timeText(s.minutes)} in all.` : ''}</p>
${levels(trees)}
<h3>Tasks ticked per week</h3>
${chart}
${s.recent.length ? `<h3>Recently completed</h3><ul class="recent">${s.recent.map(r => `<li><b>${esc(r.focus.title)}</b><span class="crumb">${esc(r.tree.name)}, ${esc(fmtDay(r.at))}</span></li>`).join('')}</ul>` : ''}
<h3>All trees</h3><div class="prog"><span>Focuses completed</span><span>${overall.done} of ${overall.total}</span></div>${bar(overall.done, overall.total)}
${s.undated ? `<p class="hint">${plural(s.undated, 'task was', 'tasks were')} ticked before the app kept dates, so ${s.undated === 1 ? 'it isn\u2019t' : 'they aren\u2019t'} counted above.</p>` : ''}
<div class="acts"><button class="btn pri" data-m="close">Close</button></div>`;
}

/** The weekly review. ai: offer to ask the AI about the open tree. */
export function reviewView(r, { ai = false, treeName = '' } = {}) {
  const row = (x, note) => `<li><button class="rv" data-go="${esc(x.focus.id)}" data-tree="${esc(x.tree.id)}"><b>${esc(x.focus.title)}</b><span class="crumb">${esc(x.tree.name)}${note ? ', ' + esc(note) : ''}</span></button></li>`;
  const list = (rows, max = 6) => `<ul class="recent">${rows.slice(0, max).join('')}</ul>${rows.length > max ? `<p class="hint">And ${rows.length - max} more.</p>` : ''}`;
  const weeks = d => (d < 21 ? '2 weeks' : `${Math.floor(d / 7)} weeks`), low = s => s.charAt(0).toLowerCase() + s.slice(1);
  const why = x => ({ due: () => low(dueText(x.due)), stuck: () => `no tick for ${weeks(x.days)}. Try one small task`, almost: () => 'one task left', active: () => 'in progress', avail: () => 'ready to start' }[x.why]());
  const diff = r.tasks - r.before;
  const line = !r.tasks ? (r.before ? `A quiet week, after ${plural(r.before, 'task')} the week before. One small task gets you going again.` : 'Nothing was ticked in the last two weeks. One small task is a good start.')
    : !r.before ? 'Good work.' : diff > 0 ? `That\u2019s ${diff} more than the week before. Good work.` : diff < 0 ? `The week before had ${r.before}.` : 'The same as the week before. Steady.';
  return `<h2>Weekly review</h2>
<div class="figs"><div class="fig"><b>${r.tasks}</b><span>${r.tasks === 1 ? 'task' : 'tasks'} ticked in the last 7 days</span></div><div class="fig"><b>${r.finished.length}</b><span>${r.finished.length === 1 ? 'focus' : 'focuses'} completed</span></div></div>
<p>${line}</p>
${r.picks.length ? `<h3>For the week ahead</h3>${list(r.picks.map(x => row(x, why(x))))}` : ''}
${r.finished.length ? `<h3>Completed</h3>${list(r.finished.map(x => row(x, fmtDay(x.at))))}` : ''}
${r.stuck.length ? `<h3>Stuck</h3>${list(r.stuck.map(x => row(x, `last tick ${weeks(x.days)} ago`)))}<p class="hint">Split the next task into something you can do in ten minutes, or leave it for later on purpose.</p>` : ''}
${r.due.length ? `<h3>Due within 7 days</h3>${list(r.due.map(x => row(x, low(dueText(x.due)))))}` : ''}
<div class="acts"><button class="btn pri" data-m="close">Close</button>${ai ? `<button class="btn" id="rvAi">Ask Sarge\u2019s AI about ${esc(treeName)}</button>` : ''}</div>`;
}

/* ---------- new tree ---------- */

/** The New tree dialog: a blank tree, or one of the ready-made templates in data/templates.json. */
export function templatePicker(list) {
  return `<h2>New tree</h2>
<p class="hint">Start from scratch, or from a ready-made tree you can change. Templates start with nothing ticked.</p>
<div class="tpls">
<button class="tpl" data-tpl=""><span class="tpl-blank" aria-hidden="true">+</span><span class="grow"><b>Blank tree</b><span class="hint">An empty tree to build yourself in edit mode.</span></span></button>
${list.map(t => `<button class="tpl" data-tpl="${esc(t.id)}">${badge(t.focuses[0]?.icon || 'star', 'avail', t.color, 48)}<span class="grow"><b>${esc(t.name)}</b><span class="hint">${esc(t.about || '')}</span><span class="tpl-n">${plural(t.focuses.length, 'focus', 'focuses')}</span></span></button>`).join('')}
</div>
${list.length ? '' : '<p class="hint">The templates couldn\u2019t be loaded. Connect to the internet once and try again.</p>'}
<div class="acts"><button class="btn" data-m="close">Cancel</button></div>`;
}

/* ---------- search ---------- */

/** Results for the Search dialog, from logic.search(). */
export function searchResults(hits, query) {
  if (!query.trim()) return '<p class="hint">Type part of a focus, a task or a note. Every tree is searched.</p>';
  if (!hits.length) return `<p class="hint">Nothing matches \u201c${esc(query.trim())}\u201d.</p>`;
  return hits.map(h => `<button class="hit" data-tree="${esc(h.tree.id)}" data-focus="${esc(h.focus.id)}">${badge(h.focus.icon, h.st, h.tree.color, 40)}<span class="grow"><b>${esc(h.focus.title)}</b><span class="crumb">${esc(h.tree.name)}</span>${h.task ? `<span class="hit-task">Task: ${esc(h.task)}</span>` : ''}</span><span class="chip ${h.st}">${LABEL[h.st]}</span></button>`).join('');
}
