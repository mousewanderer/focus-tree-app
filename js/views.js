// HTML builders for the sheet, the Open now list and the edit forms. No event handling here:
// app.js delegates events by data-act / data-task / data-f attributes on the markup below.

import { badge, iconSvg, ICON_NAMES } from './icons.js';
import { byId, status, isDone, progress, openNow, LABEL } from './logic.js';
import { PALETTE } from './format.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => (b ? a / b * 100 : 0);
// Progress bar; the status class colours it like the medal ring (verdigris in progress, brass when done).
const bar = (a, b, st = '') => `<div class="bar ${st}"><i style="width:${pct(a, b)}%"></i></div>`;
const closeBtn = '<button class="x" data-act="close" aria-label="Close">×</button>';

function taskList(f, off, attrs = '') {
  if (!f.tasks.length) return '<p class="hint">No tasks yet. Use Edit to add some.</p>';
  return `<ul class="tasks${off ? ' off' : ''}">${f.tasks.map((k, i) => `<li><label class="${k.done ? 'dn' : ''}"><input type="checkbox" data-task="${i}"${attrs} ${k.done ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${esc(k.text)}</span></label></li>`).join('')}</ul>`;
}

/** Detail of one focus: what the sheet shows when a focus is tapped. */
export function detail(tree, f) {
  const m = byId(tree), st = status(f, m), dn = f.tasks.filter(k => k.done).length, tot = f.tasks.length;
  const off = st === 'locked' || st === 'closed';
  const reqs = f.requires.filter(id => m.has(id)), exs = f.exclusiveWith.filter(id => m.has(id));
  return `<div class="sh-head">${badge(f.icon, st, tree.color, 72)}<div class="grow"><h2>${esc(f.title)}</h2><span class="chip ${st}">${LABEL[st]}</span><span class="crumb">${esc(tree.name)}</span></div>${closeBtn}</div>
${f.description ? `<p class="desc">${esc(f.description)}</p>` : ''}
${reqs.length ? `<h3>Requires ${f.requireAny && reqs.length > 1 ? 'any one of' : 'all of'}</h3><ul class="reqs">${reqs.map(id => `<li><span class="dot ${isDone(m.get(id)) ? 'on' : ''}"></span><button class="link" data-act="pick" data-id="${esc(id)}">${esc(m.get(id).title)}</button></li>`).join('')}</ul>` : ''}
${exs.length ? `<h3>Mutually exclusive with</h3><ul class="reqs">${exs.map(id => `<li><span class="dot x"></span><button class="link" data-act="pick" data-id="${esc(id)}">${esc(m.get(id).title)}</button>${m.get(id).started ? ' (taken)' : ''}</li>`).join('')}</ul>` : ''}
<h3>Tasks</h3><div class="prog"><span>${dn} of ${tot} done</span><span>${Math.round(pct(dn, tot))}%</span></div>${bar(dn, tot, st)}
${taskList(f, off)}
${off ? `<p class="hint">${st === 'closed' ? 'Another path was taken, so this one is closed. Cancel that focus to reopen this one.' : 'Finish the required focuses first.'}</p>` : ''}
${f.reward ? `<h3>On completion</h3><div class="reward">${esc(f.reward)}</div>` : ''}
<div class="acts">${st === 'avail' ? '<button class="btn pri" data-act="start">Start focus</button>' : ''}${st === 'active' ? '<button class="btn" data-act="cancel">Cancel focus</button>' : ''}</div>`;
}

/** Tree summary for the docked panel on wide screens when nothing is selected. */
export function overview(tree) {
  const m = byId(tree), { done, total } = progress(tree.focuses);
  const open = tree.focuses.filter(f => ['avail', 'active'].includes(status(f, m)));
  return `<h2 class="big">${esc(tree.name)}</h2>
<div class="prog"><span>Focuses completed</span><span>${done} of ${total}</span></div>${bar(done, total)}
<h3>Open now in this tree</h3>${open.length ? `<div class="quick">${open.map(f => `<button data-act="pick" data-id="${esc(f.id)}">${esc(f.title)}</button>`).join('')}</div>` : '<p class="hint">Nothing open in this tree right now.</p>'}
<h3>How it works</h3><p class="hint">Pick a focus and tick its tasks. When every task is ticked the focus completes and the focuses below it unlock. Solid lines need all parents; dashed lines need any one. A red line joins focuses that can't both be taken: starting one closes the other.</p>`;
}

/** The Open now view: every available or in-progress focus in every tree, tasks inline. */
export function openList(doc) {
  const items = openNow(doc);
  if (!items.length) return '<div class="empty"><h2>Nothing open</h2><p class="hint">Every focus is either done or waiting on another. Switch to the tree to see what comes next.</p></div>';
  let html = '', last = null;
  for (const { tree, focus: f, st } of items) {
    if (tree !== last) { html += `<h3 class="group">${esc(tree.name)}</h3>`; last = tree; }
    const dn = f.tasks.filter(k => k.done).length, tot = f.tasks.length, ref = ` data-tree="${esc(tree.id)}" data-focus="${esc(f.id)}"`;
    html += `<article class="card ${st}"><button class="card-head" data-act="open"${ref}>${badge(f.icon, st, tree.color, 48)}<span class="grow"><b>${esc(f.title)}</b><span class="chip ${st}">${LABEL[st]}</span> <span class="crumb">${dn} of ${tot}</span></span></button>
${st === 'active' ? bar(dn, tot, st) : ''}${taskList(f, false, ref)}</article>`;
  }
  return html;
}

/* ---------- edit forms ---------- */

export function editTree(tree, canDelete) {
  return `<div class="sh-head"><h2 class="grow">Edit this tree</h2>${closeBtn}</div>
<label class="f"><span>Tree name</span><input type="text" data-tf="name" value="${esc(tree.name)}"></label>
<div class="f"><span>Medal colour</span><div class="swatches">${PALETTE.map(c => `<button data-act="color" data-c="${c}" aria-label="Colour ${c}" aria-pressed="${tree.color === c}" style="background:${c}"></button>`).join('')}</div></div>
<div class="acts"><button class="btn pri" data-act="addFocus">Add a focus</button>${canDelete ? '<button class="btn warn" data-act="delTree">Delete tree</button>' : ''}</div>
<p class="hint">Tap a focus to edit it, or drag it to a new spot on the grid.</p>`;
}

export function editFocus(tree, f) {
  const others = tree.focuses.filter(x => x.id !== f.id);
  const checks = (attr, list) => others.length
    ? `<div class="checks">${others.map(x => `<label><input type="checkbox" data-${attr}="${esc(x.id)}" ${list.includes(x.id) ? 'checked' : ''}>${esc(x.title)}</label>`).join('')}</div>`
    : '<span class="hint">No other focuses yet.</span>';
  return `<div class="sh-head"><h2 class="grow">Edit focus</h2>${closeBtn}</div>
<label class="f"><span>Title</span><input type="text" data-f="title" value="${esc(f.title)}"></label>
<label class="f"><span>Description</span><textarea data-f="description">${esc(f.description)}</textarea></label>
<label class="f"><span>On completion</span><textarea data-f="reward">${esc(f.reward)}</textarea></label>
<div class="f"><span>Tasks</span>${f.tasks.map((k, i) => `<div class="trow"><input type="text" data-tt="${i}" value="${esc(k.text)}" aria-label="Task ${i + 1}"><button data-act="taskUp" data-i="${i}" aria-label="Move up">↑</button><button data-act="taskDel" data-i="${i}" aria-label="Delete task">×</button></div>`).join('')}
<div class="trow"><input type="text" id="newTask" placeholder="New task" enterkeyhint="done"><button data-act="taskAdd" aria-label="Add task">+</button></div></div>
<div class="f"><span>Icon</span><div class="icons">${ICON_NAMES.map(k => `<button data-act="icon" data-ic="${k}" aria-label="${k}" aria-pressed="${f.icon === k}">${iconSvg(k)}</button>`).join('')}</div></div>
<div class="f"><span>Requires</span>${checks('req', f.requires)}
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
  for (const c of d.conflicts) rows.push(`<p class="chg warn">Both "${esc(c.a)}" and "${esc(c.b)}" are started, though they exclude each other. Cancel one in ${esc(c.tree)}.</p>`);
  return rows.length ? rows.join('') : '<p class="chg">Nothing changes.</p>';
}

/** The preview before an import: where the file came from, and what Merge and Replace would each do. */
export function importPreview({ incoming, local, older, merge, replace, fixes, others, drop }) {
  const n = incoming.trees.reduce((a, t) => a + t.focuses.length, 0);
  return `<h2>Import preview</h2>
<p>The file has ${plural(incoming.trees.length, 'tree')} and ${plural(n, 'focus', 'focuses')}${incoming.device ? `, exported from <b>${esc(incoming.device)}</b>` : ''}.<br>
<span class="hint">File last changed: ${when(incoming.savedAt)}. This device: ${when(local.savedAt)}.</span></p>
${older ? '<p class="note warn">This file is older than what is on this device. Merge keeps your newer changes; Replace would lose them.</p>' : ''}
${fixes.length ? `<details class="chg"><summary>${plural(fixes.length, 'problem')} fixed on the way</summary><ul class="fixes">${fixes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
${others.length ? `<label class="sw"><input type="checkbox" id="impDrop" ${drop ? 'checked' : ''}> Also remove trees that aren't in this file: ${others.map(esc).join(', ')}</label>` : ''}
<div class="modes">
<section class="mode"><h3>Merge</h3><p class="hint">Keeps progress from both sides: a task ticked on either stays ticked. Focuses only on this device are kept.</p>${changeList(merge)}<button class="btn pri" id="impMerge">Merge</button></section>
<section class="mode"><h3>Replace</h3><p class="hint">Each tree in the file becomes exactly as it is in the file, including its ticks.</p>${changeList(replace)}<button class="btn" id="impReplace">Replace</button></section>
</div>
<div class="acts"><button class="btn" id="impBack">Back</button><button class="btn" data-m="close">Cancel</button></div>`;
}
