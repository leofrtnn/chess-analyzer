/**
 * The site's sound effects, synthesized from scratch (no recording, no file): a wooden piece set down on a wooden
 * board, a capture, castling, check, a promotion, a move refused, the end of a game, and the little sounds of the
 * exercises. Each sound is a sum of damped resonances (the board, the piece) struck by a short impact, plus the
 * click of the contact. Everything is computed once, the same way every time.
 */
export type SoundKind = 'move' | 'move-opp' | 'capture' | 'castle' | 'check' | 'promote' | 'illegal' | 'end' | 'correct' | 'wrong' | 'star' | 'tick' | 'win';
export const SOUND_KINDS: SoundKind[] = ['move', 'move-opp', 'capture', 'castle', 'check', 'promote', 'illegal', 'end', 'correct', 'wrong', 'star', 'tick', 'win'];

/** A resonance: frequency (Hz), how long it rings (time to fall by e, in seconds), loudness. */
type Mode = [freq: number, decay: number, amp: number];

/** Repeatable noise, so that a sound is the same at every play. */
function noise(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return (s / 4294967296) * 2 - 1; };
}

/** Adds a struck object into `out` at `at` seconds: its resonances, and the click of the contact (band-limited noise). */
function strike(out: Float32Array, rate: number, at: number, modes: Mode[], click: { amp: number; decay: number; low: number; high: number }, gain = 1, seed = 7) {
  const start = Math.round(at * rate), rnd = noise(seed);
  // the contact lasts a fraction of a millisecond: it softens the attack instead of a hard digital edge
  const attack = Math.max(1, Math.round(0.0006 * rate));
  const lp = Math.exp((-2 * Math.PI * click.high) / rate), hp = Math.exp((-2 * Math.PI * click.low) / rate);
  let low = 0, lowOfLow = 0;
  const longest = Math.max(click.decay, ...modes.map((m) => m[1]));
  const n = Math.min(out.length - start, Math.round(longest * 7 * rate));
  for (let i = 0; i < n; i++) {
    const t = i / rate, env = i < attack ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attack) : 1;
    let v = 0;
    for (const [f, d, a] of modes) v += a * Math.exp(-t / d) * Math.sin(2 * Math.PI * f * t);
    // click: white noise, kept between `low` and `high` Hz by two one-pole filters
    low = (1 - lp) * rnd() + lp * low;
    lowOfLow = (1 - hp) * low + hp * lowOfLow;
    v += click.amp * Math.exp(-t / click.decay) * (low - lowOfLow) * 4;
    out[start + i] += gain * env * v;
  }
}

/** A soft bell-like note (bar of a marimba): the fundamental, a faster overtone near 4x, and the mallet's tap. */
function note(out: Float32Array, rate: number, at: number, freq: number, length = 0.45, gain = 1) {
  strike(out, rate, at, [[freq, length / 3, 1], [freq * 3.93, length / 14, 0.32], [freq * 2, length / 8, 0.08]], { amp: 0.12, decay: 0.003, low: 1500, high: 6000 }, gain, Math.round(freq));
}

// The piece set down: board (low), piece (middle), wood grain (high). Values tuned by ear, not taken from anywhere.
const BOARD: Mode[] = [[196, 0.022, 0.3], [530, 0.018, 0.22], [1140, 0.016, 0.5], [1710, 0.012, 0.34], [2460, 0.008, 0.2], [3580, 0.005, 0.12]];
const CONTACT = { amp: 0.42, decay: 0.0028, low: 1400, high: 7500 };
const scaled = (modes: Mode[], k: number, amp = 1): Mode[] => modes.map(([f, d, a]) => [f * k, d, a * amp]);
// Two pieces knocking together: harder, brighter, shorter
const KNOCK: Mode[] = [[1830, 0.009, 0.55], [2790, 0.007, 0.42], [4010, 0.005, 0.3], [5300, 0.003, 0.18]];

