// Wires the UI: header, tree tabs, tree view, Open now list, bottom sheet, menu and modals.
// State lives in store.js; every change goes through mutate() and the subscriber re-renders.

import { store, load, mutate, replaceDoc, undo, subscribe } from './store.js';
import { renderBoard, panZoom, boardSize } from './board.js';
import { byId, status, isDone, progress, docProgress, openNow, wouldClose, unlockedBy } from './logic.js';
import { normalize, parseJson, newFocus, PALETTE } from './format.js';
import { detail, overview, openList, editTree, editFocus, esc } from './views.js';
import { SND, play, saveSound, setVolume } from './sound.js';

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
    return `<button class="tab" role="tab" data-tab="${esc(t.id)}" aria-selected="${t === cur}">${esc(t.name)}<small>${p.done}/${p.total}</small></button>`;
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
  $('main').classList.toggle('with-sheet', !!html);
  pz.setInset(html && !wide.matches ? sheet.offsetHeight : 0);
  pz.apply();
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

/* ---------- modal, toast, menu ---------- */

function modal(html) { $('mbox').innerHTML = html; $('modal').classList.add('on'); $('mbox').querySelector('button')?.focus(); }
function closeModal() { $('modal').classList.remove('on'); }
function ask(title, body, okLabel, ok) {
  modal(`<h2>${esc(title)}</h2><p>${body}</p><div class="acts"><button class="btn pri" id="mOk">${esc(okLabel)}</button><button class="btn" data-m="close">Cancel</button></div>`);
  $('mOk').onclick = () => { closeModal(); ok(); };
}
let toastTimer;
function toast(head, body) {
  $('toast').innerHTML = `<b>${esc(head)}</b>${esc(body)}`;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4200);
}
function toggleMenu(open = $('menu').hidden) {
  $('menu').hidden = !open;
  $('menuBtn').setAttribute('aria-expanded', open);
  $('installItem').hidden = !installPrompt;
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

function toggleTask(t, f, i) {
  const st = status(f, byId(t));
  if (st === 'locked' || st === 'closed' || !f.tasks[i]) { renderAll(); return; }
  const before = new Set(t.focuses.filter(isDone).map(x => x.id));
  const flip = () => { f.tasks[i].done = !f.tasks[i].done; };
  const after = () => {
    if (!isDone(f)) { play(f.tasks[i].done ? 'tick' : 'untick'); return; }
    play('complete');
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

function setPos(t, f, col, row) {
  col = Math.max(0, Math.min(40, col)); row = Math.max(0, Math.min(40, row));
  if (t.focuses.some(o => o !== f && o.col === col && o.row === row)) { renderAll(); return; }
  mutate(() => { f.col = col; f.row = row; });
}

/* ---------- events: header, tabs, views ---------- */

$('undoBtn').onclick = () => { if (undo() && ui.sel && !focus()) ui.sel = null; };
$('editBtn').onclick = () => {
  ui.edit = !ui.edit; ui.panel = null;
  if (ui.edit && ui.view !== 'tree') { switchView('tree'); ui.edit = true; }
  renderAll();
};
$('menuBtn').onclick = e => { e.stopPropagation(); toggleMenu(); };
document.addEventListener('click', e => { if (!$('menu').hidden && !e.target.closest('#menu')) toggleMenu(false); });

$('tabs').addEventListener('click', e => {
  if (e.target.closest('[data-act="addTree"]')) {
    const id = uid('t');
    mutate(d => d.trees.push({ id, name: 'New tree', color: PALETTE[d.trees.length % PALETTE.length], focuses: [] }));
    rememberView();
    ui.tab = id; ui.sel = null; ui.panel = 'tree';
    saveUi(); renderAll(); showTree(); openSheetHistory();
    return;
  }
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
  if (a === 'color') return mutate(() => { t.color = b.dataset.c; });
  if (a === 'delTree') {
    return ask('Delete this tree?', `<b>${esc(t.name)}</b> and its ${t.focuses.length} focuses will be removed. Undo can bring it back.`, 'Delete tree', () => {
      mutate(d => { d.trees = d.trees.filter(x => x.id !== t.id); });
      ui.tab = store.doc.trees[0].id; ui.sel = null; ui.panel = null; saveUi(); renderAll(); showTree();
    });
  }
  if (!f) return;
  if (a === 'start') return startFocus(t, f);
  if (a === 'cancel') return mutate(() => { f.started = false; });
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
    });
  }
});

