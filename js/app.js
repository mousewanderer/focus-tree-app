// Wires the UI: header, tree tabs, tree view, Open now list, bottom sheet, menu and modals.
// State lives in store.js; every change goes through mutate() and the subscriber re-renders.

import { store, load, mutate, adjust, replaceDoc, undo, subscribe } from './store.js';
import { renderBoard, panZoom, boardSize } from './board.js';
import { byId, status, isDone, progress, docProgress, openNow, wouldClose, unlockedBy, stats, resetRepeats, search, dependents, goalCount, tidyLayout, progressCount, clearProgress, todayList, setToday, tidyToday, quests, xp, levelOf, TODAY_MAX } from './logic.js';
import { normalize, newFocus, PALETTE, GOAL_MAX } from './format.js';
import { detail, overview, openList, todayView, todayPicker, editTree, editFocus, statsView, templatePicker, searchResults, esc } from './views.js';
import { isUntouchedExample } from './sync.js';
import { SND, play, saveSound, setVolume, setMusicVolume } from './sound.js';
import { STATIONS, setStation, initMusic } from './music.js';
import { ICON_SOURCES } from './icons.js';
import { PREFS, CHOICES, setPref, applyPrefs } from './prefs.js';
import { guideView } from './guide.js';
import { $, modal, closeModal, closeAsk, ask, toast } from './dialogs.js';
import { native, plugin, LS, lsGet, lsSet } from './device.js';
import { allowReminders, scheduleReminders, listenReminders, scheduleWidget, listenWidget, listenTicks, collectTicks, pinWidget, autoBackup } from './android.js';
import { transferUI, checkReminder, initTransfer } from './transfer.js';
import { initTimer, startTimer } from './timer.js';
import { initHelper, showHelper, helperOpen, closeHelper, dailyTip, connectUI, aiOn, reviewUI } from './helper-ui.js';

const wide = matchMedia('(min-width: 900px)');
const UI_KEY = 'focustree-ui';

// sel: selected focus id in the current tree. panel: 'tree' when the tree settings are open (edit mode).
const ui = { tab: null, view: 'tree', sel: null, panel: null, edit: false };
try { const s = JSON.parse(localStorage.getItem(UI_KEY) || '{}'); ui.tab = s.tab ?? null; ui.view = ['list', 'today'].includes(s.view) ? s.view : 'tree'; } catch { /* defaults */ }
const saveUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify({ tab: ui.tab, view: ui.view })); } catch { /* ignore */ } };

const views = new Map(); // tree id -> pan/zoom, kept while the app is open
let pz, quiet = false, installPrompt = null, sheetKey = '';

const tree = () => store.doc.trees.find(t => t.id === ui.tab) || store.doc.trees[0];
const focus = () => (ui.sel ? byId(tree()).get(ui.sel) || null : null);
const uid = p => p + Math.random().toString(36).slice(2, 8);

/* ---------- render ---------- */

