import type { ReactNode } from 'react';
import { Mascot, type Mood } from './Mascot';

export function ChessCoach({ mood, title, text, color, open, onWhy, onShow, children }: {
  mood: Mood; title?: ReactNode; text: string; color?: string; open?: boolean; onWhy?: () => void; onShow?: () => void; children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <div key={mood} className="pop"><Mascot mood={mood} size={84} /></div>
      <div className="relative min-w-0 flex-1 rounded-2xl rounded-tl-md bg-raised p-3.5 ring-1 ring-white/[.08]" style={color ? { boxShadow: `inset 3px 0 0 ${color}` } : undefined}>
        {title && <div className="mb-1 font-display text-[17px] leading-snug" style={{ color }}>{title}</div>}
        <p className="text-[15px] leading-relaxed text-zinc-200">{text}</p>
        {(onWhy || onShow) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {onWhy && <button className="btn !py-1 !text-xs" aria-expanded={open} onClick={onWhy}>{open ? 'Masquer' : 'Pourquoi ?'}</button>}
            {onShow && <button className="btn !py-1 !text-xs" onClick={onShow}>Montrer sur l’échiquier</button>}
          </div>
        )}
        {open && children}
      </div>
    </div>
  );
}
