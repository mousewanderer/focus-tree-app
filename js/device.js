// What this device is and what it remembers outside the focus file: whether this is the Android app,
// its plugins, small localStorage notes, and the export file's name and contents.

import { store } from './store.js';

// Running inside the Android app (Capacitor) rather than a browser.
export const native = !!window.Capacitor?.isNativePlatform?.();
export const plugin = name => window.Capacitor?.Plugins?.[name];
export const LS = { guide: 'focustree-guide-offered', aiKey: 'focustree-ai-key', device: 'focustree-device', exported: 'focustree-exported', since: 'focustree-since', snooze: 'focustree-remind-snooze', notifyHint: 'focustree-notify-hint', autoAt: 'focustree-autobackup', autoErr: 'focustree-autobackup-error' };
export const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export const guessDevice = () => (native || /Android/i.test(navigator.userAgent) ? 'Android phone' : /iPhone|iPad/i.test(navigator.userAgent) ? 'iPhone' : 'Laptop');
export const deviceName = () => lsGet(LS.device) || guessDevice();
export const exportText = () => JSON.stringify({ ...store.doc, device: deviceName() }, null, 1);
// Named with the local date (toISOString would give the UTC date, a day off near midnight).
export const exportName = ext => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `focus-tree-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.${ext}`; };
export const DAY = 864e5;