sheet.addEventListener('change', e => {
  const el = e.target, t = tree(), m = byId(t), f = focus();
  if (!f) return;
  if (el.dataset.task !== undefined) return toggleTask(t, f, +el.dataset.task);
  if (el.dataset.req) { const id = el.dataset.req; return mutate(() => { f.requires = el.checked ? [...f.requires, id] : f.requires.filter(x => x !== id); }); }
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

// Drag the sheet's handle down to close it.
{
  let y0 = null;
  $('grab').addEventListener('pointerdown', e => { y0 = e.clientY; $('grab').setPointerCapture(e.pointerId); });
  $('grab').addEventListener('pointermove', e => { if (y0 !== null) sheet.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; });
  $('grab').addEventListener('pointerup', e => {
    if (y0 === null) return;
    const dy = e.clientY - y0;
    y0 = null; sheet.style.transform = '';
    if (dy > 80) closeSheet();
  });
}

/* ---------- menu: sound, backup, install, reset ---------- */

$('menu').addEventListener('click', e => {
  const a = e.target.closest('[data-menu]')?.dataset.menu;
  if (!a) return;
  toggleMenu(false);
  if (a === 'sound') soundUI();
  if (a === 'backup') backupUI();
  if (a === 'install' && installPrompt) { installPrompt.prompt(); installPrompt = null; }
  if (a === 'reset') {
    ask('Reset everything?', 'Every tree is replaced by the Getting started example. Your progress is lost unless you undo or have a backup.', 'Reset', async () => {
      const seed = await (await fetch('data/seed.json')).json();
      replaceDoc(seed);
      ui.tab = seed.trees[0].id; ui.sel = null; ui.panel = null; views.clear(); saveUi(); renderAll(); showTree();
    });
  }
});

function soundUI() {
  modal(`<h2>Sound</h2><p class="hint">Game-style effects made by the app itself.</p>
<label class="sw"><input type="checkbox" id="sSfx" ${SND.sfx ? 'checked' : ''}> Sound effects</label>
<label class="f"><span>Volume</span><input type="range" id="sVol" min="0" max="1" step="0.05" value="${SND.vol}"></label>
<div class="acts"><button class="btn" id="sTest">Test focus complete</button><button class="btn pri" data-m="close">Close</button></div>`);
  $('sSfx').onchange = e => { SND.sfx = e.target.checked; saveSound(); };
  $('sVol').oninput = e => setVolume(+e.target.value);
  $('sTest').onclick = () => play('complete', true);
}

const deviceName = () => (/Android/i.test(navigator.userAgent) ? 'Android phone' : /iPhone|iPad/i.test(navigator.userAgent) ? 'iPhone' : 'Laptop');
const exportText = () => JSON.stringify({ ...store.doc, savedAt: new Date().toISOString(), device: deviceName() }, null, 1);

function backupUI() {
  modal(`<h2>Backup and restore</h2>
<p class="hint">${esc(store.saved)}. Everything lives on this device only, so download a backup now and then.</p>
<div class="acts"><button class="btn pri" id="bkDown">Download backup file</button><button class="btn" id="bkCopy">Copy as text</button></div>
<h3>Restore</h3>
<p class="hint">Pick a backup file or paste backup text. A backup from the old Life focus tree page works too. Restoring replaces everything on this device; Undo brings it back.</p>
<input type="file" id="bkFile" accept=".json,application/json,text/plain">
<textarea id="bkText" placeholder="Or paste backup text here" spellcheck="false"></textarea>
<div id="bkMsg" class="hint" role="status"></div>
<div class="acts"><button class="btn" id="bkLoad">Restore</button><button class="btn" data-m="close">Close</button></div>`);
  $('bkDown').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' }));
    a.download = `focus-tree-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('bkCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(exportText()); $('bkMsg').textContent = 'Copied.'; }
    catch { $('bkText').value = exportText(); $('bkText').select(); $('bkMsg').textContent = 'Select all and copy it by hand.'; }
  };
  $('bkFile').onchange = async e => { const file = e.target.files[0]; if (file) $('bkText').value = await file.text(); };
  $('bkLoad').onclick = () => {
    const text = $('bkText').value.trim();
    if (!text) { $('bkMsg').textContent = 'Pick a file or paste backup text first.'; return; }
    const parsed = parseJson(text);
    if (!parsed.ok) { $('bkMsg').textContent = parsed.error; return; }
    const { doc, errors, fixes } = normalize(parsed.value);
    if (errors.length) { $('bkMsg').innerHTML = `<b>Can't restore this file:</b><ul>${errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`; return; }
    const n = doc.trees.reduce((a, t) => a + t.focuses.length, 0);
    const restore = () => {
      replaceDoc(doc);
      ui.tab = doc.trees[0].id; ui.sel = null; ui.panel = null; views.clear(); saveUi(); renderAll(); showTree();
      toast('Backup restored', `${doc.trees.length} trees, ${n} focuses.`);
    };
    ask('Replace everything?', `The backup has ${doc.trees.length} trees and ${n} focuses.${fixes.length ? `<br>Fixed on the way:<ul class="fixes">${fixes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, 'Restore', restore);
  };
}

$('modal').addEventListener('click', e => { if (e.target === $('modal') || e.target.closest('[data-m="close"]')) closeModal(); });

/* ---------- global keys, sounds, install, resize ---------- */

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if ($('modal').classList.contains('on')) closeModal();
    else if (!$('menu').hidden) toggleMenu(false);
    else if (ui.sel || ui.panel) closeSheet();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); $('undoBtn').click(); }
});
document.addEventListener('click', e => { if (e.target.closest('.btn,.ib,.icons button,.mini,.trow button,.swatches button')) play('click'); });

addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
wide.addEventListener('change', () => renderAll());
addEventListener('resize', () => pz?.apply());

/* ---------- boot ---------- */

async function boot() {
  pz = panZoom($('viewport'), $('board'), {
    onTap: select,
    onTapEmpty: () => { if (ui.sel || ui.panel) closeSheet(); },
    onMove: moveFocus,
    isEdit: () => ui.edit,
  });
  subscribe(kind => (kind === 'saved' ? renderSaved() : store.doc && renderAll()));
  await load();
  if (!store.doc.trees.some(t => t.id === ui.tab)) ui.tab = store.doc.trees[0].id;
  renderAll();
  if (ui.view === 'tree') showTree();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot().catch(err => {
  document.body.insertAdjacentHTML('beforeend', `<p class="fatal">The app could not start: ${esc(err.message)}</p>`);
  console.error(err);
});
