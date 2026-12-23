// This device's display and reminder settings (the Settings dialog). Kept in localStorage, never in
// the focus file, so an import or a merge can't change them. Sound settings live in sound.js.

const KEY = 'focustree-prefs';
// Each setting's choices, as [value, label]. The first is the default.
export const CHOICES = {
  text: [[1, 'Normal'], [1.15, 'Large'], [1.3, 'Largest']],
  backupDays: [[7, 'Weekly'], [14, 'Every 2 weeks'], [30, 'Monthly'], [0, 'Never']],
  remindHour: [[9, '9:00'], [6, '6:00'], [7, '7:00'], [8, '8:00'], [12, '12:00'], [17, '17:00'], [20, '20:00']],
};
export const PREFS = { text: 1, backupDays: 7, remindHour: 9, calm: false, helper: true, aiShare: true };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(CHOICES)) if (CHOICES[k].some(([v]) => v === s[k])) PREFS[k] = s[k];
  PREFS.calm = s.calm === true;
  PREFS.helper = s.helper !== false;
  PREFS.aiShare = s.aiShare !== false;
} catch { /* defaults */ }

export function applyPrefs() {
  document.body.style.setProperty('--text', PREFS.text);
  document.body.classList.toggle('calm', PREFS.calm);
}
export function setPref(key, value) {
  PREFS[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(PREFS)); } catch { /* ignore */ }
  applyPrefs();
}