function renderHeader() {
  const { done, total } = docProgress(store.doc);
  $('ovText').textContent = `Level ${levelOf(xp(store.doc.trees)).level} \u00b7 ${done} of ${total} focuses`;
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
  const picked = todayList(store.doc).open.length;
  $('todayCount').textContent = picked; $('todayCount').hidden = !picked;
  $('listView').setAttribute('aria-label', ui.view === 'today' ? 'Today' : 'Open now');
  if (isTree) renderBoard($('board'), tree(), { sel: ui.sel, edit: ui.edit });
  else $('list').innerHTML = ui.view === 'today' ? todayView(store.doc, questSkip) : openList(store.doc);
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
  // A task being typed stays in its box while the same focus is redrawn.
  const key = tree().id + '/' + ui.sel, typed = sheetKey === key && $('newTask')?.value, had = typed && document.activeElement === $('newTask');
  sheetKey = key;
  $('sheetBody').innerHTML = html;
  if (typed && $('newTask')) { $('newTask').value = typed; if (had) $('newTask').focus({ preventScroll: true }); }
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
  if (v !== 'tree') { ui.edit = false; $('listView').scrollTop = 0; }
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

/* ---------- menu ---------- */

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
  if (closes.length) ask('Commit to this path?', `Starting <b>${esc(f.title)}</b> closes: ${closes.map(esc).join(', ')}. Only the undo arrow takes this back.`, 'Start focus', go);
  else go();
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
  const had = levelOf(xp(store.doc.trees));
  // A tick records when it happened (doneAt), for the stats screen and completion dates.
  const flip = () => { const k = f.tasks[i]; k.done = !k.done; if (k.done) k.doneAt = new Date().toISOString(); else delete k.doneAt; };
  const after = () => {
    const now = levelOf(xp(store.doc.trees)), up = now.level > had.level ? `Level ${now.level} reached!` : '';
    if (!isDone(f)) {
      const k = f.tasks[i], n = k.goal && k.done ? goalCount(k) : 0;
      play(k.done ? 'tick' : 'untick');
      if (n) toast(n >= k.goal ? 'Goal reached: ' + k.text : `${n} of ${k.goal} ${k.repeat === 'daily' ? 'days' : 'weeks'}`, [up, n >= k.goal ? '' : k.text].filter(Boolean).join(' '));
      else if (up) { play('start'); toast(up, `${now.total} XP so far. ${now.need - now.into} more to level ${now.level + 1}.`); }
      return;
    }
    play('complete');
    stamp(f.id);
    const un = unlockedBy(t, f, before).map(x => x.title);
    toast('Focus completed: ' + f.title, [`+${now.total - had.total} XP.`, up, un.length ? 'Unlocked: ' + un.join(', ') : ''].filter(Boolean).join(' '));
  };
  // Ticking a task on an available focus starts it (with the confirm step if it closes a path).
  if (st === 'avail') { startFocus(t, f, () => { flip(); setTimeout(after, 0); }); renderAll(); return; }
  mutate(flip);
  after();
}

/* ---------- the Today list ---------- */

const FULL = `Today holds ${TODAY_MAX} tasks`;
/** Puts a task on today's list or takes it off. False when the list is full. */
function toggleToday(f, i, on = !f.tasks[i].today) {
  if (on && todayList(store.doc).open.length >= TODAY_MAX) return false;
  mutate(() => setToday(f.tasks[i], on));
  play(on ? 'tick' : 'untick');
  return true;
}
const sunTap = (f, i) => { if (f?.tasks[i] && !toggleToday(f, i)) toast(FULL, 'Finish one or take one off first.'); };

// Quests swapped away, as "tree id/focus id": forgotten when the app closes.
const questSkip = new Set();
function takeQuests() {
  const list = quests(store.doc, new Date(), questSkip);
  if (!list.length) return;
  mutate(() => list.forEach(q => setToday(q.task, true)));
  play('start');
  toast(list.length === 1 ? 'Quest taken' : `${list.length} quests taken`, 'They are on today\u2019s list. Tick them off one by one.');
}
function swapQuest({ tree: treeId, focus: focusId }) {
  questSkip.add(treeId + '/' + focusId);
  const max = Math.min(3, TODAY_MAX - todayList(store.doc).open.length);
  // Nothing left to offer instead: start again with all of them, except the one just swapped.
  if (quests(store.doc, new Date(), questSkip).length < max) { questSkip.clear(); questSkip.add(treeId + '/' + focusId); }
  renderAll();
  play('tick');
  $('list').querySelector('[data-act="swapQuest"]')?.focus({ preventScroll: true });
}

