// Wires the UI: header, tree tabs, tree view, Open now list, bottom sheet, menu and modals.
// State lives in store.js; every change goes through mutate() and the subscriber re-renders.

import { store, load, mutate, adjust, replaceDoc, undo, subscribe } from './store.js';
import { renderBoard, panZoom, boardSize } from './board.js';
import { byId, status, isDone, progress, docProgress, openNow, wouldClose, unlockedBy, stats, resetRepeats, search, dependents, taskDone, goalCount, tidyLayout } from './logic.js';
import { normalize, parseImport, newFocus, PALETTE, GOAL_MAX } from './format.js';
import { detail, overview, openList, editTree, editFocus, importPreview, statsView, templatePicker, searchResults, esc } from './views.js';
import { mergeDocs, replaceDocs, diffDocs, aiPrompt, AI_REQUESTS, isOlder, isUntouchedExample } from './sync.js';
import { SND, play, saveSound, setVolume, setMusicVolume } from './sound.js';
import { STATIONS, setStation, initMusic } from './music.js';
import { ICON_SOURCES } from './icons.js';
import { PREFS, CHOICES, setPref, applyPrefs } from './prefs.js';
import { guideView } from './guide.js';

const $ = id => document.getElementById(id);
const wide = matchMedia('(min-width: 900px)');
const UI_KEY = 'focustree-ui';

// sel: selected focus id in the current tree. panel: 'tree' when the tree settings are open (edit mode).
const ui = { tab: null, view: 'tree', sel: null, panel: null, edit: false };
try { const s = JSON.parse(localStorage.getItem(UI_KEY) || '{}'); ui.tab = s.tab ?? null; ui.view = s.view === 'list' ? 'list' : 'tree'; } catch { /* defaults */ }
const saveUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify({ tab: ui.tab, view: ui.view })); } catch { /* ignore */ } };

const views = new Map(); // tree id -> pan/zoom, kept while the app is open
let pz, quiet = false, installPrompt = null;

const tree = () => store.doc.trees.find(t => t.id === ui.tab) || store.doc.trees[0];
const focus = () => (ui.sel ? byId(tree()).get(ui.sel) || null : null);
const uid = p => p + Math.random().toString(36).slice(2, 8);

/* ---------- render ---------- */

function renderHeader() {
  const { done, total } = docProgress(store.doc);
  $('ovText').textContent = `${done} of ${total} focuses`;
  $('ovBar').style.width = (total ? done / total * 100 : 0) + '%';
  $('undoBtn').disabled = !store.undo.length;
  $('editBtn').setAttribute('aria-pressed', ui.edit);
  $('editBtn').textContent = ui.edit ? 'Done' : 'Edit';
  document.body.classList.toggle('editing', ui.edit);
}

function renderTabs() {
  const cur = tree();
  $('tabs').innerHTML = store.doc.trees.map(t => {
    const p = progress(t.focuses);
    return `<button class="tab" role="tab" data-tab="${esc(t.id)}" aria-selected="${t === cur}" style="--p:${p.total ? Math.round(p.done / p.total * 100) : 0}%">${esc(t.name)}<small>${p.done}/${p.total}</small></button>`;
  }).join('') + (ui.edit ? '<button class="tab add" data-act="addTree">+ New tree</button>' : '');
}

function renderMain() {
  const isTree = ui.view === 'tree';
  $('treeView').hidden = !isTree;
  $('listView').hidden = isTree;
  $('tabs').hidden = !isTree;
  $('editBar').hidden = !(ui.edit && isTree);
  document.querySelectorAll('#bottomNav [data-view]').forEach(b => b.setAttribute('aria-current', b.dataset.view === ui.view ? 'page' : 'false'));
  $('openCount').textContent = openNow(store.doc).length;
  if (isTree) renderBoard($('board'), tree(), { sel: ui.sel, edit: ui.edit });
  else $('list').innerHTML = openList(store.doc);
}

function sheetHtml() {
  const t = tree(), f = focus();
  if (ui.edit && ui.view === 'tree') {
    if (f) return editFocus(t, f);
    if (ui.panel === 'tree' || wide.matches) return editTree(t, store.doc.trees.length > 1);
    return '';
  }
  if (f) return detail(t, f);
  if (wide.matches && ui.view === 'tree') return overview(t);
  return '';
}

function renderSheet() {
  const html = sheetHtml(), sheet = $('sheet');
  $('sheetBody').innerHTML = html;
  sheet.classList.toggle('open', !!html);
  if (!html) setTall(false);
  $('main').classList.toggle('with-sheet', !!html);
  // An expanded sheet covers the board, so the board keeps the position it had for a normal one.
  pz.setInset(html && !wide.matches ? Math.min(sheet.offsetHeight, $('main').clientHeight * 0.78) : 0);
  pz.apply();
}

function setTall(on) {
  $('sheet').classList.toggle('tall', on);
  $('grab').setAttribute('aria-expanded', on);
  $('grab').setAttribute('aria-label', on ? 'Shrink panel' : 'Expand panel');
}

const renderSaved = () => { $('savedText').textContent = store.saved; };

function renderAll() {
  renderHeader();
  renderTabs();
  renderMain();
  if (!quiet) renderSheet();
  renderSaved();
}

/** Restores the tree's last pan/zoom, or picks a start view: whole tree if it fits, else the first open focus. */
function showTree() {
  const t = tree(), saved = views.get(t.id);
  if (saved) { pz.set(saved); return; }
  const vp = $('viewport'), { w, h } = boardSize(t);
  if (Math.min(vp.clientWidth / w, vp.clientHeight / h) >= 0.6 || !t.focuses.length) { pz.fit(); return; }
  const m = byId(t);
  const target = t.focuses.find(f => ['avail', 'active'].includes(status(f, m))) || t.focuses[0];
  pz.focusOn(target, 0.7);
}
const rememberView = () => { if (store.doc && ui.view === 'tree') views.set(tree().id, { ...pz.view }); };

/* ---------- navigation ---------- */

function select(id) {
  ui.sel = id; ui.panel = null;
  play('select');
  renderAll();
  const f = focus();
  if (f && ui.view === 'tree' && !wide.matches) pz.reveal(f);
  openSheetHistory();
}

