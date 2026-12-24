// App state, persistence and undo.
//
// The whole state is one focustree document (see format.js). Every change goes through
// mutate(), which snapshots the document for undo, saves it (debounced) to IndexedDB,
// and notifies subscribers so the UI re-renders.

import { normalize } from './format.js';

const DB_NAME = 'focustree', STORE = 'kv', KEY = 'doc', BROKEN_KEY = 'doc-unreadable';
const UNDO_LIMIT = 60, COALESCE_MS = 1500, SAVE_DELAY = 300;

export const store = { doc: null, undo: [], saved: 'Loading', notice: null };
const listeners = new Set();
let lastKey = '', lastAt = 0, saveTimer = null;

export const subscribe = fn => listeners.add(fn);
// kind: 'doc' when the document changed, 'reload' when another tab's version took its place,
// 'saved' when only the save status changed.
const emit = (kind = 'doc') => listeners.forEach(fn => fn(kind));

/* ---------- IndexedDB, with localStorage as a fallback ---------- */

let dbp = null;
function db() {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function idbGet(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbPut(key, value) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error); // out of space: the browser may only abort, with no error event
  });
}

const LOCAL = 'focustree-doc', ASIDE = 'focustree-doc-aside';
const readLocal = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
let unread = false; // the saved trees couldn't be read this time, so they must not be saved over

async function readSaved() {
  let v;
  try { v = await idbGet(KEY).catch(() => { dbp = null; return idbGet(KEY); }); } // one retry
  catch { unread = true; return readLocal(ASIDE) || readLocal(LOCAL); }
  // localStorage holds a copy only when IndexedDB refused a save; use it if it's the newer one.
  const l = readLocal(LOCAL);
  return l && (!v || (l.savedAt || '') > (v.savedAt || '')) ? l : v || null;
}

/**
 * Loads the saved document, or the starter trees on first run. A requirement loop in saved data is
 * repaired; data that can't be repaired is kept under its own key, so the starter trees never
 * overwrite it. store.notice then says what happened, as {head, body}.
 */
export async function load() {
  let saved = await readSaved();
  if (saved) {
    let { doc } = normalize(saved);
    if (!doc) {
      const r = normalize(saved, { breakLoops: true });
      doc = r.doc;
      if (doc) store.notice = { head: 'A loop in your trees was repaired', body: r.fixes.filter(x => x.includes('no longer requires')).join(' ') };
      else {
        await idbPut(BROKEN_KEY, saved);
        store.notice = { head: 'Your saved trees could not be opened', body: 'A copy is kept on this device. Import your latest backup to carry on.' };
      }
    }
    saved = doc;
  }
  if (!saved) {
    const res = await fetch('data/seed.json');
    saved = await res.json();
  }
  store.doc = saved;
  store.unread = unread;
  if (unread) store.notice = { head: 'Your saved trees could not be read', body: 'They have not been changed. Close the app and open it again. Changes made now are kept separately.' };
  store.saved = 'Saved on this device';
  // Ask the browser not to clear this site's storage when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  emit();
}

function scheduleSave() {
  store.saved = 'Saving';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, SAVE_DELAY);
}

export async function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const doc = store.doc;
  try {
    if (unread) throw new Error('not read');
    await idbPut(KEY, doc);
    try { localStorage.removeItem(LOCAL); } catch { /* ignore */ }
    store.saved = 'Saved on this device';
    tabs?.postMessage('saved');
  } catch {
    try { localStorage.setItem(unread ? ASIDE : LOCAL, JSON.stringify(doc)); store.saved = 'Saved on this device'; }
    catch { store.saved = 'Not saved: storage is full or blocked'; }
  }
  emit('saved');
}

// Save right away when the app goes to the background (phones may kill it there).
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) flush(); });

// The app open in two tabs: when one saves, the others take over its version, so none of them later
// saves an old copy over it. Undo steps from before that would bring the old copy back, so they go.
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('focustree') : null;
if (tabs) tabs.onmessage = async () => {
  if (saveTimer || unread || !store.doc) return; // our own change is about to be saved
  const v = await idbGet(KEY).catch(() => null), { doc } = v ? normalize(v) : {};
  if (!doc || saveTimer) return;
  store.doc = doc;
  store.undo.length = 0;
  lastKey = '';
  emit('reload');
};

/* ---------- changes and undo ---------- */

/**
 * Applies fn(doc) as one change. Calls with the same key within 1.5 s share one undo step,
 * so typing into a field undoes as a whole.
 */
export function mutate(fn, key = '') {
  const now = Date.now();
  if (!key || key !== lastKey || now - lastAt > COALESCE_MS) {
    store.undo.push(JSON.stringify(store.doc));
    if (store.undo.length > UNDO_LIMIT) store.undo.shift();
  }
  lastKey = key; lastAt = now;
  fn(store.doc);
  // savedAt = when this device last changed anything. Exports carry it, and merge uses it
  // to decide whose titles and links are newer.
  store.doc.savedAt = new Date(now).toISOString();
  scheduleSave();
  emit();
}

/**
 * A change the clock makes, not the person: repeating tasks unticking at the start of a new day or
 * week. Saved, but with no undo step and no new savedAt, so merges don't treat it as an edit.
 * fn returns how many things it changed.
 */
export function adjust(fn) {
  const n = fn(store.doc);
  if (n) { scheduleSave(); emit(); }
  return n;
}

/** Replaces the whole document (restore, reset) as one undoable change. */
export function replaceDoc(doc) {
  mutate(() => { store.doc = doc; });
}

export function undo() {
  if (!store.undo.length) return false;
  store.doc = JSON.parse(store.undo.pop());
  store.doc.savedAt = new Date().toISOString();
  lastKey = '';
  scheduleSave();
  emit();
  return true;
}
