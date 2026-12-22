// Game-style sound effects, synthesised with Web Audio (no audio files). On by default: the user chose
// this over the plan's silent v1. Music stays off until picked.
// Also owns the shared AudioContext that music.js plays through.

const KEY = 'focustree-sound';
export const SND = { sfx: true, vol: 0.6, music: 'off', mvol: 0.5 };
try { Object.assign(SND, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* defaults */ }
export const saveSound = () => { try { localStorage.setItem(KEY, JSON.stringify(SND)); } catch { /* ignore */ } };

let AC = null, comp, out, nbuf = null, mus = null;
function ac() {
  if (!AC) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { AC = new C(); } catch { return null; }
    comp = AC.createDynamicsCompressor();
    comp.connect(AC.destination);
    out = AC.createGain(); out.gain.value = SND.vol; out.connect(comp);
  }
  if (AC.state === 'suspended') AC.resume().catch(() => {});
  return AC;
}
export function setVolume(v) { SND.vol = v; if (out) out.gain.value = v; saveSound(); }

// A room for the music: decaying noise as the impulse of a convolution reverb.
function impulse(sec) {
  const n = AC.sampleRate * sec, b = AC.createBuffer(2, n, AC.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; }
  return b;
}
/** The music bus: { ctx, bus, verb, noise }. Null when the browser has no Web Audio. */
export function audio() {
  if (!ac()) return null;
  if (!mus) {
    const bus = AC.createGain(); bus.gain.value = SND.mvol; bus.connect(comp);
    const verb = AC.createConvolver(); verb.buffer = impulse(2.6);
    const wet = AC.createGain(); wet.gain.value = 0.3; verb.connect(wet); wet.connect(bus);
    mus = { ctx: AC, bus, verb, noise: noise() };
  }
  return mus;
}
export function setMusicVolume(v) { SND.mvol = v; if (mus) mus.bus.gain.value = v; saveSound(); }

const now = () => AC.currentTime + 0.01, hz = n => 440 * 2 ** ((n - 69) / 12);
function noise() {
  if (!nbuf) {
    nbuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = nbuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return nbuf;
}
function burst(t, dur, f0, q, gain, type) {
  const s = AC.createBufferSource(); s.buffer = noise();
  const f = AC.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = f0; f.Q.value = q;
  const g = AC.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(t, fq, dur, type, gain, cut, att = 0.02) {
  const o = AC.createOscillator(); o.type = type; o.frequency.value = fq;
  const f = AC.createBiquadFilter(); f.type = 'lowpass';
  f.frequency.setValueAtTime(cut * 0.35, t); f.frequency.linearRampToValueAtTime(cut, t + att + 0.1);
  const g = AC.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + att);
  g.gain.setValueAtTime(gain, t + Math.max(att, dur * 0.55)); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}
function drum(t, fq, gain) {
  const o = AC.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(fq * 2.4, t); o.frequency.exponentialRampToValueAtTime(fq, t + 0.09);
  const g = AC.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.05);
  burst(t, 0.12, 300, 0.7, gain * 0.35, 'lowpass');
}
function brass(t, notes, dur, gain) {
  notes.forEach(n => { const f = hz(n); tone(t, f, dur, 'sawtooth', gain, 2000, 0.06); tone(t, f * 1.004, dur, 'sawtooth', gain * 0.55, 1600, 0.08); });
}

// A falling sweep of noise, high to low.
function whoosh(t, dur) {
  const s = AC.createBufferSource(); s.buffer = noise();
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(500, t + dur);
  const g = AC.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.22, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.03);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.1);
}
// A heavy stamp landing: low body, a dull slap and a short metallic ring.
function thud(t) {
  drum(t, 46, 0.95);
  burst(t, 0.09, 900, 0.8, 0.5, 'lowpass');
  burst(t, 0.18, 3200, 6, 0.12);
  tone(t, hz(86), 0.5, 'triangle', 0.035, 6000, 0.002);
}

const SFX = {
  click() { burst(now(), 0.035, 2600, 1.4, 0.3); },
  tab() { const t = now(); burst(t, 0.09, 600, 0.6, 0.3, 'lowpass'); burst(t + 0.04, 0.05, 1800, 1, 0.15); },
  select() { const t = now(); burst(t, 0.05, 1100, 0.9, 0.22); drum(t, 85, 0.22); },
  tick() { const t = now(); burst(t, 0.03, 3400, 2, 0.35); burst(t + 0.07, 0.05, 1500, 1.5, 0.3); drum(t + 0.07, 120, 0.12); },
  untick() { burst(now(), 0.06, 900, 1, 0.22); },
  start() { const t = now(); drum(t, 52, 0.6); burst(t, 0.3, 2200, 0.5, 0.12, 'highpass'); brass(t + 0.05, [43, 50, 55], 0.95, 0.06); },
  closed() { const t = now(); drum(t, 41, 0.7); tone(t, hz(38), 1.3, 'sawtooth', 0.07, 500); tone(t, hz(39), 1.3, 'sawtooth', 0.05, 500); },
  // Lines up with the .node.stamp animation: a whoosh while the medal drops, a thud as it lands
  // (about 0.27 s in), then the brass fanfare.
  complete() {
    const t = now();
    whoosh(t, 0.26);
    thud(t + 0.27);
    brass(t + 0.55, [50, 57, 62, 66], 0.6, 0.05); drum(t + 0.55, 49, 0.5);
    brass(t + 1.05, [43, 55, 59, 62, 67], 1.9, 0.055); drum(t + 1.05, 43, 0.8);
  },
};

export function play(name, force = false) {
  if ((!SND.sfx && !force) || !ac()) return;
  try { SFX[name](); } catch { /* audio is optional */ }
}