// On phones the Android back button closes the sheet instead of leaving the app.
function openSheetHistory() { if (!wide.matches && !history.state?.sheet) history.pushState({ sheet: 1 }, ''); }
function closeSheet() {
  if (history.state?.sheet) history.back(); // popstate does the closing
  else { ui.sel = null; ui.panel = null; renderAll(); }
}
addEventListener('popstate', () => { if (ui.sel || ui.panel) { ui.sel = null; ui.panel = null; renderAll(); } });

function switchTab(id) {
  rememberView();
  ui.tab = id; ui.sel = null; ui.panel = null;
  saveUi();
  renderAll();
  showTree();
  play('tab');
}

function switchView(v) {
  if (v === ui.view) return;
  rememberView();
  ui.view = v; ui.sel = null; ui.panel = null;
  if (v === 'list') ui.edit = false;
  saveUi();
  renderAll();
  if (v === 'tree') showTree();
  play('tab');
}

/** Opens a focus in any tree: the tree view, its tab, then the focus. */
function goTo(treeId, focusId) {
  const t = store.doc.trees.find(x => x.id === treeId);
  if (!t || !byId(t).has(focusId)) return;
  if (ui.view !== 'tree') switchView('tree');
  if (ui.tab !== treeId) switchTab(treeId);
  select(focusId);
  if (wide.matches) pz.focusOn(focus());
}

/* ---------- modal, toast, menu ---------- */

// While a dialog is open the page behind it is inert, so Tab and screen readers stay inside.
// Closing gives focus back to whatever had it. Every dialog gets a close button that stays in view.
let opener = null;
const behind = on => { for (const el of document.body.children) if (el.id !== 'modal' && el.id !== 'toast') el.inert = on; };
function modal(html) {
  const box = $('mbox');
  if (!$('modal').classList.contains('on')) opener = document.activeElement;
  box.innerHTML = '<button class="x box-x" data-m="close" aria-label="Close">×</button>' + html;
  const h = box.querySelector('h2');
  if (h) { h.id = 'mTitle'; h.tabIndex = -1; }
  $('modal').classList.add('on');
  behind(true);
  box.scrollTop = 0;
  h?.focus({ preventScroll: true });
}
function closeModal() {
  if (!$('modal').classList.contains('on')) return;
  $('modal').classList.remove('on');
  behind(false);
  opener?.focus?.({ preventScroll: true });
  opener = null;
}
/** A confirm step. danger: the action deletes something, so its button is red and Cancel has the focus. */
function ask(title, body, okLabel, ok, danger = false) {
  modal(`<h2>${esc(title)}</h2><p>${body}</p><div class="acts"><button class="btn ${danger ? 'warn' : 'pri'}" id="mOk">${esc(okLabel)}</button><button class="btn" id="mNo" data-m="close">Cancel</button></div>`);
  $(danger ? 'mNo' : 'mOk').focus();
  $('mOk').onclick = () => { closeModal(); ok(); };
}
let toastTimer;
const hideToast = () => $('toast').classList.remove('on');
/** A short message at the bottom. action = {label, run} adds a button (such as Undo) and keeps it up longer. */
function toast(head, body, action) {
  $('toast').innerHTML = `<div class="toast-text"><b>${esc(head)}</b>${esc(body)}</div>`
    + (action ? `<button class="btn" id="toastAct">${esc(action.label)}</button>` : '');
  if (action) $('toastAct').onclick = () => { hideToast(); action.run(); };
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 8000 : 4200);
}
function toggleMenu(open = $('menu').hidden) {
  $('menu').hidden = !open;
  $('menuBtn').setAttribute('aria-expanded', open);
  $('installItem').hidden = !installPrompt || native;
}

/* ---------- focus actions (plan: "focus states") ---------- */

function startFocus(t, f, then) {
  const m = byId(t);
  if (status(f, m) !== 'avail') return;
  const closes = wouldClose(f, m).map(o => o.title);
  const go = () => {
    mutate(() => { f.started = true; then?.(); });
    play('start');
    if (closes.length) setTimeout(() => play('closed'), 350);
  };
  if (closes.length) ask('Commit to this path?', `Starting <b>${esc(f.title)}</b> closes: ${closes.map(esc).join(', ')}.`, 'Start focus', go);
  else go();
}

// Cancelling keeps the ticked tasks and reopens any closed path. The toast's Undo starts the focus
// again without the confirm step, as long as nothing since then has closed or locked it.
function cancelFocus(t, f) {
  const treeId = t.id, id = f.id, title = f.title;
  mutate(() => { f.started = false; });
  play('untick');
  toast('Focus cancelled: ' + title, f.tasks.some(k => k.done) ? 'Its ticked tasks are kept.' : '', { label: 'Undo', run: () => {
    const t2 = store.doc.trees.find(x => x.id === treeId), f2 = t2?.focuses.find(x => x.id === id);
    if (!f2 || f2.started) return;
    const st = status(f2, byId(t2));
    if (st !== 'avail') {
      const taken = t2.focuses.find(o => f2.exclusiveWith.includes(o.id) && o.started);
      return toast('Can\u2019t undo the cancel', taken ? `${taken.title} has been started since, which closes this path.` : 'Its requirements are no longer met.');
    }
    mutate(() => { f2.started = true; });
    play('start');
    toast('Focus restarted: ' + title, '');
  } });
}

// The one celebratory moment: the completed focus's medal is stamped in brass on the board.
function stamp(id) {
  requestAnimationFrame(() => {
    const n = $('board').querySelector(`.node[data-id="${CSS.escape(id)}"]`);
    if (!n) return;
    n.classList.remove('stamp'); void n.offsetWidth; n.classList.add('stamp');
    n.addEventListener('animationend', () => n.classList.remove('stamp'), { once: true });
  });
}

