// The grind timer: minutes spent on a focus. The running timer is a note on this device (start and length),
// so it goes on while the app is closed; when it ends, or is stopped, its minutes are logged to the focus.

import { store, mutate } from './store.js';
import { byId, logSession, xp, levelOf, timeText } from './logic.js';
import { $, toast } from './dialogs.js';
import { lsGet, lsSet } from './device.js';
import { play } from './sound.js';
import { allowReminders, timerNotice } from './android.js';

const KEY = 'focustree-timer', MIN = 60e3;
export const TIMER_CHOICES = [15, 25, 50];
let page, beat = 0;

/** The running timer, { tree, focus, title, at (ms), min }, or null. */
function running() {
  try { const t = JSON.parse(lsGet(KEY) || 'null'); return t && Number.isFinite(t.at) && t.min > 0 ? t : null; } catch { return null; }
}

/** page: { goTo(treeId, focusId) }. Also finishes a timer that ran out while the app was closed. */
export function initTimer(p) {
  page = p;
  $('timerStop').onclick = () => { const t = running(); if (t) finish(t, Math.floor(Math.max(0, Date.now() - t.at) / MIN)); };
  $('timerFocus').onclick = () => { const t = running(); if (t) page.goTo(t.tree, t.focus); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  addEventListener('storage', e => { if (e.key === KEY) check(); }); // started or stopped in another tab
  check();
}

export async function startTimer(tree, focus, min) {
  if (running()) { toast('A timer is already running', 'Stop it first. Its minutes are kept.'); return; }
  const t = { tree: tree.id, focus: focus.id, title: focus.title, at: Date.now(), min };
  lsSet(KEY, JSON.stringify(t));
  if (!running()) { toast('The timer could not start', 'This browser is blocking its storage.'); return; }
  play('start');
  check();
  await allowReminders();
  if (running()?.at === t.at) timerNotice(t); // not when it was stopped while Android asked for permission
}

function check() {
  const t = running();
  if (t && Date.now() >= t.at + t.min * MIN) { finish(t, t.min); return; }
  const bar = $('timerBar'), was = bar.hidden;
  bar.hidden = !t;
  clearInterval(beat);
  if (t) { beat = setInterval(show, 1000); show(); }
  if (was !== bar.hidden) dispatchEvent(new Event('resize')); // the board has more or less room now
}

function show() {
  const t = running();
  if (!t || Date.now() >= t.at + t.min * MIN) { check(); return; }
  const left = Math.min(t.min * 60, Math.ceil((t.at + t.min * MIN - Date.now()) / 1000));
  $('timerLeft').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  if ($('timerFocus').textContent !== t.title) $('timerFocus').textContent = t.title;
}

function finish(t, min) {
  lsSet(KEY, ''); // first, so another tab doesn't log it as well
  timerNotice(null);
  check();
  if (min < 1) { toast('Timer stopped', 'Less than a minute isn\u2019t logged.'); return; }
  // Looked up again: the focus may have changed or gone since the timer started.
  const tree = store.doc.trees.find(x => x.id === t.tree), f = tree && byId(tree).get(t.focus);
  if (!f) { toast('The time was not logged', `\u201c${t.title}\u201d is no longer there.`); return; }
  const had = levelOf(xp(store.doc.trees)), at = new Date(t.at).toISOString();
  if (f.sessions?.some(s => s.at === at)) return; // another tab was first
  mutate(() => logSession(f, at, min));
  const now = levelOf(xp(store.doc.trees)), won = now.total - had.total;
  play(min >= t.min ? 'complete' : 'tick');
  toast(`${timeText(min)} logged`, [`${t.title}.`, won ? `+${won} XP.` : '', now.level > had.level ? `Level ${now.level} reached!` : ''].filter(Boolean).join(' '));
}
