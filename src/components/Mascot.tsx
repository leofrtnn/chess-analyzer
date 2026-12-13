/**
 * NEUILLE, the NeuilleChess mascot. Original vector artwork. Every pose shares the same head and clothes: wild hair,
 * thick-rimmed gold glasses with tinted lenses, taped at the bridge, tired eyes, a crooked smile, an oversized violet hoodie, headphones around
 * the neck and his lucky pawn, which never leaves him.
 */
export type Mood = 'neutral' | 'thinking' | 'happy' | 'surprised' | 'sad' | 'frustrated' | 'focused' | 'proud' | 'teacher' | 'celebrate' | 'analysis' | 'logo' | 'avatar';
export const MOODS: Record<Mood, string> = {
  neutral: 'te regarde', thinking: 'réfléchit', happy: 'est ravi', surprised: 'est choqué par une gaffe', sad: 'constate une erreur', frustrated: 'est frustré', focused: 'se concentre',
  proud: 'est fier', teacher: 'explique', celebrate: 'fête ta progression', analysis: 'analyse', logo: '', avatar: '',
};

const INK = '#150d2b', SKIN = '#f6c9a2', SKIN_DARK = '#d99a78', HAIR = '#3a2418', HAIR_LIGHT = '#8a5a36', HOOD = '#6d35d9', HOOD_DARK = '#45209a', HOOD_LIGHT = '#8f5cf6', GOLD = '#ffc53d', MINT = '#34d399';
const line = { fill: 'none', stroke: INK, strokeWidth: 4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const solid = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round' as const };

/** His lucky pawn. */
const Pawn = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M-13 22h26q1 -6 -5 -9l-3 -13q8 -4 7 -12q-2 -10 -12 -10t-12 10q-1 8 7 12l-3 13q-6 3 -5 9z" fill="#f4f1ff" {...solid} strokeWidth={3.5} />
    <path d="M-5 -16q2 -3 6 -3" fill="none" stroke={HOOD_LIGHT} strokeWidth="3" strokeLinecap="round" />
  </g>
);