function toggleTask(t, f, i) {
  const st = status(f, byId(t));
  if (st === 'locked' || st === 'closed' || !f.tasks[i]) { renderAll(); return; }
  const before = new Set(t.focuses.filter(isDone).map(x => x.id));
  // A tick records when it happened (doneAt), for the stats screen and completion dates.
  const flip = () => { const k = f.tasks[i]; k.done = !k.done; if (k.done) k.doneAt = new Date().toISOString(); else delete k.doneAt; };
  const after = () => {
    if (!isDone(f)) {
      const k = f.tasks[i], n = k.goal && k.done ? goalCount(k) : 0;
      play(k.done ? 'tick' : 'untick');
      if (n) toast(n >= k.goal ? 'Goal reached: ' + k.text : `${n} of ${k.goal} ${k.repeat === 'daily' ? 'days' : 'weeks'}`, n >= k.goal ? '' : k.text);
      return;
    }
    play('complete');
    stamp(f.id);
    const un = unlockedBy(t, f, before).map(x => x.title);
    toast('Focus completed: ' + f.title, un.length ? 'Unlocked: ' + un.join(', ') : '');
  };
  // Ticking a task on an available focus starts it (with the confirm step if it closes a path).
  if (st === 'avail') { startFocus(t, f, () => { flip(); setTimeout(after, 0); }); renderAll(); return; }
  mutate(flip);
  after();
}

/* ---------- edit actions ---------- */

function freeSpot(t, col, row) {
  const taken = new Set(t.focuses.map(f => f.col + ',' + f.row));
  while (taken.has(col + ',' + row)) col++;
  return [col, row];
}

function addFocus(parent) {
  const t = tree();
  let col = 0, row = 0;
  if (parent) { col = parent.col; row = parent.row + 1; }
  else if (t.focuses.length) col = Math.max(...t.focuses.map(f => f.col)) + 1;
  [col, row] = freeSpot(t, col, row);
  const f = newFocus(uid('f'), col, row, parent?.id);
  mutate(() => t.focuses.push(f));
  select(f.id);
  setTimeout(() => { const i = document.querySelector('[data-f="title"]'); i?.focus(); i?.select(); }, 0);
}

function moveFocus(id, col, row) {
  const t = tree(), f = byId(t).get(id);
  ui.sel = id; ui.panel = null;
  if (!f || (f.col === col && f.row === row) || t.focuses.some(o => o !== f && o.col === col && o.row === row)) { renderAll(); return; }
  mutate(() => { f.col = col; f.row = row; });
}

function tidyTree(t) {
  const spots = tidyLayout(t);
  if (t.focuses.every(f => f.col === spots.get(f.id)[0] && f.row === spots.get(f.id)[1])) return toast('Already tidy', 'Every focus is in place.');
  mutate(() => t.focuses.forEach(f => { [f.col, f.row] = spots.get(f.id); }));
  pz.fit();
  const depth = store.undo.length;
  toast('Layout tidied', '', { label: 'Undo', run: () => { if (store.undo.length === depth && undo()) pz.fit(); else toast('Not undone', 'Something else changed since. Use the undo arrow at the top.'); } });
}

function setPos(t, f, col, row) {
  col = Math.max(0, Math.min(40, col)); row = Math.max(0, Math.min(40, row));
  if (t.focuses.some(o => o !== f && o.col === col && o.row === row)) { renderAll(); return; }
  mutate(() => { f.col = col; f.row = row; });
}

/* ---------- events: header, tabs, views ---------- */

$('undoBtn').onclick = () => { if (undo() && ui.sel && !focus()) ui.sel = null; };
// Speaker in the top bar: sound effects on or off in one tap (music lives in Settings).
const sndState = () => $('sndBtn').setAttribute('aria-pressed', SND.sfx);
$('sndBtn').onclick = () => {
  SND.sfx = !SND.sfx; saveSound(); sndState();
  if (SND.sfx) { play('start'); toast('Sound effects on', 'Music and volume are in the menu, under Settings.'); }
  else toast('Sound effects off');
};
sndState();
$('editBtn').onclick = () => {
  ui.edit = !ui.edit; ui.panel = null;
  if (ui.edit && ui.view !== 'tree') { switchView('tree'); ui.edit = true; }
  renderAll();
};
$('menuBtn').onclick = e => { e.stopPropagation(); toggleMenu(); };
document.addEventListener('click', e => { if (!$('menu').hidden && !e.target.closest('#menu')) toggleMenu(false); });

$('tabs').addEventListener('click', e => {
  if (e.target.closest('[data-act="addTree"]')) return newTreeUI();
  const b = e.target.closest('[data-tab]');
  if (b) switchTab(b.dataset.tab);
});
$('bottomNav').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) switchView(b.dataset.view); });
$('editBar').addEventListener('click', e => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'addFocus') addFocus(null);
  if (a === 'treeSettings') { ui.sel = null; ui.panel = 'tree'; renderAll(); openSheetHistory(); }
});
$('zoomIn').onclick = () => pz.zoomBy(1.25);
$('zoomOut').onclick = () => pz.zoomBy(0.8);
$('zoomFit').onclick = () => pz.fit();
// Steps through this tree's open focuses (available or in progress), top to bottom, and opens each.
$('nextOpen').onclick = () => {
  const t = tree(), m = byId(t);
  const open = t.focuses.filter(f => ['avail', 'active'].includes(status(f, m))).sort((a, b) => a.row - b.row || a.col - b.col);
  if (!open.length) return toast('Nothing open in ' + t.name, 'Every focus here is done or waiting on another.');
  const f = open[(open.findIndex(x => x.id === ui.sel) + 1) % open.length];
  goTo(t.id, f.id);
};

/* ---------- events: Open now list ---------- */

function listTarget(el) {
  const t = store.doc.trees.find(x => x.id === el.dataset.tree);
  return t ? { t, f: byId(t).get(el.dataset.focus) } : {};
}
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-act="open"]');
  if (!b) return;
  ui.tab = b.dataset.tree; saveUi();
  select(b.dataset.focus);
});
$('list').addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.task === undefined) return;
  const { t, f } = listTarget(el);
  if (f) toggleTask(t, f, +el.dataset.task);
});

/* ---------- events: sheet ---------- */