function pickTodayUI() {
  modal(todayPicker(store.doc));
  const count = full => { $('pickMsg').textContent = `${todayList(store.doc).open.length} of ${TODAY_MAX} picked.${full ? ' Take one off to add another.' : ''}`; };
  count();
  $('mbox').onchange = e => {
    const el = e.target;
    if (el.dataset.pick === undefined) return;
    const { f } = listTarget(el), i = +el.dataset.pick;
    const ok = f?.tasks[i] && toggleToday(f, i, el.checked);
    if (!ok) el.checked = false;
    count(!ok);
  };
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
  const last = store.undo.at(-1);
  toast('Layout tidied', '', { label: 'Undo', run: () => { if (store.undo.at(-1) === last && undo()) pz.fit(); else toast('Not undone', 'Something else changed since. Use the undo arrow at the top.'); } });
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
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'pickToday') return pickTodayUI();
  if (b.dataset.act === 'takeQuests') return takeQuests();
  if (b.dataset.act === 'swapQuest') return swapQuest(b.dataset);
  if (b.dataset.act === 'today') return sunTap(listTarget(b).f, +b.dataset.i);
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
  if (a === 'today') return sunTap(f, +b.dataset.i);
  if (a === 'addFocus') return addFocus(null);
  if (a === 'tidy') return tidyTree(t);
  if (a === 'clear') return clearUI();
  if (a === 'color') return mutate(() => { t.color = b.dataset.c; });
  if (a === 'delTree') {
    return ask('Delete this tree?', `<b>${esc(t.name)}</b> and its ${t.focuses.length} focuses will be removed. Undo can bring it back.`, 'Delete tree', () => {
      mutate(d => { d.trees = d.trees.filter(x => x.id !== t.id); });
      ui.tab = store.doc.trees[0].id; ui.sel = null; ui.panel = null; saveUi(); renderAll(); showTree();
    }, true);
  }
  if (!f) return;
  if (a === 'start') return startFocus(t, f);
  if (a === 'timer') {
    const go = () => startTimer(t, f, +b.dataset.min);
    // Like a tick, the timer starts an available focus, with the confirm step if that closes a path.
    return status(f, byId(t)) === 'avail' ? startFocus(t, f, () => setTimeout(go, 0)) : go();
  }
  if (a === 'clearDue') return setDue(f, '');
  if (a === 'addChild') return addFocus(f);
  if (a === 'icon') return mutate(() => { f.icon = b.dataset.ic; });
  if (a === 'taskDel') return mutate(() => { f.tasks.splice(+b.dataset.i, 1); });
  if (a === 'taskUp') { const i = +b.dataset.i; if (i > 0) mutate(() => { [f.tasks[i - 1], f.tasks[i]] = [f.tasks[i], f.tasks[i - 1]]; }); return; }
  if (a === 'taskAdd') {
    const v = $('newTask').value.trim();
    if (!v) return;
    $('newTask').value = '';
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

// Typing a date with the keyboard sends a change after every digit, so 2027 passes through the years 2, 20
// and 202. Those are ignored, and the sheet isn't redrawn until the box is left, or the typing would be cut off.
let dateKeys = false;
const isDate = el => el.type === 'date';
sheet.addEventListener('keydown', e => { if (isDate(e.target) && !['Tab', 'Shift', 'Escape'].includes(e.key)) dateKeys = true; });
sheet.addEventListener('focusout', e => {
  if (!dateKeys || !isDate(e.target)) return;
  dateKeys = false;
  setTimeout(() => { if (!sheet.contains(document.activeElement)) renderSheet(); }, 250); // after the tap that left the box
});
function dateChange(el, set) {
  if (el.value && el.value < '1900') return;
  quiet = dateKeys;
  try { set(el.value); } finally { quiet = false; }
}

sheet.addEventListener('change', e => {
  const el = e.target, t = tree(), m = byId(t), f = focus();
  if (!f) return;
  if (el.dataset.task !== undefined) return toggleTask(t, f, +el.dataset.task);
  if (el.dataset.due !== undefined) return dateChange(el, v => setDue(f, v));
  if (el.dataset.rep !== undefined) return mutate(() => { const k = f.tasks[+el.dataset.rep]; if (el.value) { k.repeat = el.value; delete k.due; } else { delete k.repeat; delete k.goal; } });
  if (el.dataset.tdue !== undefined) {
    return dateChange(el, v => {
      mutate(() => { const k = f.tasks[+el.dataset.tdue]; if (v) k.due = v; else delete k.due; });
      if (v) allowReminders();
    });
  }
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

// Drag a task by its handle to reorder it. The rows it passes move around it (moving the dragged row
// itself in the page would end the drag); dropping saves the new order as one change.
sheet.addEventListener('pointerdown', e => {
  const grip = e.target.closest('[data-grip]'), f = focus();
  if (!grip || !f || e.button > 0) return;
  e.preventDefault();
  const row = grip.closest('.trow'), rows = () => [...sheet.querySelectorAll('.trow.task')], from = rows().indexOf(row), body = $('sheetBody');
  let y = e.clientY, timer = 0;
  const settle = () => {
    for (let p; (p = row.previousElementSibling)?.matches('.trow.task') && y < p.getBoundingClientRect().top + p.offsetHeight / 2;) row.after(p);
    for (let n; (n = row.nextElementSibling)?.matches('.trow.task') && y > n.getBoundingClientRect().bottom - n.offsetHeight / 2;) row.before(n);
  };
  const move = ev => { if (ev.pointerId === e.pointerId) { y = ev.clientY; settle(); } };
  const stop = ev => {
    if (ev.pointerId !== e.pointerId) return;
    clearInterval(timer);
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', stop); grip.removeEventListener('pointercancel', stop);
    row.classList.remove('dragging');
    const to = rows().indexOf(row);
    if (ev.type === 'pointerup' && to >= 0 && to !== from && focus() === f) mutate(() => f.tasks.splice(to, 0, ...f.tasks.splice(from, 1)));
    else renderAll();
  };
  grip.setPointerCapture(e.pointerId);
  row.classList.add('dragging');
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', stop); grip.addEventListener('pointercancel', stop);
  // Near the top or bottom edge the sheet scrolls, so a task can go further than the screen shows.
  timer = setInterval(() => {
    const r = body.getBoundingClientRect(), by = y < r.top + 40 ? -8 : y > r.bottom - 40 ? 8 : 0;
    if (by) { body.scrollTop += by; settle(); }
  }, 16);
});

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

/* ---------- due dates and search ---------- */

async function setDue(f, value) {
  mutate(() => { if (value) f.due = value; else delete f.due; });
  if (value && native) await allowReminders();
}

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
const tidyRepeats = () => { if (store.doc) adjust(d => tidyToday(d) + resetRepeats(d)); };
setInterval(tidyRepeats, 5 * 60e3);

// Ticks made on the home-screen widget have just been added. The undo arrow reverses them together.
function widgetTicks({ applied, completed, missed }) {
  tidyRepeats(); // one made yesterday on a daily task belongs in its history
  if (completed.length) { if (!document.hidden) play('complete'); toast('Focus completed: ' + completed.join(', '), 'Ticked on the widget.'); }
  else if (applied) toast(applied === 1 ? '1 task ticked on the widget' : applied + ' tasks ticked on the widget', '');
  if (missed.length) toast('Not ticked: ' + missed.join(', '), 'The task or its focus has changed since the widget showed it.');
}

/* ---------- menu: sound, backup, install, reset ---------- */

$('menu').addEventListener('click', e => {
  const a = e.target.closest('[data-menu]')?.dataset.menu;
  if (!a) return;
  toggleMenu(false);
  $('menuBtn').focus(); // where focus returns when a dialog closes
  if (a === 'newtree') newTreeUI();
  if (a === 'search') searchUI();
  if (a === 'review') reviewUI();
  if (a === 'stats') statsUI();
  if (a === 'clear') clearUI();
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
<h3>Helper</h3>
<label class="sw"><input type="checkbox" id="sHelper" ${PREFS.helper ? 'checked' : ''}> Show Sarge on the tree</label>
<div class="row"><button class="btn" id="sAi">${aiOn() ? 'Sarge\u2019s AI: connected' : 'Give Sarge a real AI (free)'}</button></div>
<h3>Sound effects</h3>
<label class="sw"><input type="checkbox" id="sSfx" ${SND.sfx ? 'checked' : ''}> Play sound effects</label>
<label class="f"><span>Effects volume</span><input type="range" id="sVol" min="0" max="1" step="0.05" value="${SND.vol}"></label>
<div class="row"><button class="btn" id="sTest">Play the completion sound</button></div>
<h3>Music</h3>${choices('music', 'Music', Object.entries(STATIONS), SND.music)}
<label class="f"><span>Music volume</span><input type="range" id="sMvol" min="0" max="1" step="0.05" value="${SND.mvol}"></label>
${native ? `<h3>Home-screen widget</h3><p class="hint" id="sWidgetText" role="status">Shows your next open focus and its next task.</p><div class="row"><button class="btn" id="sWidget">Add to home screen</button></div>
<h3>Due date notifications</h3><p class="hint">What time to notify you on the day a focus is due.</p>${choices('remindHour', 'Notification time', hours, PREFS.remindHour)}` : ''}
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
  $('sHelper').onchange = e => { setPref('helper', e.target.checked); showHelper(); };
  $('sAi').onclick = connectUI;
  $('sCalm').onchange = e => setPref('calm', e.target.checked);
  $('sMvol').oninput = e => setMusicVolume(+e.target.value);
  $('sSfx').onchange = e => { SND.sfx = e.target.checked; saveSound(); sndState(); };
  $('sVol').oninput = e => setVolume(+e.target.value);
  $('sTest').onclick = () => play('complete', true);
  if ($('sWidget')) $('sWidget').onclick = async () => { if (!await pinWidget()) $('sWidgetText').textContent = 'Your home screen can\u2019t add it from here. Press and hold an empty spot on it, choose Widgets, then Focus tree.'; };
  $('sReset').onclick = resetUI;
}

// Unticks and un-starts everything in one tree or all of them. The focuses themselves stay.
function clearUI() {
  const t = tree(), all = store.doc.trees, say = c => `${c.started} started, ${c.ticked} ticked`;
  const one = progressCount([t]), every = progressCount(all), any = c => c.started || c.ticked;
  if (!any(every)) return toast('Nothing to clear', 'No focus is started and no task is ticked.');
  modal(`<h2>Clear progress</h2><p>Every task is unticked and every focus goes back to not started, so closed paths open again. Your focuses, tasks, links and due dates stay.</p>
<p class="hint">Completion dates, streaks, goal counts, XP and timer minutes are cleared too. The undo arrow brings everything back until you close the app.</p>
<div class="acts">${any(one) ? `<button class="btn warn" id="clrOne">${esc(t.name)} (${say(one)})</button>` : ''}${all.length > 1 || !any(one) ? `<button class="btn warn" id="clrAll">All trees (${say(every)})</button>` : ''}<button class="btn" data-m="close">Cancel</button></div>`);
  $('mbox').querySelector('.acts [data-m=close]').focus();
  const go = pick => { closeModal(); mutate(d => clearProgress(pick(d))); toast('Progress cleared', 'The undo arrow brings it back.'); };
  if ($('clrOne')) $('clrOne').onclick = () => go(d => d.trees.filter(x => x.id === t.id));
  if ($('clrAll')) $('clrAll').onclick = () => go(d => d.trees);
}

function resetUI() {
  ask('Reset all trees?', 'Every tree is replaced by the Getting started example. Your progress is lost unless you undo or have a backup.', 'Reset all trees', async () => {
    const seed = await (await fetch('data/seed.json')).json();
    replaceDoc(seed);
    ui.tab = seed.trees[0].id; ui.sel = null; ui.panel = null; views.clear(); saveUi(); renderAll(); showTree();
  }, true);
}

const statsUI = () => modal(statsView(stats(store.doc), docProgress(store.doc), store.doc.trees));
const guideUI = () => modal(guideView(native));

function aboutUI() {
  const byArtist = {};
  for (const [name, artist] of Object.values(ICON_SOURCES)) (byArtist[artist] ??= []).push(name);
  modal(`<h2>About and credits</h2>
<p>Focus tree is a to-do list laid out like a strategy game's national focus tree. Your trees stay on this device; nothing is sent anywhere unless you export it or connect Sarge to an AI.</p>
<h3>Icons</h3>
<p class="hint">From <a href="https://game-icons.net" target="_blank" rel="noopener">game-icons.net</a>, licensed under <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>. Artists: ${Object.keys(byArtist).map(esc).join(', ')}.</p>
<details class="chg"><summary>Which icon is by whom</summary><ul>${Object.entries(byArtist).map(([a, n]) => `<li><b>${esc(a)}</b>: ${n.map(esc).join(', ')}</li>`).join('')}<li><b>Lorc</b>: crossed-swords (marks exclusive paths)</li></ul></details>
<h3>Fonts</h3>
<p class="hint">Oswald by Vernon Adams and Barlow Semi Condensed by Jeremy Tribby, both under the SIL Open Font License.</p>
<h3>Sound and music</h3>
<p class="hint">Made by the app itself with Web Audio.</p>
<div class="acts"><button class="btn pri" data-m="close">Close</button></div>`);
}

/* ---------- global keys, sounds, install, resize ---------- */

// Closes whatever is on top: a dialog, the menu, then the sheet. False when nothing was open.
function closeTop() {
  if ($('modal').classList.contains('on')) closeModal();
  else if (!$('menu').hidden) toggleMenu(false);
  else if (helperOpen()) closeHelper();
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
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !$('modal').classList.contains('on') && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); $('undoBtn').click(); }
});
document.addEventListener('click', e => { if (e.target.closest('.btn,.ib,.icons button,.mini,.trow button,.swatches button')) play('click'); });

addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
wide.addEventListener('change', () => renderAll());
addEventListener('resize', () => pz?.apply());

/* ---------- boot ---------- */

async function boot() {
  applyPrefs();
  initTransfer({ tree, onReplaced() {
    if (!store.doc.trees.some(t => t.id === ui.tab)) ui.tab = store.doc.trees[0].id;
    ui.sel = null; ui.panel = null; views.clear(); saveUi(); renderAll(); if (ui.view === 'tree') showTree();
  } });
  pz = panZoom($('viewport'), $('board'), {
    onTap: select,
    onTapEmpty: () => { if (ui.sel || ui.panel) closeSheet(); },
    onMove: moveFocus,
    isEdit: () => ui.edit,
  });
  subscribe(kind => { if (kind === 'saved') renderSaved(); else if (store.doc) { if (kind === 'reload') closeAsk(); renderAll(); scheduleReminders(); scheduleWidget(); } });
  await load();
  if (!store.doc.trees.some(t => t.id === ui.tab)) ui.tab = store.doc.trees[0].id;
  tidyRepeats();
  renderAll();
  if (ui.view === 'tree') showTree();
  checkReminder();
  initHelper({
    selected: () => ({ tree: tree(), focus: focus() }), goTo, guide: guideUI, stats: statsUI, transfer: transferUI,
    today() { switchView('today'); if (!todayList(store.doc).open.length) pickTodayUI(); },
    showTree() { closeSheet(); if (ui.view !== 'tree') switchView('tree'); },
    addTree(id) { ui.edit = false; showNewTree(id, null); play('start'); },
  });
  dailyTip();
  if (store.notice) toast(store.notice.head, store.notice.body, { label: 'OK', run() {} });
  else if (!lsGet(LS.guide)) {
    lsSet(LS.guide, '1');
    if (store.doc.trees.every(isUntouchedExample)) toast('New here?', 'The guide explains the medals, lines and tasks.', { label: 'Open guide', run: guideUI });
  }
  initTimer({ goTo(treeId, focusId) { closeModal(); goTo(treeId, focusId); } });
  initMusic();
  const openFrom = (treeId, focusId) => { closeModal(); goTo(treeId, focusId); };
  listenReminders(openFrom);
  listenWidget(openFrom);
  listenTicks(widgetTicks);
  collectTicks(widgetTicks);
  scheduleReminders();
  // Due labels count days, so refresh them when the app comes back after a while.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !quiet) { tidyRepeats(); renderAll(); autoBackup(); collectTicks(widgetTicks); } });
  autoBackup();
  // The Android app ships its files inside the APK, so it needs no service worker.
  if (!native && 'serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot().catch(err => {
  document.body.insertAdjacentHTML('beforeend', `<p class="fatal">The app could not start: ${esc(err.message)}</p>`);
  console.error(err);
});
