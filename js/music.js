// Background music, played live by the app with Web Audio: no audio files, so nothing to download
// or license. Each station is a 16-step-per-bar pattern with chord changes and random variation,
// so it doesn't repeat exactly. Off by default; the choice is saved with the other sound settings.

import { audio, SND, saveSound } from './sound.js';

export const STATIONS = { off: 'Off', lofi: 'Lo-fi beats', march: 'March', warroom: 'War room' };

let A = null, timer = 0, step = 0, nextT = 0, cur = null, crackle = null;
/** The last error a station hit while scheduling notes (a missed note is skipped, not fatal). */
export let musicError = null;
const hz = n => 440 * 2 ** ((n - 69) / 12);
const chance = p => Math.random() < p;
const pick = a => a[Math.floor(Math.random() * a.length)];

/* ---------- instruments ---------- */

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function osc(type, f, t, dur, peak, { a = 0.005, cut = 0, q = 0.7, detune = 0, send = false } = {}) {
  const c = A.ctx, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = f; o.detune.value = detune;
  let n = o;
  if (cut) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cut; fl.Q.value = q; o.connect(fl); n = fl; }
  n.connect(g); g.connect(A.bus); if (send) g.connect(A.verb);
  env(g, t, a, peak, dur);
  o.start(t); o.stop(t + a + dur + 0.05);
}
function hiss(t, dur, peak, type, freq, { q = 0.8, send = false, sweep = 0 } = {}) {
  const c = A.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = A.noise; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  s.connect(f); f.connect(g); g.connect(A.bus); if (send) g.connect(A.verb);
  env(g, t, 0.002, peak, dur);
  s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
}
function kick(t, v = 1) {
  const c = A.ctx, o = c.createOscillator(), g = c.createGain();
  o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  env(g, t, 0.003, 0.9 * v, 0.36); o.connect(g); g.connect(A.bus); o.start(t); o.stop(t + 0.45);
}
const snare = (t, v = 1) => { hiss(t, 0.15, 0.42 * v, 'highpass', 1500); osc('triangle', 190, t, 0.07, 0.22 * v); };
const hat = (t, v = 1, open = false) => hiss(t, open ? 0.22 : 0.035, 0.14 * v, 'highpass', 7600);
// Field snare: tighter and brighter, with a touch of room.
const fsnare = (t, v = 1) => { hiss(t, 0.09, 0.34 * v, 'bandpass', 2600, { q: 0.9, send: true }); osc('triangle', 230, t, 0.05, 0.16 * v); };
function timpani(t, n, v = 1) {
  const c = A.ctx, o = c.createOscillator(), g = c.createGain(), f = hz(n);
  o.frequency.setValueAtTime(f * 1.5, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
  env(g, t, 0.004, 0.6 * v, 1.6); o.connect(g); g.connect(A.bus); g.connect(A.verb); o.start(t); o.stop(t + 1.7);
  hiss(t, 0.15, 0.18 * v, 'lowpass', 420);
}
// Electric piano: a sine body and a short triangle tine an octave up.
function keys(t, notes, dur, v = 1) {
  for (const n of notes) {
    osc('sine', hz(n), t, dur, 0.055 * v, { a: 0.012, send: true });
    osc('triangle', hz(n) * 2, t, dur * 0.3, 0.01 * v, { cut: 2600 });
  }
}
const bass = (t, n, dur, v = 1) => { osc('triangle', hz(n), t, dur, 0.24 * v, { a: 0.01, cut: 520 }); osc('sine', hz(n - 12), t, dur, 0.12 * v, { a: 0.01 }); };
const brass = (t, notes, dur, v = 1) => notes.forEach(n => { osc('sawtooth', hz(n), t, dur, 0.035 * v, { a: 0.05, cut: 1100, send: true }); osc('sawtooth', hz(n), t, dur, 0.02 * v, { a: 0.07, cut: 900, detune: 9 }); });
const bugle = (t, n, dur, v = 1) => { osc('square', hz(n), t, dur, 0.03 * v, { a: 0.02, cut: 2200, send: true }); osc('sawtooth', hz(n), t, dur, 0.015 * v, { a: 0.03, cut: 1600, detune: 5 }); };
const pad = (t, notes, dur, v = 1) => notes.forEach(n => [-8, 8].forEach(d => osc('sawtooth', hz(n), t, dur, 0.016 * v, { a: dur * 0.45, cut: 650, detune: d, send: true })));
const bell = (t, n, v = 1) => { osc('sine', hz(n), t, 2.4, 0.05 * v, { a: 0.004, send: true }); osc('sine', hz(n) * 2.76, t, 0.6, 0.012 * v, { a: 0.002, send: true }); };

// Vinyl crackle for the lo-fi station: a looped buffer of faint hiss and random pops.
function startCrackle() {
  const c = A.ctx, n = c.sampleRate * 4, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * 0.012;
  for (let k = 0; k < 90; k++) { const i = Math.floor(Math.random() * (n - 60)), a = Math.random() * 0.5; for (let j = 0; j < 40; j++) d[i + j] += a * (Math.random() * 2 - 1) * (1 - j / 40); }
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = b; s.loop = true; f.type = 'highpass'; f.frequency.value = 900; g.gain.value = 0.22;
  s.connect(f); f.connect(g); g.connect(A.bus); s.start();
  crackle = s;
}

/* ---------- stations ---------- */

// Lo-fi: ii-V-I-vi in F with ninths, swung 16ths, a walking bass and a sparse pentatonic melody.
const LOFI = [
  { b: 43, v: [58, 62, 65, 69] }, // Gm9
  { b: 36, v: [58, 62, 64, 69] }, // C13
  { b: 41, v: [57, 60, 64, 67] }, // Fmaj9
  { b: 38, v: [53, 57, 60, 64] }, // Dm9
];
const PENTA = [72, 74, 77, 79, 81, 84];

// March: i-VI-VII-V in D minor; chord tones (semitones over the root) drive the bugle line.
const MARCH = [
  { r: 38, t: [0, 3, 7] }, // Dm
  { r: 34, t: [0, 4, 7] }, // Bb
  { r: 36, t: [0, 4, 7] }, // C
  { r: 33, t: [0, 4, 7] }, // A
];
const CALL = [0, null, 0, 1, 2, null, 2, null, 3, null, 2, 1, 2, null, null, null]; // index into chord tones + octave

const WAR = [[50, 53, 57], [46, 50, 53], [43, 50, 55], [45, 49, 52]]; // Dm, Bb, Gm, A

const ST = {
  lofi: {
    bpm: 76, swing: 0.2,
    start: startCrackle,
    step(s, t, bar, d) {
      const ch = LOFI[bar % 4];
      if (s === 0) keys(t, ch.v, d * 13, 1);
      if (s === 10 && chance(0.45)) keys(t, ch.v, d * 5, 0.6);
      if (s === 0) bass(t, ch.b, d * 5);
      if (s === 6 && chance(0.7)) bass(t, ch.b + 7, d * 2, 0.8);
      if (s === 10) bass(t, ch.b + 12, d * 3, 0.7);
      if (s === 14 && chance(0.5)) bass(t, LOFI[(bar + 1) % 4].b - 1, d * 2, 0.6); // approach note
      if (s === 0 || s === 10 || (s === 7 && chance(0.35)) || (s === 15 && chance(0.15))) kick(t, s === 0 ? 1 : 0.75);
      if (s === 4 || s === 12) snare(t, 0.75);
      if (s % 2 === 0) hat(t, s % 4 === 0 ? 0.9 : 0.6); else if (chance(0.22)) hat(t, 0.35);
      if ([2, 6, 9, 14].includes(s) && chance(bar % 8 < 4 ? 0.12 : 0.3)) keys(t, [pick(PENTA)], d * 4, 1.3);
    },
  },
  march: {
    bpm: 104, swing: 0,
    step(s, t, bar, d) {
      const ch = MARCH[bar % 4], tones = [...ch.t, 12, ch.t[1] + 12, 19];
      if (s === 0 || s === 8) kick(t, 0.85);
      if (s === 0 && bar % 8 === 0) hiss(t, 1.6, 0.12, 'highpass', 5200, { send: true }); // cymbal
      const roll = bar % 4 === 3 && s >= 12;
      if (roll) { fsnare(t, 0.4 + (s - 12) * 0.12); fsnare(t + d / 2, 0.45 + (s - 12) * 0.12); }
      else if (s % 2 === 0) {
        if (s % 4 === 0) fsnare(t - 0.018, 0.25); // flam grace note
        fsnare(t, s % 4 === 0 ? 1 : 0.5);
      } else if (chance(0.15)) fsnare(t, 0.3);
      if (s % 4 === 0) { const o = [0, 7, 12, 7][s / 4]; brass(t, [ch.r + o], d * 3.2, 1); }
      if (s === 0) brass(t, [ch.r + 12 + ch.t[1], ch.r + 19], d * 14, 0.6);
      if (bar % 8 >= 4 && CALL[s] !== null && !(bar % 8 === 7 && s > 8)) bugle(t, ch.r + 36 + tones[CALL[s]], d * 1.7);
    },
  },
  warroom: {
    bpm: 56, swing: 0,
    step(s, t, bar, d) {
      const ch = WAR[Math.floor(bar / 2) % 4];
      if (s === 0 && bar % 2 === 0) { pad(t, ch.map(n => n - 12), d * 32, 1); osc('sine', hz(ch[0] - 24), t, d * 32, 0.12, { a: d * 8 }); }
      if (s === 0) timpani(t, ch[0] - 12, bar % 2 ? 0.6 : 0.9);
      if (s === 12 && bar % 2 === 1) { timpani(t, ch[0] - 12, 0.35); timpani(t + d, ch[0] - 12, 0.45); }
      if ((s === 4 || s === 10) && chance(0.2)) bell(t, pick(ch) + 24, 0.8);
      if (s === 8 && bar % 8 === 7) hiss(t, d * 6, 0.05, 'bandpass', 900, { q: 4, sweep: 2400, send: true }); // radio static
    },
  },
};

/* ---------- transport ---------- */

function tick() {
  const st = ST[cur], d = 60 / st.bpm / 4;
  while (nextT < A.ctx.currentTime + 0.15) {
    const s = step % 16, bar = Math.floor(step / 16);
    try { st.step(s, nextT + (s % 2 ? st.swing * d : 0), bar, d); } catch (e) { musicError = e; }
    nextT += d; step++;
  }
}
function halt() {
  clearInterval(timer); timer = 0;
  if (crackle) { try { crackle.stop(); } catch { /* already stopped */ } crackle = null; }
}
function run(name) {
  halt();
  if (!ST[name] || !(A = audio())) return false;
  cur = name; step = 0; nextT = A.ctx.currentTime + 0.12;
  ST[name].start?.();
  timer = setInterval(tick, 40);
  return true;
}

/** Choose a station ('off' stops). Must first be called from a tap or click: browsers need one to start audio. */
export function setStation(name) {
  SND.music = ST[name] ? name : 'off';
  saveSound();
  if (SND.music === 'off') { halt(); cur = null; return; }
  run(SND.music);
}
export const playing = () => !!timer;

/** At start-up: resume the saved station on the first tap, and pause while the app is hidden. */
export function initMusic() {
  const resume = () => { if (SND.music !== 'off' && !timer && document.visibilityState === 'visible') run(SND.music); };
  addEventListener('pointerdown', resume, { once: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') halt(); else if (cur) resume(); });
}