const sheet = $('sheet');
sheet.addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const t = tree(), f = focus(), a = b.dataset.act;
  if (a === 'close') return closeSheet();
  if (a === 'pick') return select(b.dataset.id);
  if (a === 'addFocus') return addFocus(null);
  if (a === 'tidy') return tidyTree(t);
  if (a === 'color') return mutate(() => { t.color = b.dataset.c; });
  if (a === 'delTree') {
    return ask('Delete this tree?', `<b>${esc(t.name)}</b> and its ${t.focuses.length} focuses will be removed. Undo can bring it back.`, 'Delete tree', () => {
      mutate(d => { d.trees = d.trees.filter(x => x.id !== t.id); });
      ui.tab = store.doc.trees[0].id; ui.sel = null; ui.panel = null; saveUi(); renderAll(); showTree();
    }, true);
  }
  if (!f) return;
  if (a === 'start') return startFocus(t, f);
  if (a === 'cancel') return cancelFocus(t, f);
  if (a === 'clearDue') return setDue(f, '');
  if (a === 'addChild') return addFocus(f);
  if (a === 'icon') return mutate(() => { f.icon = b.dataset.ic; });
  if (a === 'taskDel') return mutate(() => { f.tasks.splice(+b.dataset.i, 1); });
  if (a === 'taskUp') { const i = +b.dataset.i; if (i > 0) mutate(() => { [f.tasks[i - 1], f.tasks[i]] = [f.tasks[i], f.tasks[i - 1]]; }); return; }
  if (a === 'taskAdd') {
    const v = $('newTask').value.trim();
    if (!v) return;
    mutate(() => f.tasks.push({ text: v, done: false }));
    setTimeout(() => $('newTask')?.focus(), 0);
    return;
  }
  if (a === 'mv') { const [dx, dy] = b.dataset.d.split(',').map(Number); return setPos(t, f, f.col + dx, f.row + dy); }
  if (a === 'delFocus') {
    return ask('Delete this focus?', `<b>${esc(f.title)}</b> will be removed, along with its links. Undo can bring it back.`, 'Delete focus', () => {
      mutate(() => {
        t.focuses = t.focuses.filter(x => x !== f);
        t.focuses.forEach(x => { x.requires = x.requires.filter(id => id !== f.id); x.exclusiveWith = x.exclusiveWith.filter(id => id !== f.id); });
      });
      closeSheet();
    }, true);
  }
});

sheet.addEventListener('change', e => {
  const el = e.target, t = tree(), m = byId(t), f = focus();
  if (!f) return;
  if (el.dataset.task !== undefined) return toggleTask(t, f, +el.dataset.task);
  if (el.dataset.due !== undefined) return setDue(f, el.value);
  if (el.dataset.rep !== undefined) return mutate(() => { const k = f.tasks[+el.dataset.rep]; if (el.value) k.repeat = el.value; else { delete k.repeat; delete k.goal; } });
  if (el.dataset.goal !== undefined) return mutate(() => { const k = f.tasks[+el.dataset.goal], n = Math.min(GOAL_MAX, Math.round(+el.value)); if (n >= 2) k.goal = n; else delete k.goal; });
  if (el.dataset.req) { const id = el.dataset.req; if (el.checked && dependents(t, f.id).has(id)) { renderAll(); return; } return mutate(() => { f.requires = el.checked ? [...f.requires, id] : f.requires.filter(x => x !== id); }); }
  if (el.dataset.ex) {
    const o = m.get(el.dataset.ex);
    return mutate(() => {
      if (el.checked) { f.exclusiveWith.includes(o.id) || f.exclusiveWith.push(o.id); o.exclusiveWith.includes(f.id) || o.exclusiveWith.push(f.id); }
      else { f.exclusiveWith = f.exclusiveWith.filter(x => x !== o.id); o.exclusiveWith = o.exclusiveWith.filter(x => x !== f.id); }
    });
  }
  if (el.dataset.f === 'requireAny') return mutate(() => { f.requireAny = el.checked; });
  if (el.dataset.f === 'col') return setPos(t, f, parseInt(el.value) || 0, f.row);
  if (el.dataset.f === 'row') return setPos(t, f, f.col, parseInt(el.value) || 0);
});

// Typing: update the board live but leave the sheet alone so the cursor stays put.
sheet.addEventListener('input', e => {
  const el = e.target, t = tree(), f = focus();
  quiet = true;
  try {
    if (el.dataset.tf === 'name') mutate(() => { t.name = el.value; }, 'tn' + t.id);
    else if (f && ['title', 'description', 'reward'].includes(el.dataset.f)) mutate(() => { f[el.dataset.f] = el.value; }, 'f' + f.id + el.dataset.f);
    else if (f && el.dataset.tt !== undefined) mutate(() => { f.tasks[+el.dataset.tt].text = el.value; }, 'tt' + f.id + el.dataset.tt);
  } finally { quiet = false; }
});
sheet.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'newTask') { e.preventDefault(); sheet.querySelector('[data-act="taskAdd"]').click(); } });

// The sheet's handle: drag up to expand, down to shrink and then close. A tap or Enter toggles.
{
  let y0 = null, dragged = false;
  const isTall = () => sheet.classList.contains('tall');
  $('grab').addEventListener('pointerdown', e => { y0 = e.clientY; dragged = false; $('grab').setPointerCapture(e.pointerId); });
  $('grab').addEventListener('pointermove', e => { if (y0 === null) return; if (Math.abs(e.clientY - y0) > 8) dragged = true; sheet.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; });
  $('grab').addEventListener('pointerup', e => {
    if (y0 === null) return;
    const dy = e.clientY - y0;
    y0 = null; sheet.style.transform = '';
    if (dy > 80) { if (isTall()) setTall(false); else closeSheet(); }
    else if (dy < -40) setTall(true);
  });
  $('grab').addEventListener('pointercancel', () => { y0 = null; sheet.style.transform = ''; });
  $('grab').addEventListener('click', () => { if (!dragged) setTall(!isTall()); dragged = false; });
}

/* ---------- new tree: blank or from a template ---------- */

let templates = null; // data/templates.json, loaded the first time the dialog opens
async function newTreeUI() {
  try { templates ??= (await (await fetch('data/templates.json')).json()).trees; } catch { templates = null; }
  modal(templatePicker(templates || []));
  $('mbox').querySelector('.tpls').onclick = e => {
    const b = e.target.closest('[data-tpl]');
    if (!b) return;
    closeModal();
    const tpl = templates?.find(t => t.id === b.dataset.tpl);
    if (tpl) addTemplate(tpl); else addBlankTree();
  };
}

