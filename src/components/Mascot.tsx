/** NEUILLE, the NeuilleChess mascot. The drawings are cut out of the character sheet into public/brand/. */
export type Mood = 'neutral' | 'thinking' | 'happy' | 'surprised' | 'sad' | 'frustrated' | 'focused' | 'proud' | 'teacher' | 'celebrate' | 'analysis' | 'loading' | 'waiting' | 'logo' | 'avatar';
export const MOODS: Record<Mood, string> = {
  neutral: 'te regarde', thinking: 'réfléchit', happy: 'est ravi', surprised: 'est choqué par une gaffe', sad: 'constate une erreur', frustrated: 'est frustré', focused: 'se concentre',
  proud: 'est fier', teacher: 'explique', celebrate: 'fête ta progression', analysis: 'analyse', loading: 'patiente avec son café', waiting: 'attend', logo: '', avatar: '',
};
/** one drawing per mood, named after it; the logo and avatar share the app icon */
const art = (mood: Mood) => `brand/${mood === 'logo' || mood === 'avatar' ? 'icon' : mood === 'loading' ? 'coffee' : mood}.webp`;

export function Mascot({ mood = 'neutral', size = 96 }: { mood?: Mood; size?: number }) {
  const label = `Neuille, la mascotte NeuilleChess ${MOODS[mood]}`.trim();
  return <img src={art(mood)} alt={label} width={size} height={size} draggable={false} className={`shrink-0 object-contain ${mood === 'avatar' ? 'rounded-full' : ''}`} style={{ width: size, height: size }} />;
}