function Face({ mood }: { mood: Mood }) {
  const eye = (x: number, y: number, r = 6.5) => <g key={x}><ellipse cx={x} cy={y} rx={r * 0.85} ry={r} fill={INK} /><circle cx={x + 2} cy={y - 2.5} r={r / 3} fill="#fff" /></g>;
  const arc = (x: number) => <path key={x} d={`M${x - 9} 101q9 -12 18 0`} {...line} strokeWidth={5} />;
  const m = mood === 'logo' || mood === 'avatar' ? 'proud' : mood === 'thinking' ? 'neutral' : mood === 'frustrated' ? 'sad' : mood;
  const eyes = {
    neutral: <>{eye(79, 97)}{eye(123, 97)}<path d="M67 90q12 -3 24 1M111 91q12 -4 24 -1" {...line} strokeWidth={4.5} /></>,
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
    neutral: 'M62 68q13 -3 26 1M112 60q13 -9 26 -1', happy: 'M62 64q13 -9 26 -2M112 62q13 -7 26 2', celebrate: 'M62 61q13 -10 26 -2M112 59q13 -8 26 2',
    surprised: 'M62 58q13 -11 26 -3M112 55q13 -8 26 3', sad: 'M63 68l24 -9M137 68l-24 -9', focused: 'M62 65l27 8M138 65l-27 8', analysis: 'M62 70q13 -2 26 2M110 55q15 -10 29 0',
    proud: 'M62 66q13 -8 26 -2M112 62q13 -6 26 4', teacher: 'M62 68q13 -5 26 0M112 58q13 -10 26 -1',
  }[m];
  const open = (d: string) => <><path d={d} fill="#7a1f45" {...solid} /><path d="M92 135q9 -6 17 0q-8 6 -17 0z" fill="#ff8a9d" /></>;
  const mouth = {
    neutral: <><path d="M86 131q16 8 32 -6" {...line} /><path d="M115 121q4 2 5 7" {...line} strokeWidth={3} /></>,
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

/** Arms and props, drawn over the head. The pawn is in every pose. */
function Pose({ mood }: { mood: Mood }) {
  // the sleeve is so long that only the fingers show
  const hand = (x: number, y: number) => <g><circle cx={x} cy={y} r="11" fill={SKIN} {...solid} /><path d={`M${x - 14} ${y + 9}q14 9 28 0`} fill="none" stroke={INK} strokeWidth="13" strokeLinecap="round" /><path d={`M${x - 14} ${y + 9}q14 9 28 0`} fill="none" stroke={HOOD_DARK} strokeWidth="6" strokeLinecap="round" /></g>;
  const arm = (d: string) => <><path d={d} fill="none" stroke={INK} strokeWidth="30" strokeLinecap="round" /><path d={d} fill="none" stroke={HOOD} strokeWidth="22" strokeLinecap="round" /></>;
  const star = (x: number, y: number, s: number, c = GOLD) => <path key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`} d="M0 -10L3 -3L10 0L3 3L0 10L-3 3L-10 0L-3 -3Z" fill={c} />;
  const held = <g>{arm('M46 200q-6 -20 10 -30')}<Pawn x={62} y={158} s={0.95} />{hand(60, 176)}</g>;
  if (mood === 'teacher') return <g>{held}{arm('M160 198q22 -14 18 -42')}<path d="M180 152L196 74" stroke={INK} strokeWidth="9" strokeLinecap="round" /><path d="M180 152L196 74" stroke="#f4c27a" strokeWidth="4" strokeLinecap="round" /><circle cx="196" cy="74" r="6" fill={MINT} {...solid} />{hand(178, 156)}</g>;
  if (mood === 'celebrate') return <g>{arm('M42 192q-28 -14 -26 -56')}{arm('M160 192q28 -14 26 -56')}<Pawn x={17} y={110} s={1.1} />{hand(16, 132)}{hand(186, 132)}{star(182, 58, 1, MINT)}{star(188, 92, 0.7, '#f472b6')}{star(14, 68, 1.2)}<path d="M34 30l6 10M168 28l-6 10M100 4v8" stroke="#f472b6" strokeWidth="6" strokeLinecap="round" /></g>;
  if (mood === 'thinking') return <g>{arm('M50 200q2 -30 36 -42')}<Pawn x={104} y={145} s={0.8} />{hand(92, 160)}<circle cx="172" cy="56" r="4" fill="#c4b5fd" /><circle cx="181" cy="41" r="6" fill="#c4b5fd" /><circle cx="185" cy="20" r="10" fill="#c4b5fd" /></g>;
  if (mood === 'analysis') return <g>{held}{arm('M166 198q10 -30 -8 -54')}<circle cx="148" cy="103" r="31" fill="#bfe3ff" fillOpacity=".22" stroke={INK} strokeWidth="11" /><circle cx="148" cy="103" r="31" fill="none" stroke={MINT} strokeWidth="5" /><path d="M158 133l5 16" stroke={INK} strokeWidth="11" strokeLinecap="round" />{hand(161, 148)}</g>;
  if (mood === 'sad') return <g>{held}<path d="M166 58q13 19 0 26q-13 -7 0 -26z" fill="#7dd3fc" {...solid} />{arm('M158 198q22 -30 6 -58')}{hand(160, 134)}</g>;
  if (mood === 'frustrated') return <g>{arm('M40 196q-20 -40 8 -76')}{arm('M162 196q20 -40 -8 -76')}{hand(52, 114)}{hand(150, 114)}<Pawn x={101} y={180} s={0.9} /><path d="M22 36l18 12M180 36l-18 12M101 2v12" stroke="#fb7185" strokeWidth="7" strokeLinecap="round" /></g>;
  if (mood === 'proud') return <g>{held}{star(22, 48, 1.3)}{star(180, 42, 1)}{arm('M164 198q20 -18 4 -36')}{hand(164, 158)}<path d="M164 148v-14" stroke={INK} strokeWidth="13" strokeLinecap="round" /><path d="M164 148v-14" stroke={SKIN} strokeWidth="6" strokeLinecap="round" /></g>;
  if (mood === 'happy') return <g>{held}{star(22, 54, 1.1)}{star(182, 76, 0.8, MINT)}</g>;
  if (mood === 'surprised') return <g>{held}<path d="M178 32v22M178 68v1M18 40l14 14" stroke="#fb923c" strokeWidth="8" strokeLinecap="round" /></g>;
  if (mood === 'focused') return <g>{held}<path d="M14 70l20 6M12 96h20M188 70l-20 6M190 96h-20" stroke="#60a5fa" strokeWidth="5" strokeLinecap="round" /></g>;
  return held;
}

function Head({ mood }: { mood: Mood }) {
  return (
    <g>
      {/* hair behind the ears */}
      <path d="M48 118L26 108l18 -10L22 76l24 2L30 48l28 10L54 24l24 18L88 8l16 28L130 10l2 30l32 -14l-8 30l28 2l-20 20l22 18l-24 4l8 22l-20 -4z" fill={HAIR} {...solid} />
      <circle cx="46" cy="102" r="12" fill={SKIN} {...solid} /><circle cx="154" cy="102" r="12" fill={SKIN} {...solid} />
      <path d="M50 82q0 -46 51 -46t51 46q3 40 -10 56q-16 19 -41 19t-41 -19q-13 -16 -10 -56z" fill={SKIN} {...solid} />
      {/* fringe falling in every direction, one tuft that refuses to lie down */}
      <path d="M48 92C40 62 52 42 70 36L66 24l20 8Q92 14 116 6q-8 12 -2 20q22 -6 34 10l14 -2q-12 12 -8 20q6 16 0 38q-6 -22 -16 -30l-6 14l-8 -20l-12 16l-2 -18l-18 20l2 -18l-20 16l4 -16q-20 6 -36 36z" fill={HAIR} {...solid} />
      <path d="M62 52q10 -14 28 -16M106 34q18 -2 30 10M98 18q6 -6 12 -8" fill="none" stroke={HAIR_LIGHT} strokeWidth="5" strokeLinecap="round" />
      <path d="M101 114q-7 9 1 11" {...line} strokeWidth={3} />
      {/* dark circles: too many late games */}
      <path d="M66 118q11 7 22 0M113 118q11 7 22 0" fill="none" stroke={SKIN_DARK} strokeWidth="5" strokeLinecap="round" />
      <g fill={SKIN_DARK}>{[[63, 128], [70, 132], [132, 131], [139, 127]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" />)}</g>
      <path d="M92 149l1 3M100 151v3M108 149l-1 3" stroke={SKIN_DARK} strokeWidth="2.5" strokeLinecap="round" />
      <Face mood={mood} />
      {/* real glasses: arms to the ears, a bridge, two frames and tinted lenses that let the eyes through */}
      <g transform={mood === 'surprised' || mood === 'frustrated' ? 'rotate(-6 101 97)' : undefined}>
        {['M55 92Q48 90 44 96q-2 4 -1 9', 'M147 92q7 -2 11 4q2 4 1 9'].map((d) => <g key={d}><path d={d} {...line} strokeWidth={8} /><path d={d} fill="none" stroke={GOLD} strokeWidth="3.5" strokeLinecap="round" /></g>)}
        <path d="M95 93q6 -8 12 0" {...line} strokeWidth={9} /><path d="M95 93q6 -8 12 0" fill="none" stroke={GOLD} strokeWidth="4" strokeLinecap="round" />
        {[53, 107].map((x) => (
          <g key={x}>
            <rect x={x} y="77" width="42" height="39" rx="14" fill="#9fd4ff" fillOpacity=".18" />
            <path d={`M${x + 5} 100L${x + 22} 80h8L${x + 6} 108zM${x + 14} 112L${x + 36} 87v8L${x + 21} 112z`} fill="#fff" fillOpacity=".2" />
            <rect x={x} y="77" width="42" height="39" rx="14" fill="none" stroke={INK} strokeWidth="9" />
            <rect x={x} y="77" width="42" height="39" rx="14" fill="none" stroke={GOLD} strokeWidth="4" />
            <rect x={x + 5} y="82" width="32" height="29" rx="10" fill="none" stroke="#e8f6ff" strokeOpacity=".7" strokeWidth="1.5" />
          </g>
        ))}
        <rect x="94" y="84" width="10" height="9" rx="2" fill="#f4f1ff" stroke={INK} strokeWidth="2" transform="rotate(-12 99 88)" />
      </g>
      {/* pencil behind the ear */}
      <g transform="rotate(24 158 82)"><rect x="154" y="62" width="8" height="40" rx="2" fill={GOLD} stroke={INK} strokeWidth="3" /><path d="M154 62l4 -11l4 11z" fill={SKIN} stroke={INK} strokeWidth="3" /></g>
    </g>
  );
}

export function Mascot({ mood = 'neutral', size = 96, head = false }: { mood?: Mood; size?: number; head?: boolean }) {
  const label = `Neuille, la mascotte NeuilleChess ${MOODS[mood]}`.trim();
  if (mood === 'logo' || mood === 'avatar') return (
    <svg width={size} height={size} viewBox="0 0 200 200" role="img" aria-label={label} className="shrink-0">
      <rect width="200" height="200" rx={mood === 'logo' ? 48 : 100} fill={mood === 'logo' ? '#6d35d9' : '#241a47'} />
      {mood === 'logo' && <path d="M0 152h50v48h-50zM100 152h50v48h-50z" fill="#45209a" />}
      <g transform="translate(-4 24) scale(1.04)"><Head mood={mood} /></g>
    </svg>
  );
  return (
    <svg width={size} height={size} viewBox={head ? '20 0 164 164' : '0 0 204 204'} role="img" aria-label={label} className="shrink-0">
      {/* oversized hoodie with its big hood and a coffee stain */}
      <path d="M16 204q2 -50 46 -66h80q44 16 46 66z" fill={HOOD} {...solid} />
      <path d="M48 144q53 52 108 0q-16 -14 -54 -14t-54 14z" fill={HOOD_DARK} {...solid} />
      <path d="M86 176l-3 22M118 176l3 22" stroke={MINT} strokeWidth="5" strokeLinecap="round" />
      <path d="M140 184q9 -5 13 2q-1 9 -9 7q-7 -2 -4 -9z" fill="#3b1f10" opacity=".5" />
      <Head mood={mood} />
      {/* headphones resting around the neck */}
      <path d="M62 156q39 30 78 0" fill="none" stroke={INK} strokeWidth="11" strokeLinecap="round" />
      {[58, 144].map((cx) => <rect key={cx} x={cx - 10} y="140" width="20" height="30" rx="9" fill="#2b2f45" {...solid} />)}
      <Pose mood={mood} />
    </svg>
  );
}
