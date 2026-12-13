/** "Pio", the ChessScope mascot: original vector artwork, one drawing with seven expressions. */
export type Mood = 'neutral' | 'happy' | 'surprised' | 'sad' | 'focused' | 'proud' | 'teacher';
export const MOODS: Record<Mood, string> = { neutral: 'réfléchit', happy: 'est ravi', surprised: 'est surpris', sad: 'est déçu', focused: 'se concentre', proud: 'est fier', teacher: 'explique' };

const INK = '#1b1530', SKIN = '#ffd3ad', HAIR = '#5b3426', HOOD = '#7c4dff', HOOD_DARK = '#5a32c9', BLUE = '#3b82f6';
const line = { fill: 'none', stroke: INK, strokeWidth: 3.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

function Face({ mood }: { mood: Mood }) {
  const eye = (x: number, y: number, r = 5) => <g><circle cx={x} cy={y} r={r} fill={INK} /><circle cx={x + 1.8} cy={y - 1.8} r={r / 3} fill="#fff" /></g>;
  const arc = (x: number) => <path d={`M${x - 7} 96q7 -9 14 0`} {...line} />;
  const eyes = {
    neutral: <>{eye(79, 90)}{eye(125, 90)}</>,
    happy: <>{arc(77)}{arc(123)}</>,
    surprised: <>{eye(77, 94, 3.5)}{eye(123, 94, 3.5)}</>,
    sad: <>{eye(77, 98)}{eye(123, 98)}</>,
    focused: <>{eye(79, 96, 4.5)}{eye(121, 96, 4.5)}<path d="M69 89h18M113 89h18" {...line} /></>,
    proud: <>{arc(77)}{arc(123)}</>,
    teacher: <>{eye(79, 94)}{eye(125, 94)}</>,
  }[mood];
  const brows = {
    neutral: 'M64 68q12 -6 24 -2M112 62q12 -6 24 0', happy: 'M64 68q12 -8 24 -2M112 66q12 -6 24 2', surprised: 'M64 60q12 -10 24 -3M112 57q12 -7 24 3',
    sad: 'M64 71l23 -8M136 71l-23 -8', focused: 'M64 66l24 7M136 66l-24 7', proud: 'M64 66q12 -7 24 -2M112 64q12 -5 24 2', teacher: 'M64 70q12 -4 24 0M112 60q12 -9 24 -1',
  }[mood];
  const mouth = {
    neutral: <path d="M90 124q10 3 20 -2" {...line} />,
    happy: <path d="M82 117q18 28 36 0z" fill="#8a2846" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />,
    surprised: <ellipse cx="100" cy="126" rx="8" ry="10" fill="#8a2846" stroke={INK} strokeWidth="3.5" />,
    sad: <path d="M86 129q14 -13 28 0" {...line} />,
    focused: <path d="M90 123h20" {...line} />,
    proud: <path d="M84 118q18 17 33 -3" {...line} />,
    teacher: <path d="M88 118q12 -3 24 0q-3 16 -12 16t-12 -16z" fill="#8a2846" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />,
  }[mood];
  return <><path d={brows} {...line} strokeWidth={4.5} />{eyes}{mouth}</>;
}

function Extra({ mood }: { mood: Mood }) {
  const star = (x: number, y: number, s: number) => <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d="M0 -10L3 -3L10 0L3 3L0 10L-3 3L-10 0L-3 -3Z" fill="#ffd166" />;
  if (mood === 'neutral') return <g><circle cx="171" cy="52" r="4" fill="#c4b5fd" /><circle cx="180" cy="39" r="6" fill="#c4b5fd" /><circle cx="186" cy="19" r="10" fill="#c4b5fd" /></g>;
  if (mood === 'happy') return <g>{star(27, 50, 1)}{star(176, 70, 0.8)}</g>;
  if (mood === 'proud') return <g>{star(24, 44, 1.3)}{star(174, 38, 1)}{star(181, 104, 0.7)}</g>;
  if (mood === 'surprised') return <path d="M174 30v20M174 62v1M20 38l12 13" stroke="#fb923c" strokeWidth="7" strokeLinecap="round" />;
  if (mood === 'sad') return <path d="M158 62q12 18 0 24q-12 -6 0 -24z" fill="#7dd3fc" stroke={INK} strokeWidth="2.5" />;
  if (mood === 'focused') return <path d="M18 66l18 6M16 90h18M184 66l-18 6M186 90h-18" stroke={BLUE} strokeWidth="4.5" strokeLinecap="round" />;
  return <g><path d="M186 92L162 165" stroke="#d6a15f" strokeWidth="6" strokeLinecap="round" /><circle cx="186" cy="92" r="5" fill="#f43f5e" /><circle cx="162" cy="165" r="11" fill={SKIN} stroke={INK} strokeWidth="3" /></g>;
}

export function Mascot({ mood = 'neutral', size = 96, head = false }: { mood?: Mood; size?: number; head?: boolean }) {
  return (
    <svg width={size} height={size} viewBox={head ? '30 10 140 140' : '0 0 200 200'} role="img" aria-label={`Pio, la mascotte, ${MOODS[mood]}`} className="shrink-0">
      {/* hoodie */}
      <path d="M30 200q2 -52 42 -62h56q40 10 42 62z" fill={HOOD} stroke={INK} strokeWidth="3.5" />
      <path d="M62 141q38 40 76 0q-14 -10 -38 -10t-38 10z" fill={HOOD_DARK} stroke={INK} strokeWidth="3.5" />
      <path d="M88 162v24M112 162v24" stroke="#e9e4ff" strokeWidth="3.5" strokeLinecap="round" />
      {/* pawn badge */}
      <g transform="translate(137 166)"><circle r="14" fill="#fff" stroke={INK} strokeWidth="2.5" /><circle cy="-4" r="4" fill={INK} /><path d="M-3 -1h6l3 8h-12z" fill={INK} /></g>
      {/* ears and head */}
      <circle cx="47" cy="98" r="11" fill={SKIN} stroke={INK} strokeWidth="3.5" /><circle cx="153" cy="98" r="11" fill={SKIN} stroke={INK} strokeWidth="3.5" />
      <path d="M50 84q0 -50 50 -50t50 50q2 62 -50 62t-50 -62z" fill={SKIN} stroke={INK} strokeWidth="3.5" />
      {/* messy hair */}
      <path d="M47 90q-9 -30 8 -45l-9 -3q14 -10 26 -10l-3 -12q14 4 22 9q8 -17 27 -18q-5 8 -3 15q17 -7 31 2q-9 2 -12 7q22 11 19 55l-10 -20q-3 -9 -6 -15q-13 7 -28 4l5 -8q-17 13 -42 11l7 -9q-15 6 -22 14q-7 8 -10 23z" fill={HAIR} stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <circle cx="68" cy="112" r="7" fill="#ff9d9d" opacity=".55" /><circle cx="132" cy="112" r="7" fill="#ff9d9d" opacity=".55" />
      <Face mood={mood} />
      {/* round glasses */}
      <g transform={mood === 'surprised' ? 'rotate(-6 100 94)' : undefined}>
        <circle cx="77" cy="93" r="22" fill="#bfe3ff" fillOpacity=".18" stroke={INK} strokeWidth="5" />
        <circle cx="123" cy="93" r="22" fill="#bfe3ff" fillOpacity=".18" stroke={INK} strokeWidth="5" />
        <path d="M99 90q1 -4 2 0M55 89l-7 -2M145 89l7 -2" {...line} strokeWidth={5} />
        <path d="M63 84q5 -8 13 -9M109 84q5 -8 13 -9" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" fill="none" />
      </g>
      <Extra mood={mood} />
    </svg>
  );
}