function showNewTree(id, panel) {
  rememberView();
  ui.tab = id; ui.sel = null; ui.panel = panel; ui.view = 'tree';
  saveUi(); renderAll(); showTree();
}

function addBlankTree() {
  const id = uid('t');
  mutate(d => d.trees.push({ id, name: 'New tree', color: PALETTE[d.trees.length % PALETTE.length], focuses: [] }));
  ui.edit = true;
  showNewTree(id, 'tree');
  openSheetHistory();
}

// A template is added as a new tree. If its id is taken (added twice), it gets a number: "Savings goal 2".
function addTemplate(tpl) {
  const t = normalize({ trees: [tpl] }).doc.trees[0];
  let n = 1;
  while (store.doc.trees.some(x => x.id === (n === 1 ? t.id : `${t.id}-${n}`))) n++;
  if (n > 1) { t.id = `${t.id}-${n}`; t.name = `${t.name} ${n}`; }
  mutate(d => d.trees.push(t));
  showNewTree(t.id, null);
  play('start');
  toast('Added: ' + t.name, 'Tap the top focus to begin. Edit changes anything in it.');
}

/* ---------- due dates and reminders ---------- */

async function setDue(f, value) {
  mutate(() => { if (value) f.due = value; else delete f.due; });
  if (value && native) await allowReminders();
}

// Android app only: one notification on each due date, at the hour picked in Settings. Websites can't notify reliably
// while closed, so there the due dates show in the app instead. Inexact alarms are enough for a
// morning reminder, and asking for exact ones would send people to a system settings screen.
const reminders = () => (native ? plugin('LocalNotifications') : null);
async function allowReminders() {
  const LN = reminders();
  if (!LN) return;
  try {
    let p = await LN.checkPermissions();
    if (p.display !== 'granted' && p.display !== 'denied') p = await LN.requestPermissions();
    if (p.display === 'granted') scheduleReminders();
    else if (!lsGet(LS.notifyHint)) {
      lsSet(LS.notifyHint, '1');
      toast('Reminders are off', 'To get a notification on the due date, allow notifications for Focus tree in Android settings.');
    }
  } catch (e) { console.warn('Reminders:', e); }
}

let reminderTimer;
function scheduleReminders() {
  if (!reminders()) return;
  clearTimeout(reminderTimer);
  reminderTimer = setTimeout(syncReminders, 1500);
}
// Notification ids are numbers, so each focus gets a stable one from its tree id and focus id.
const reminderId = key => { let h = 7; for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 2e9) + 1; };
async function syncReminders() {
  const LN = reminders();
  try {
    if ((await LN.checkPermissions()).display !== 'granted') return;
    const { notifications: pending } = await LN.getPending();
    if (pending.length) await LN.cancel({ notifications: pending.map(n => ({ id: n.id })) });
    const now = Date.now(), list = [];
    for (const t of store.doc.trees) for (const f of t.focuses) {
      if (!f.due || isDone(f)) continue;
      const [y, mo, d] = f.due.split('-').map(Number), at = new Date(y, mo - 1, d, PREFS.remindHour);
      if (at.getTime() <= now) continue;
      const left = f.tasks.filter(k => !taskDone(k)).length;
      list.push({ id: reminderId(t.id + '/' + f.id), title: 'Due today: ' + f.title, body: `${t.name}: ${left} ${left === 1 ? 'task' : 'tasks'} left`, schedule: { at, allowWhileIdle: true }, isExactNotification: false, extra: { tree: t.id, focus: f.id } });
    }
    list.sort((a, b) => a.schedule.at - b.schedule.at);
    if (list.length) await LN.schedule({ notifications: list.slice(0, 60) });
  } catch (e) { console.warn('Reminders:', e); }
}
// Tapping a reminder opens its focus.
function listenReminders() {
  reminders()?.addListener('localNotificationActionPerformed', ({ notification }) => {
    const { tree: tid, focus: fid } = notification?.extra || {};
    closeModal();
    goTo(tid, fid);
  });
}

/* ---------- search ---------- */

function searchUI() {
  modal('<h2>Search</h2><input type="search" id="q" placeholder="Focus, task or note" aria-label="Search all trees" enterkeyhint="search" autocomplete="off" spellcheck="false"><div id="qRes" class="results"></div><div class="acts"><button class="btn" data-m="close">Close</button></div>');
  const q = $('q'), res = $('qRes');
  const run = () => { res.innerHTML = searchResults(search(store.doc, q.value), q.value); };
  q.oninput = run;
  q.onkeydown = e => { if (e.key === 'Enter') res.querySelector('.hit')?.click(); };
  res.onclick = e => { const b = e.target.closest('.hit'); if (b) { closeModal(); goTo(b.dataset.tree, b.dataset.focus); } };
  run();
  q.focus();
}

/* ---------- repeating tasks ---------- */

// Daily and weekly tasks untick themselves when a new day or week starts. Checked on start, when
// the app comes back, and every few minutes while it is open (for midnight).
const tidyRepeats = () => { if (store.doc) adjust(d => resetRepeats(d)); };
setInterval(tidyRepeats, 5 * 60e3);

/* ---------- automatic weekly backup (Android app) ---------- */

