/**
 * "Pio", the NeuilleChess mascot. Original vector artwork. Every pose shares one head: a tall curl shaped like a chess
 * knight's mane, thick round gold glasses and a violet hoodie with mint strings.
 */
export type Mood = 'neutral' | 'happy' | 'surprised' | 'sad' | 'focused' | 'proud' | 'teacher' | 'celebrate' | 'analysis' | 'logo' | 'avatar';
export const MOODS: Record<Mood, string> = {
  neutral: 'réfléchit', happy: 'est ravi', surprised: 'est surpris', sad: 'constate une erreur', focused: 'se concentre', proud: 'est fier', teacher: 'explique',
  celebrate: 'fête ça', analysis: 'analyse', logo: '', avatar: '',
};

const INK = '#1a1033', SKIN = '#ffcfa6', SKIN_DARK = '#f0ab83', HAIR = '#2f1d5c', HAIR_LIGHT = '#6d4bd1', HOOD = '#7c3aed', HOOD_DARK = '#5b21b6', GOLD = '#ffc53d', MINT = '#34d399';
const line = { fill: 'none', stroke: INK, strokeWidth: 4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const solid = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round' as const };

function Face({ mood }: { mood: Mood }) {
  const eye = (x: number, y: number, r = 6.5) => <g key={x}><ellipse cx={x} cy={y} rx={r * 0.85} ry={r} fill={INK} /><circle cx={x + 2} cy={y - 2.5} r={r / 3} fill="#fff" /></g>;
  const arc = (x: number) => <path key={x} d={`M${x - 9} 101q9 -12 18 0`} {...line} strokeWidth={5} />;
  const m = mood === 'logo' || mood === 'avatar' ? 'proud' : mood;
  const eyes = {
    neutral: <>{eye(80, 92)}{eye(126, 92)}</>,
    happy: <>{arc(77)}{arc(123)}</>,
    celebrate: <>{arc(77)}{arc(123)}</>,
    surprised: <>{eye(77, 96, 4.5)}{eye(123, 96, 4.5)}</>,
    sad: <>{eye(77, 102, 5.5)}{eye(123, 102, 5.5)}</>,
    focused: <>{eye(80, 99, 5)}{eye(120, 99, 5)}<path d="M68 91h22M110 91h22" {...line} /></>,
    analysis: <>{eye(80, 98, 5.5)}{eye(123, 98, 8.5)}</>,
    proud: <>{eye(77, 97)}<path key="wink" d="M114 99q9 -9 18 0" {...line} strokeWidth={5} /></>,
    teacher: <>{eye(79, 96)}{eye(125, 96)}</>,
  }[m];
  const brows = {
    neutral: 'M62 66q13 -5 26 0M112 58q13 -8 26 -1', happy: 'M62 64q13 -9 26 -2M112 62q13 -7 26 2', celebrate: 'M62 61q13 -10 26 -2M112 59q13 -8 26 2',
    surprised: 'M62 58q13 -11 26 -3M112 55q13 -8 26 3', sad: 'M63 68l24 -9M137 68l-24 -9', focused: 'M62 65l27 8M138 65l-27 8', analysis: 'M62 70q13 -2 26 2M110 55q15 -10 29 0',
    proud: 'M62 66q13 -8 26 -2M112 62q13 -6 26 4', teacher: 'M62 68q13 -5 26 0M112 58q13 -10 26 -1',
  }[m];
  const open = (d: string) => <><path d={d} fill="#7a1f45" {...solid} /><path d="M92 135q9 -6 17 0q-8 6 -17 0z" fill="#ff8a9d" /></>;
  const mouth = {
    neutral: <path d="M91 130q11 3 20 -3" {...line} />,
    happy: open('M82 122h38q-3 22 -19 22t-19 -22z'),
    celebrate: open('M79 120h44q-3 27 -22 27t-22 -27z'),
    surprised: <ellipse cx="101" cy="134" rx="9" ry="11" fill="#7a1f45" {...solid} />,
    sad: <path d="M87 137q14 -13 28 0" {...line} />,
    focused: <path d="M90 130q11 4 22 0" {...line} />,
    analysis: <path d="M92 131q9 -5 18 1" {...line} />,
    proud: <path d="M84 126q18 18 36 -4" {...line} />,
    teacher: open('M87 125q14 -3 28 0q-3 18 -14 18t-14 -18z'),
  }[m];
  return <><path d={brows} {...line} strokeWidth={6} />{eyes}{mouth}</>;
}

/** Arms and props, drawn over the head. */
function Pose({ mood }: { mood: Mood }) {
  const hand = (x: number, y: number) => <circle cx={x} cy={y} r="12" fill={SKIN} {...solid} />;
  const arm = (d: string) => <><path d={d} fill="none" stroke={INK} strokeWidth="24" strokeLinecap="round" /><path d={d} fill="none" stroke={HOOD} strokeWidth="16" strokeLinecap="round" /></>;
  const star = (x: number, y: number, s: number, c = GOLD) => <path key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`} d="M0 -10L3 -3L10 0L3 3L0 10L-3 3L-10 0L-3 -3Z" fill={c} />;
  if (mood === 'teacher') return <g>{arm('M160 196q22 -14 18 -42')}<path d="M180 150L196 74" stroke={INK} strokeWidth="9" strokeLinecap="round" /><path d="M180 150L196 74" stroke="#f4c27a" strokeWidth="4" strokeLinecap="round" /><circle cx="196" cy="74" r="6" fill={MINT} {...solid} />{hand(178, 154)}</g>;
  if (mood === 'celebrate') return <g>{arm('M42 190q-28 -14 -26 -56')}{arm('M160 190q28 -14 26 -56')}{hand(16, 130)}{hand(186, 130)}{star(20, 60, 1.3)}{star(182, 58, 1, MINT)}{star(188, 92, 0.7, '#f472b6')}{star(14, 96, 0.8, MINT)}<path d="M34 30l6 10M168 28l-6 10M100 6v9" stroke="#f472b6" strokeWidth="6" strokeLinecap="round" /></g>;
  if (mood === 'neutral') return <g>{arm('M52 196q4 -30 34 -40')}{hand(92, 152)}<circle cx="172" cy="56" r="4" fill="#c4b5fd" /><circle cx="181" cy="41" r="6" fill="#c4b5fd" /><circle cx="185" cy="20" r="10" fill="#c4b5fd" /></g>;
  if (mood === 'analysis') return <g>{arm('M164 196q10 -30 -6 -54')}<circle cx="148" cy="103" r="31" fill="#bfe3ff" fillOpacity=".22" stroke={INK} strokeWidth="11" /><circle cx="148" cy="103" r="31" fill="none" stroke={MINT} strokeWidth="5" /><path d="M158 133l5 16" stroke={INK} strokeWidth="11" strokeLinecap="round" />{hand(161, 147)}</g>;
  if (mood === 'sad') return <g><path d="M166 58q13 19 0 26q-13 -7 0 -26z" fill="#7dd3fc" {...solid} />{arm('M156 196q22 -30 6 -58')}{hand(158, 132)}</g>;
  if (mood === 'happy') return <g>{star(22, 54, 1.1)}{star(182, 76, 0.8, MINT)}</g>;
  if (mood === 'proud') return <g>{star(22, 48, 1.3)}{star(180, 42, 1)}{arm('M164 196q20 -18 4 -36')}{hand(164, 156)}<path d="M164 146v-14" stroke={INK} strokeWidth="13" strokeLinecap="round" /><path d="M164 146v-14" stroke={SKIN} strokeWidth="6" strokeLinecap="round" /></g>;
  if (mood === 'surprised') return <path d="M178 32v22M178 68v1M18 40l14 14" stroke="#fb923c" strokeWidth="8" strokeLinecap="round" />;
  if (mood === 'focused') return <path d="M14 70l20 6M12 96h20M188 70l-20 6M190 96h-20" stroke="#60a5fa" strokeWidth="5" strokeLinecap="round" />;
  return null;
}

function Head({ mood }: { mood: Mood }) {
  return (
    <g>
      <circle cx="46" cy="102" r="12" fill={SKIN} {...solid} /><circle cx="154" cy="102" r="12" fill={SKIN} {...solid} />
      <path d="M50 82q0 -46 51 -46t51 46q3 40 -10 56q-16 19 -41 19t-41 -19q-13 -16 -10 -56z" fill={SKIN} {...solid} />
      {/* hair: cropped sides and one tall curl, the silhouette of a knight */}
      <path d="M47 96C36 62 50 36 76 30C78 14 96 2 120 4C140 6 156 18 160 34L146 32C158 42 165 58 162 78C161 86 158 92 153 96C152 80 146 70 138 62C128 68 110 70 98 66C104 62 108 57 109 52C94 66 74 70 62 68C54 74 50 84 47 96Z" fill={HAIR} {...solid} />
      <path d="M86 27C96 13 116 10 134 18M72 46C80 36 92 32 102 33M146 46C152 54 155 62 155 70" fill="none" stroke={HAIR_LIGHT} strokeWidth="6" strokeLinecap="round" />
      <path d="M101 114q-7 9 1 11" {...line} strokeWidth={3} />
      <g fill={SKIN_DARK}>{[[66, 122], [73, 126], [61, 128], [134, 122], [127, 126], [139, 128]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" />)}</g>
      <Face mood={mood} />
      {/* glasses */}
      <g transform={mood === 'surprised' ? 'rotate(-7 101 97)' : undefined}>
        {[76, 126].map((cx) => <g key={cx}><circle cx={cx} cy="96" r="23" fill="#cfe8ff" fillOpacity=".16" stroke={INK} strokeWidth="11" /><circle cx={cx} cy="96" r="23" fill="none" stroke={GOLD} strokeWidth="5" /><path d={`M${cx - 14} 86q6 -9 15 -10`} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></g>)}
        <path d="M99 93q2 -5 4 0M53 92l-8 -3M149 92l8 -3" {...line} strokeWidth={6} />
      </g>
    </g>
  );
}

export function Mascot({ mood = 'neutral', size = 96, head = false }: { mood?: Mood; size?: number; head?: boolean }) {
  const label = `Pio, la mascotte NeuilleChess ${MOODS[mood]}`.trim();
  if (mood === 'logo' || mood === 'avatar') return (
    <svg width={size} height={size} viewBox="0 0 200 200" role="img" aria-label={label} className="shrink-0">
      <rect width="200" height="200" rx={mood === 'logo' ? 52 : 100} fill={mood === 'logo' ? '#7c3aed' : '#241a47'} />
      <g transform="translate(-6 18) scale(1.06)"><Head mood={mood} /></g>
    </svg>
  );
  return (
    <svg width={size} height={size} viewBox={head ? '30 0 142 160' : '0 0 204 204'} role="img" aria-label={label} className="shrink-0">
      <path d="M32 204q2 -52 42 -62h54q40 10 42 62z" fill={HOOD} {...solid} />
      <path d="M62 147q39 36 78 0q-12 -10 -39 -10t-39 10z" fill={HOOD_DARK} {...solid} />
      <path d="M87 168v22M115 168v22" stroke={MINT} strokeWidth="5" strokeLinecap="round" />
      <g transform="translate(142 180)"><circle r="13" fill="#fff" {...solid} strokeWidth={3} /><path d="M-5 7h11q1 -6 -2 -9l3 -4l-4 -1l-1 -3q-9 3 -9 12l5 -1q-3 3 -3 6z" fill={INK} /></g>
      <Head mood={mood} />
      <Pose mood={mood} />
    </svg>
  );
}
