/** Tiny synthesized sounds for RetroChess (no audio files). Off unless the player turns them on. */
const KEY = 'retrochess-sound';
let ctx: AudioContext | null = null;
export const soundOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setSound = (on: boolean) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ } };
function tone(freq: number, at: number, len: number, type: OscillatorType = 'triangle', gain = 0.08) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.02);
}
export function play(kind: 'move' | 'win' | 'wrong' | 'star' | 'tick') {
  if (!soundOn()) return;
  try { ctx ??= new AudioContext(); } catch { return; }
  if (kind === 'move') tone(420, 0, 0.08, 'square', 0.04);
  else if (kind === 'tick') tone(880, 0, 0.05, 'sine', 0.03);
  else if (kind === 'wrong') { tone(220, 0, 0.18, 'sawtooth', 0.05); tone(160, 0.16, 0.25, 'sawtooth', 0.05); }
  else if (kind === 'star') tone(1320, 0, 0.15, 'sine', 0.06);
  else [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.3));
}