// Once a week, if anything changed, a copy goes to Documents/Focus tree on the phone, where it
// survives clearing the app's data or uninstalling it. The newest 8 copies are kept.
const BACKUP_DIR = 'Focus tree';
async function autoBackup(now = false) {
  const FS = native ? plugin('Filesystem') : null;
  if (!FS || !store.doc || store.unread) return false; // never back up the stand-in trees
  const last = lsGet(LS.autoAt), changed = store.doc.savedAt;
  if (!now && !(changed && (!last || (changed > last && Date.now() - Date.parse(last) >= 7 * DAY)))) return false;
  try {
    // Android 10 and older need the storage permission for the shared Documents folder.
    const p = await FS.checkPermissions().catch(() => ({ publicStorage: 'granted' }));
    if (p.publicStorage !== 'granted') {
      if (!now) throw new Error('storage access is needed. Tap Back up now to allow it.');
      if ((await FS.requestPermissions()).publicStorage !== 'granted') throw new Error('storage access was not allowed.');
    }
    await FS.writeFile({ path: `${BACKUP_DIR}/${exportName('json')}`, data: exportText(), directory: 'DOCUMENTS', encoding: 'utf8', recursive: true });
    lsSet(LS.autoAt, new Date().toISOString());
    lsSet(LS.autoErr, '');
    try {
      const { files } = await FS.readdir({ path: BACKUP_DIR, directory: 'DOCUMENTS' });
      const old = files.map(f => (typeof f === 'string' ? f : f.name)).filter(n => /^focus-tree-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(0, -8);
      for (const n of old) await FS.deleteFile({ path: `${BACKUP_DIR}/${n}`, directory: 'DOCUMENTS' }).catch(() => {});
    } catch { /* keeping old copies is harmless */ }
    return true;
  } catch (e) {
    lsSet(LS.autoErr, e?.message || String(e));
    return false;
  }
}
function autoText() {
  const at = lsGet(LS.autoAt), err = lsGet(LS.autoErr);
  return 'Once a week, if anything changed, a copy is saved to Documents/Focus tree on this phone. It stays there even if the app is removed. '
    + (at ? `Last copy: ${new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.` : 'No copy yet.')
    + (err ? ` The last try failed: ${err}` : '');
}

/* ---------- menu: sound, backup, install, reset ---------- */

$('menu').addEventListener('click', e => {
  const a = e.target.closest('[data-menu]')?.dataset.menu;
  if (!a) return;
  toggleMenu(false);
  $('menuBtn').focus(); // where focus returns when a dialog closes
  if (a === 'newtree') newTreeUI();
  if (a === 'search') searchUI();
  if (a === 'stats') modal(statsView(stats(store.doc), docProgress(store.doc)));
  if (a === 'settings') settingsUI();
  if (a === 'guide') guideUI();
  if (a === 'about') aboutUI();
  if (a === 'transfer') transferUI();
  if (a === 'install' && installPrompt) { installPrompt.prompt(); installPrompt = null; }
});

/** One row of choices. key: 'music' or a key of CHOICES in prefs.js. */
const choices = (key, label, options, cur) => `<div class="stations" role="radiogroup" aria-label="${label}" data-pref="${key}">${options.map(([v, l]) => `<button role="radio" data-v="${v}" aria-checked="${v === cur}">${l}</button>`).join('')}</div>`;

function settingsUI() {
  const hours = [...CHOICES.remindHour].sort((a, b) => a[0] - b[0]);
  modal(`<h2>Settings</h2><p class="hint">These apply to this device only.</p>
<h3>Text size</h3>${choices('text', 'Text size', CHOICES.text, PREFS.text)}
<label class="sw"><input type="checkbox" id="sCalm" ${PREFS.calm ? 'checked' : ''}> Turn off animations</label>
<h3>Sound effects</h3>
<label class="sw"><input type="checkbox" id="sSfx" ${SND.sfx ? 'checked' : ''}> Play sound effects</label>
<label class="f"><span>Effects volume</span><input type="range" id="sVol" min="0" max="1" step="0.05" value="${SND.vol}"></label>
<div class="row"><button class="btn" id="sTest">Play the completion sound</button></div>
<h3>Music</h3>${choices('music', 'Music', Object.entries(STATIONS), SND.music)}
<label class="f"><span>Music volume</span><input type="range" id="sMvol" min="0" max="1" step="0.05" value="${SND.mvol}"></label>
${native ? `<h3>Due date notifications</h3><p class="hint">What time to notify you on the day a focus is due.</p>${choices('remindHour', 'Notification time', hours, PREFS.remindHour)}` : ''}
<h3>Remind me to export a backup</h3><p class="hint">Only when something changed since the last export.</p>${choices('backupDays', 'Backup reminder', CHOICES.backupDays, PREFS.backupDays)}
<h3>Start over</h3><p class="hint">Replaces every tree with the Getting started example.</p>
<div class="row"><button class="btn warn" id="sReset">Reset all trees</button></div>
<div class="acts"><button class="btn pri" data-m="close">Close</button></div>`);
  $('mbox').querySelectorAll('[data-pref]').forEach(group => group.onclick = e => {
    const b = e.target.closest('[data-v]'), key = group.dataset.pref;
    if (!b) return;
    if (key === 'music') setStation(b.dataset.v);
    else setPref(key, +b.dataset.v);
    if (key === 'backupDays') checkReminder();
    if (key === 'remindHour') scheduleReminders();
    group.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-checked', x === b));
  });
  $('sCalm').onchange = e => setPref('calm', e.target.checked);
  $('sMvol').oninput = e => setMusicVolume(+e.target.value);
  $('sSfx').onchange = e => { SND.sfx = e.target.checked; saveSound(); sndState(); };
  $('sVol').oninput = e => setVolume(+e.target.value);
  $('sTest').onclick = () => play('complete', true);
  $('sReset').onclick = resetUI;
}

function resetUI() {
  ask('Reset all trees?', 'Every tree is replaced by the Getting started example. Your progress is lost unless you undo or have a backup.', 'Reset all trees', async () => {
    const seed = await (await fetch('data/seed.json')).json();
    replaceDoc(seed);
    ui.tab = seed.trees[0].id; ui.sel = null; ui.panel = null; views.clear(); saveUi(); renderAll(); showTree();
  }, true);
}

const guideUI = () => modal(guideView(native));

function aboutUI() {
  const byArtist = {};
  for (const [name, artist] of Object.values(ICON_SOURCES)) (byArtist[artist] ??= []).push(name);
  modal(`<h2>About and credits</h2>
<p>Focus tree is a to-do list laid out like a strategy game's national focus tree. Your trees stay on this device; nothing is sent anywhere unless you export it.</p>
<h3>Icons</h3>
<p class="hint">From <a href="https://game-icons.net" target="_blank" rel="noopener">game-icons.net</a>, licensed under <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>. Artists: ${Object.keys(byArtist).map(esc).join(', ')}.</p>
<details class="chg"><summary>Which icon is by whom</summary><ul>${Object.entries(byArtist).map(([a, n]) => `<li><b>${esc(a)}</b>: ${n.map(esc).join(', ')}</li>`).join('')}<li><b>Lorc</b>: crossed-swords (marks exclusive paths)</li></ul></details>
<h3>Fonts</h3>
<p class="hint">Oswald by Vernon Adams and Barlow Semi Condensed by Jeremy Tribby, both under the SIL Open Font License.</p>
<h3>Sound and music</h3>
<p class="hint">Made by the app itself with Web Audio.</p>
<div class="acts"><button class="btn pri" data-m="close">Close</button></div>`);
}

/* ---------- import and export (plan milestones 3 and 4) ---------- */

// Running inside the Android app (Capacitor) rather than a browser.
const native = !!window.Capacitor?.isNativePlatform?.();
const plugin = name => window.Capacitor?.Plugins?.[name];
const LS = { guide: 'focustree-guide-offered', device: 'focustree-device', exported: 'focustree-exported', since: 'focustree-since', snooze: 'focustree-remind-snooze', notifyHint: 'focustree-notify-hint', autoAt: 'focustree-autobackup', autoErr: 'focustree-autobackup-error' };
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

const guessDevice = () => (native || /Android/i.test(navigator.userAgent) ? 'Android phone' : /iPhone|iPad/i.test(navigator.userAgent) ? 'iPhone' : 'Laptop');
const deviceName = () => lsGet(LS.device) || guessDevice();
const exportText = () => JSON.stringify({ ...store.doc, device: deviceName() }, null, 1);
// Named with the local date (toISOString would give the UTC date, a day off near midnight).
const exportName = ext => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `focus-tree-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.${ext}`; };
function markExported() { lsSet(LS.exported, new Date().toISOString()); $('reminder').hidden = true; }