const LENGTH: Record<SoundKind, number> = { move: 0.14, 'move-opp': 0.14, capture: 0.18, castle: 0.26, check: 0.42, promote: 0.34, illegal: 0.24, end: 1.1, correct: 0.6, wrong: 0.5, star: 0.5, tick: 0.06, win: 1.2 };
const PEAK: Record<SoundKind, number> = { move: 0.62, 'move-opp': 0.55, capture: 0.78, castle: 0.62, check: 0.66, promote: 0.62, illegal: 0.5, end: 0.55, correct: 0.5, wrong: 0.45, star: 0.42, tick: 0.35, win: 0.55 };

/** The samples of one sound, at `rate` samples per second, between -1 and 1. */
export function render(kind: SoundKind, rate: number): Float32Array {
  const out = new Float32Array(Math.round(LENGTH[kind] * rate));
  switch (kind) {
    case 'move': strike(out, rate, 0, BOARD, CONTACT); break;
    // the other side's move: the same wood, a little lower and softer
    case 'move-opp': strike(out, rate, 0, scaled(BOARD, 0.9), { ...CONTACT, amp: 0.34, high: 6200 }, 1, 11); break;
    case 'capture':
      strike(out, rate, 0, KNOCK, { amp: 0.6, decay: 0.0018, low: 2000, high: 9000 }, 1, 23);
      strike(out, rate, 0.014, BOARD, CONTACT, 0.85, 29);
      break;
    // the king, then the rook
    case 'castle': strike(out, rate, 0, BOARD, CONTACT, 1, 31); strike(out, rate, 0.105, scaled(BOARD, 1.07), CONTACT, 0.9, 37); break;
    case 'check':
      strike(out, rate, 0, BOARD, CONTACT, 1, 41);
      // a short bright ring on top, to warn
      strike(out, rate, 0.012, [[1568, 0.09, 0.2], [2349, 0.07, 0.14], [3136, 0.05, 0.06]], { amp: 0, decay: 0.001, low: 1000, high: 2000 }, 1, 43);
      break;
    case 'promote': {
      strike(out, rate, 0, BOARD, CONTACT, 1, 47);
      // a quick rising sweep: the pawn becomes a piece
      const start = Math.round(0.03 * rate), n = Math.min(out.length - start, Math.round(0.26 * rate));
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / rate, f = 520 * Math.pow(2.6, t / 0.26);
        phase += (2 * Math.PI * f) / rate;
        out[start + i] += 0.2 * Math.min(1, t / 0.01, (n - i) / (0.02 * rate)) * Math.exp(-t / 0.07) * (Math.sin(phase) + 0.25 * Math.sin(2 * phase));
      }
      break;
    }
    // a dull double knock, low and muffled: not allowed
    case 'illegal': {
      const dull: Mode[] = [[150, 0.03, 0.6], [310, 0.022, 0.35], [620, 0.012, 0.12]];
      const soft = { amp: 0.1, decay: 0.002, low: 300, high: 1800 };
      strike(out, rate, 0, dull, soft, 1, 53); strike(out, rate, 0.09, scaled(dull, 0.92), soft, 0.8, 59);
      break;
    }
    case 'end': [523.25, 659.25, 783.99].forEach((f, i) => note(out, rate, i * 0.075, f, 0.9, 1 - i * 0.12)); break;
    case 'correct': note(out, rate, 0, 659.25, 0.45); note(out, rate, 0.09, 987.77, 0.5, 0.9); break;
    case 'wrong': note(out, rate, 0, 311.13, 0.4); note(out, rate, 0.11, 261.63, 0.42, 0.9); break;
    case 'star': note(out, rate, 0, 1567.98, 0.42, 0.8); note(out, rate, 0.06, 2093, 0.38, 0.6); break;
    case 'tick': strike(out, rate, 0, [[2200, 0.004, 0.4], [3900, 0.0025, 0.25]], { amp: 0.3, decay: 0.0012, low: 2500, high: 9000 }, 1, 61); break;
    case 'win': [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(out, rate, i * 0.085, f, 0.8 + i * 0.1, 1 - i * 0.08)); break;
  }
  // same loudness whatever the sound, a short fade at the end, nothing above the peak
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  const k = max ? PEAK[kind] / max : 0, fade = Math.round(0.012 * rate);
  for (let i = 0; i < out.length; i++) out[i] *= k * Math.min(1, (out.length - i) / fade);
  return out;
}
