/**
 * Plays the site's sounds (see sfx.ts) through Web Audio. Browsers only let a page make sound once the person has
 * touched it: the first touch or key press opens the sound, and anything asked before that stays silent.
 */
import { getPrefs } from '../prefs';
import { render, type SoundKind } from './sfx';

let ctx: AudioContext | null = null;
const buffers = new Map<SoundKind, AudioBuffer>();
const lastPlayed = new Map<SoundKind, number>();

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try { ctx = new Ctor({ latencyHint: 'interactive' }); } catch { return null; }
  return ctx;
}

/** Called on the first touch or key press: opens the sound while the browser allows it (needed on iPhone). */
export function unlockSound() {
  if (!getPrefs().sound) return;
  const c = audio();
  if (!c) return;
  if (c.state === 'suspended') void c.resume().catch(() => undefined);
  try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, c.sampleRate); s.connect(c.destination); s.start(); } catch { /* ignore */ }
}

export function installSoundUnlock() {
  if (typeof window === 'undefined') return;
  const once = () => { unlockSound(); if (ctx && ctx.state === 'running') { window.removeEventListener('pointerdown', once, true); window.removeEventListener('keydown', once, true); } };
  window.addEventListener('pointerdown', once, { capture: true, passive: true });
  window.addEventListener('keydown', once, { capture: true });
}

/** Plays a sound, at the volume of the settings, unless sounds are off. `delay` in seconds. */
export function playSound(kind: SoundKind, delay = 0) {
  const { sound, volume } = getPrefs();
  if (!sound || volume <= 0) return;
  const c = audio();
  if (!c) return;
  if (c.state === 'suspended') void c.resume().catch(() => undefined);
  // the same sound twice in a few milliseconds (two boards, a double render) is heard once
  const now = performance.now();
  if (now - (lastPlayed.get(kind) ?? -1e9) < 35) return;
  lastPlayed.set(kind, now);
  try {
    let buf = buffers.get(kind);
    if (!buf) {
      const data = render(kind, c.sampleRate);
      buf = c.createBuffer(1, data.length, c.sampleRate);
      buf.getChannelData(0).set(data);
      buffers.set(kind, buf);
    }
    const src = c.createBufferSource(), gain = c.createGain();
    src.buffer = buf;
    gain.gain.value = Math.pow(volume, 1.6);
    src.connect(gain).connect(c.destination);
    src.start(c.currentTime + delay);
  } catch { /* no sound is better than a broken page */ }
}