async function shareFile() {
  const text = exportText();
  if (native) {
    // Android app: write the file to the cache folder, then open the system share sheet.
    const { uri } = await plugin('Filesystem').writeFile({ path: exportName('json'), data: text, directory: 'CACHE', encoding: 'utf8' });
    await plugin('Share').share({ title: 'Focus tree backup', files: [uri], dialogTitle: 'Send your focus tree' });
    return true;
  }
  // Browsers only share some file types, so try .json first, then .txt.
  for (const file of [new File([text], exportName('json'), { type: 'application/json' }), new File([text], exportName('txt'), { type: 'text/plain' })]) {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Focus tree backup' }); return true; }
  }
  return false;
}
function downloadFile() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' }));
  a.download = exportName('json');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function copyText(text, msgEl) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    $('ioText').value = text; $('ioText').select();
    msgEl.textContent = 'Copying was blocked. The text is in the box below: select all and copy it by hand.';
    return false;
  }
}

function transferUI(prefill = '') {
  const cur = tree();
  modal(`<h2>Import and export</h2>
<p class="hint">${esc(store.saved)}. Your trees live only on this device, so send a copy somewhere now and then.</p>
<h3>Export</h3>
<div class="row">${native || navigator.canShare ? '<button class="btn pri" id="ioShare">Share file</button>' : ''}${native ? '' : '<button class="btn" id="ioDown">Download file</button>'}<button class="btn" id="ioCopy">Copy as text</button></div>
<label class="f"><span>This device's name (shown when the file is imported elsewhere)</span><input type="text" id="ioDevice" value="${esc(deviceName())}"></label>
${native ? `<h3>Automatic backup</h3><p class="hint" id="ioAutoText">${esc(autoText())}</p><div class="row"><button class="btn" id="ioAuto">Back up now</button></div>` : ''}
<h3>Copy for AI</h3>
<p class="hint">Copies your trees with instructions that keep the file in order. Paste it into any AI chat, then copy the AI's answer and import it below.</p>
<label class="f"><span>What to copy</span><select id="ioScope"><option value="tree">This tree: ${esc(cur.name)}</option><option value="all">All trees</option></select></label>
<label class="f"><span>What to ask</span><select id="ioAsk">${AI_REQUESTS.map(r => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}</select></label>
<div class="row"><button class="btn" id="ioAi">Copy for AI</button></div>
<h3>Import</h3>
<p class="hint">Pick a file, or paste a file's text or an AI's answer. A backup from the old Life focus tree page works too. You'll see what changes before anything happens.</p>
<input type="file" id="ioFile" accept=".json,.txt,application/json,text/plain">
<textarea id="ioText" placeholder="Or paste here" spellcheck="false"></textarea>
<div id="ioMsg" class="hint" role="status"></div>
<div class="acts"><button class="btn pri" id="ioCheck">Check and preview</button><button class="btn" data-m="close">Close</button></div>`);
  $('ioText').value = prefill;
  const msg = $('ioMsg');
  $('ioDevice').onchange = e => lsSet(LS.device, e.target.value.trim() || guessDevice());
  if ($('ioShare')) $('ioShare').onclick = async () => {
    try { if (await shareFile()) { markExported(); msg.textContent = 'Shared.'; } else { downloadFile(); markExported(); msg.textContent = 'Sharing files is not available here, so the file was downloaded instead.'; } }
    catch (e) { if (e?.name !== 'AbortError' && !/cancel/i.test(e?.message || '')) msg.textContent = 'Sharing failed: ' + (e?.message || e); }
  };
  if ($('ioDown')) $('ioDown').onclick = () => { downloadFile(); markExported(); msg.textContent = 'Downloaded.'; };
  if ($('ioAuto')) $('ioAuto').onclick = async () => {
    const ok = await autoBackup(true);
    $('ioAutoText').textContent = autoText();
    msg.textContent = ok ? 'Saved a copy to Documents/Focus tree.' : 'The copy couldn\u2019t be saved.';
  };
  $('ioCopy').onclick = async () => { if (await copyText(exportText(), msg)) { markExported(); msg.textContent = 'Copied. Paste it somewhere safe, or into the app on your other device.'; } };
  $('ioAi').onclick = async () => {
    const ids = $('ioScope').value === 'tree' ? [tree().id] : null;
    const req = AI_REQUESTS.find(r => r.id === $('ioAsk').value) || AI_REQUESTS[0];
    if (!await copyText(aiPrompt(store.doc, ids, req.text), msg)) return;
    msg.textContent = req.id === 'own'
      ? 'Copied. Paste it into an AI chat and replace "WRITE WHAT YOU WANT CHANGED HERE" with your request.'
      : `Copied, asking to "${req.label.toLowerCase()}". Paste it into an AI chat, then import its answer below.`;
  };
  $('ioFile').onchange = async e => { const f = e.target.files[0]; if (f) { $('ioText').value = await f.text(); msg.textContent = `Loaded ${f.name}.`; } };
  $('ioCheck').onclick = () => {
    const text = $('ioText').value.trim();
    if (!text) { msg.textContent = 'Pick a file or paste something first.'; return; }
    const parsed = parseImport(text);
    if (!parsed.ok) { msg.textContent = parsed.error; return; }
    const { doc, errors, fixes } = normalize(parsed.value);
    if (errors.length) { msg.innerHTML = `<b>This file can't be imported:</b><ul>${errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`; return; }
    previewUI(doc, fixes, text);
  };
}

