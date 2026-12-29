/** RetroChess sounds: the site's own sounds (src/sound), switched on and off with the same setting as everywhere. */
import { getPrefs, setPrefs } from '../prefs';
import { playSound } from '../sound/play';

export const soundOn = () => getPrefs().sound;
export const setSound = (on: boolean) => setPrefs({ sound: on });
/** The moves themselves sound on the board; RetroChess adds its own moments. */
export function play(kind: 'move' | 'win' | 'wrong' | 'star' | 'tick') {
  if (kind === 'move') return;
  playSound(kind === 'win' ? 'win' : kind);
}
