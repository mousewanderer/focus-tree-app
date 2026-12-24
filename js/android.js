// The parts only the Android app has: due date notifications, the home-screen widget and the weekly automatic backup.
// In a browser every function here does nothing.

import { store, mutate, flush } from './store.js';
import { isDone, taskDone, widgetData, applyTicks } from './logic.js';
import { PREFS } from './prefs.js';
import { toast } from './dialogs.js';
import { native, plugin, LS, lsGet, lsSet, exportText, exportName, DAY } from './device.js';

/* ---------- due date notifications ---------- */

// Android app only: one notification on each due date (a focus's or a task's), at the hour picked in Settings. Websites can't notify reliably
// while closed, so there the due dates show in the app instead. Inexact alarms are enough for a
// morning reminder, and asking for exact ones would send people to a system settings screen.
const reminders = () => (native ? plugin('LocalNotifications') : null);
export async function allowReminders() {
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
export function scheduleReminders() {
  if (!reminders()) return;
  clearTimeout(reminderTimer);
  reminderTimer = setTimeout(syncReminders, 1500);
}
// Notification ids are numbers, so each focus gets a stable one from its tree id and focus id.
const reminderId = key => { let h = 7; for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 2e9) + 1; };
// The grind timer's own notification, for when it ends with the app closed: timer { tree, focus, title, at, min }, or null to take it back.
const TIMER_NOTE = 2000000100; // above every id reminderId() can give
export async function timerNotice(t) {
  const LN = reminders();
  if (!LN) return;
  try {
    await LN.cancel({ notifications: [{ id: TIMER_NOTE }] });
    if (t && (await LN.checkPermissions()).display === 'granted') await LN.schedule({ notifications: [{ id: TIMER_NOTE, title: 'Time\u2019s up', body: `${t.min} minutes on ${t.title}`, schedule: { at: new Date(t.at + t.min * 60e3), allowWhileIdle: true }, isExactNotification: false, extra: { tree: t.tree, focus: t.focus } }] });
  } catch (e) { console.warn('Timer notification:', e); }
}
async function syncReminders() {
  const LN = reminders();
  try {
    if ((await LN.checkPermissions()).display !== 'granted') return;
    const pending = (await LN.getPending()).notifications.filter(n => n.id !== TIMER_NOTE);
    if (pending.length) await LN.cancel({ notifications: pending.map(n => ({ id: n.id })) });
    const now = Date.now(), list = [];
    for (const t of store.doc.trees) for (const f of t.focuses) {
      if (isDone(f)) continue;
      const add = (day, key, title, body) => {
        const [y, mo, d] = day.split('-').map(Number), at = new Date(y, mo - 1, d, PREFS.remindHour);
        if (at.getTime() > now) list.push({ id: reminderId(key), title: 'Due today: ' + title, body, schedule: { at, allowWhileIdle: true }, isExactNotification: false, extra: { tree: t.id, focus: f.id } });
      };
      for (const k of f.tasks) if (k.due && !taskDone(k)) add(k.due, `${t.id}/${f.id}/${k.text}/${k.due}`, k.text, `${t.name}: ${f.title}`);
      if (!f.due) continue;
      const left = f.tasks.filter(k => !taskDone(k)).length;
      add(f.due, t.id + '/' + f.id, f.title, `${t.name}: ${left} ${left === 1 ? 'task' : 'tasks'} left`);
    }
    list.sort((a, b) => a.schedule.at - b.schedule.at);
    if (list.length) await LN.schedule({ notifications: list.slice(0, 60) });
  } catch (e) { console.warn('Reminders:', e); }
}
// Tapping a reminder opens its focus.
export function listenReminders(open) {
  reminders()?.addListener('localNotificationActionPerformed', ({ notification }) => {
    const { tree: tid, focus: fid } = notification?.extra || {};
    open(tid, fid);
  });
}

/* ---------- home-screen widget ---------- */

// The widget (android-src/) can't read the page's data, so it gets a short list after every change.
const widget = () => (native ? plugin('FocusWidget') : null);
let widgetTimer = 0;
export function scheduleWidget() {
  if (!widget() || store.unread) return;
  clearTimeout(widgetTimer);
  widgetTimer = setTimeout(sendWidget, 400);
}
function sendWidget() {
  clearTimeout(widgetTimer);
  widgetTimer = 0;
  return widget().set({ data: JSON.stringify(widgetData(store.doc)) }).catch(e => console.warn('Widget:', e));
}
// Going to the home screen right after a tick: send it before the page is paused.
document.addEventListener('visibilitychange', () => { if (document.hidden && widgetTimer) sendWidget(); });

// Ticks made on the widget wait on the phone until the app collects them. They are cleared there only
// after the trees are saved, and applying one twice does nothing, so a crash in between loses nothing.
let collecting = null, more = false;
export function collectTicks(report) {
  if (!widget() || !store.doc || store.unread) return;
  if (collecting) { more = true; return; }
  collecting = collect(report).catch(e => console.warn('Widget ticks:', e)).finally(() => { collecting = null; if (more) { more = false; collectTicks(report); } });
}
async function collect(report) {
  const { ticks } = await widget().take();
  if (!ticks?.length) return;
  let r = applyTicks(JSON.parse(JSON.stringify(store.doc)), ticks); // a dry run, so no empty undo step
  if (r.applied) {
    mutate(d => { r = applyTicks(d, ticks); });
    await flush();
    if (!store.saved.startsWith('Saved')) return; // kept on the widget for the next try
  }
  // The new list goes first: without it the widget would show the task unticked again for a moment.
  await sendWidget();
  await widget().taken({ ids: ticks.map(t => t.id) });
  report(r);
}
export const listenTicks = report => { widget()?.addListener('tick', () => collectTicks(report)); };

/** Tapping the widget opens its focus, also when that tap started the app. */
export const listenWidget = open => { widget()?.addListener('open', d => open(d.tree, d.focus)); };
/** Asks Android to put the widget on the home screen. False when the home screen can't be asked. */
export const pinWidget = async () => { try { return (await widget().pin()).ok; } catch { return false; } };

/* ---------- automatic weekly backup (Android app) ---------- */

// Once a week, if anything changed, a copy goes to Documents/Focus tree on the phone, where it
// survives clearing the app's data or uninstalling it. The newest 8 copies are kept.
const BACKUP_DIR = 'Focus tree';
export async function autoBackup(now = false) {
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
export function autoText() {
  const at = lsGet(LS.autoAt), err = lsGet(LS.autoErr);
  return 'Once a week, if anything changed, a copy is saved to Documents/Focus tree on this phone. It stays there even if the app is removed. '
    + (at ? `Last copy: ${new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.` : 'No copy yet.')
    + (err ? ` The last try failed: ${err}` : '');
}