function previewUI(incoming, fixes, text) {
  const local = store.doc;
  const inIds = new Set(incoming.trees.map(t => t.id));
  const others = local.trees.filter(t => !inIds.has(t.id));
  // A fresh device's untouched example tree is offered for removal by default.
  let drop = others.length > 0 && others.every(isUntouchedExample);
  const render = () => {
    const opts = { dropMissing: drop };
    const merged = mergeDocs(local, incoming, opts), replaced = replaceDocs(local, incoming, opts);
    modal(importPreview({
      incoming, local, older: isOlder(incoming, local), fixes: [...fixes, ...merged.fixes],
      merge: diffDocs(local, merged.doc), replace: diffDocs(local, replaced.doc),
      others: others.map(t => t.name), drop, renamed: merged.renamed,
    }));
    if ($('impDrop')) $('impDrop').onchange = e => { drop = e.target.checked; render(); };
    $('impBack').onclick = () => transferUI(text);
    const apply = (result, label) => {
      closeModal();
      replaceDoc(result.doc);
      if (!store.doc.trees.some(t => t.id === ui.tab)) ui.tab = store.doc.trees[0].id;
      ui.sel = null; ui.panel = null; views.clear(); saveUi(); renderAll(); if (ui.view === 'tree') showTree();
      toast(label, 'Undo brings back what was here before.');
    };
    $('impMerge').onclick = () => apply(merged, 'Merged');
    $('impReplace').onclick = () => apply(replaced, 'Replaced');
  };
  render();
}

/* ---------- weekly backup reminder (plan: "Open questions and risks") ---------- */

const DAY = 864e5;
function checkReminder() {
  const now = Date.now();
  if (!lsGet(LS.since)) lsSet(LS.since, new Date(now).toISOString());
  const changed = store.doc.savedAt, exported = lsGet(LS.exported);
  const lastSafe = Date.parse(exported || lsGet(LS.since));
  const due = PREFS.backupDays && changed && (!exported || exported < changed) && now - lastSafe > PREFS.backupDays * DAY && now > Number(lsGet(LS.snooze) || 0);
  $('reminder').hidden = !due;
  if (due) $('reminderText').textContent = exported ? `No backup for over ${PREFS.backupDays === 7 ? 'a week' : PREFS.backupDays + ' days'}.` : 'You haven\'t backed up your trees yet.';
}
$('reminder').addEventListener('click', e => {
  if (e.target.id === 'remindNow') transferUI();
  if (e.target.id === 'remindLater') { lsSet(LS.snooze, String(Date.now() + 3 * DAY)); $('reminder').hidden = true; }
});

$('modal').addEventListener('click', e => { if (e.target === $('modal') || e.target.closest('[data-m="close"]')) closeModal(); });

/* ---------- global keys, sounds, install, resize ---------- */

// Closes whatever is on top: a dialog, the menu, then the sheet. False when nothing was open.
function closeTop() {
  if ($('modal').classList.contains('on')) closeModal();
  else if (!$('menu').hidden) toggleMenu(false);
  else if (ui.sel || ui.panel) closeSheet();
  else return false;
  return true;
}
// Android app: the back button closes what's open, and only then leaves the app.
if (native) plugin('App')?.addListener('backButton', () => {
  if (!closeTop()) plugin('App').minimizeApp().catch(() => plugin('App').exitApp());
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeTop(); return; }
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if (e.key === '?' && !typing && !$('modal').classList.contains('on')) { e.preventDefault(); guideUI(); return; }
  if ((e.key === '/' && !typing && !$('modal').classList.contains('on')) || ((e.ctrlKey || e.metaKey) && e.key === 'k')) { e.preventDefault(); searchUI(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); $('undoBtn').click(); }
});
document.addEventListener('click', e => { if (e.target.closest('.btn,.ib,.icons button,.mini,.trow button,.swatches button')) play('click'); });

addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
wide.addEventListener('change', () => renderAll());
addEventListener('resize', () => pz?.apply());

/* ---------- boot ---------- */

async function boot() {
  applyPrefs();
  pz = panZoom($('viewport'), $('board'), {
    onTap: select,
    onTapEmpty: () => { if (ui.sel || ui.panel) closeSheet(); },
    onMove: moveFocus,
    isEdit: () => ui.edit,
  });
  subscribe(kind => { if (kind === 'saved') renderSaved(); else if (store.doc) { renderAll(); scheduleReminders(); } });
  await load();
  if (!store.doc.trees.some(t => t.id === ui.tab)) ui.tab = store.doc.trees[0].id;
  tidyRepeats();
  renderAll();
  if (ui.view === 'tree') showTree();
  checkReminder();
  if (store.notice) toast(store.notice.head, store.notice.body, { label: 'OK', run() {} });
  else if (!lsGet(LS.guide)) {
    lsSet(LS.guide, '1');
    if (store.doc.trees.every(isUntouchedExample)) toast('New here?', 'The guide explains the medals, lines and tasks.', { label: 'Open guide', run: guideUI });
  }
  initMusic();
  listenReminders();
  scheduleReminders();
  // Due labels count days, so refresh them when the app comes back after a while.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !quiet) { tidyRepeats(); renderAll(); autoBackup(); } });
  autoBackup();
  // The Android app ships its files inside the APK, so it needs no service worker.
  if (!native && 'serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot().catch(err => {
  document.body.insertAdjacentHTML('beforeend', `<p class="fatal">The app could not start: ${esc(err.message)}</p>`);
  console.error(err);
});
