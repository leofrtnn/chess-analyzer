/** Neuille's chat, available on every page: a side panel on wide screens, a bottom sheet on phones. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { answer, type Message } from '../neuille/agent';
import { send, views, watch } from '../neuille/bus';
import { loadChats, remove, upsert, type Store } from '../neuille/chats';
import { syncNow } from '../neuille/sync';
import { compareRecent } from '../neuille/tools';
import { setPrefs, type Level } from '../prefs';
import { usePrefs } from '../usePrefs';
import { coach } from '../stats/coach';
import { train } from '../neuille/brain';
import { Mascot } from './Mascot';
import { Board } from './Board';
import { fromUci, parseFen } from '../chess/chess';

/** Sentences the player says were misread, kept on the device so that they can be copied and sent. */
const readMissed = (): string[] => { try { return JSON.parse(localStorage.getItem('neuille.missed') ?? '[]'); } catch { return []; } };
function addMissed(line: string) { const list = [...new Set([...readMissed(), line])].slice(-100); try { localStorage.setItem('neuille.missed', JSON.stringify(list)); } catch { /* ignore */ } }

/** Short by default: a long answer keeps its first lines and unfolds on demand. */
function Reply({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const lines = text.split('\n');
  if (lines.length <= 4) return <>{text}</>;
  return <>{(open ? lines : lines.slice(0, 3)).join('\n')}<button className="mt-1 block cursor-pointer text-xs font-semibold text-electric" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Réduire' : 'En savoir plus'}</button></>;
}

/** Three or four openers that fit the screen; after an answer, its own follow-ups come first. */
function suggestions() {
  if (views.exercise) return views.exercise.solved ? ['Explique la solution', 'Quel thème travailler ?'] : ['Donne-moi un indice', 'Explique-moi cet exercice'];
  if (views.playing) return ['Comment gérer mon temps ?', 'Explique le clouage'];
  if (views.review) return ['Pourquoi ce coup ?', 'Quel était le meilleur coup ?', 'Quelle menace surveiller ?', 'Quel est le plan ici ?'];
  if (views.app?.page === 'openings') return ['Quelle ouverture apprendre ?', 'Mes ouvertures', 'Explique la sicilienne'];
  if (views.app?.games.length) return ['Ma plus grande faiblesse ?', 'Pourquoi je stagne ?', 'Est-ce que je progresse ?', 'Ma semaine'];
  return ['Comment fonctionne le roque ?', 'C’est quoi une fourchette ?', 'Quelle ouverture apprendre ?'];
}

/** A lesson's example position. */
function Diagram({ demo }: { demo: NonNullable<Message['diagram']> }) {
  const pos = parseFen(demo.fen);
  const arrows = (demo.arrows ?? []).filter((u) => fromUci(pos, u) || u.length >= 4).map((uci) => ({ uci, color: '#38bdf8' }));
  return <figure className="mt-2 w-56 max-w-full"><Board fen={demo.fen} flipped={false} arrows={arrows} /><figcaption className="mt-1 text-xs text-zinc-400">{demo.caption}</figcaption></figure>;
}

/** Computed from the games themselves: no model involved. */
function Summary() {
  const app = views.app;
  const data = useMemo(() => {
    if (!app?.games.length) return null;
    const week = Date.now() / 1000 - 7 * 86400, now = app.games.filter((g) => g.endTime >= week), before = app.games.filter((g) => g.endTime < week && g.endTime >= week - 7 * 86400);
    const count = (list: typeof now) => `${list.filter((g) => g.result === 'win').length} V · ${list.filter((g) => g.result === 'draw').length} N · ${list.filter((g) => g.result === 'loss').length} D`;
    const trend = compareRecent(app.games, app.analyzed, 30);
    return { now: count(now), before: count(before), games: now.length, trend, advice: coach(app.games, app.analyzed) };
  }, [app?.games, app?.analyzed]);
  if (!data) return <p className="p-3 text-sm text-zinc-400">Ouvre ton profil pour que je calcule ton bilan à partir de tes parties.</p>;
  const line = (label: string, a: unknown, b: unknown, unit = '') => <tr key={label}><td className="text-zinc-400">{label}</td><td className="text-right font-semibold">{String(a)}{unit}</td><td className="text-right text-zinc-500">{String(b)}{unit}</td></tr>;
  return (
    <div className="space-y-3 overflow-y-auto p-3 text-sm">
      <section><h3 className="font-semibold">Cette semaine</h3><p>{data.games} parties · {data.now}</p><p className="text-zinc-500">Semaine d’avant : {data.before}</p></section>
      <section><h3 className="font-semibold">30 dernières contre 30 précédentes</h3>
        <table className="w-full tabular-nums"><tbody>
          {line('Victoires', data.trend.recentes.taux_victoire, data.trend.precedentes.taux_victoire, ' %')}
          {line('Précision', data.trend.recentes.precision, data.trend.precedentes.precision)}
          {line('Parties analysées', data.trend.recentes.parties_analysees, data.trend.precedentes.parties_analysees)}
        </tbody></table>
        {data.trend.note && <p className="text-xs text-zinc-500">{data.trend.note}</p>}
      </section>
      <section><h3 className="font-semibold">À travailler</h3>
        {data.advice.weaknesses.length ? data.advice.weaknesses.map((i) => <div key={i.title} className="mt-1 rounded-xl bg-raised p-2"><b>{i.title}</b><p className="text-zinc-300">{i.detail}</p>{i.exercise && <p className="text-xs text-electric">Exercice : {i.exercise}</p>}</div>) : <p className="text-zinc-500">Analyse quelques parties : je ne conseille rien sans preuve.</p>}
      </section>
      {data.advice.strengths.length > 0 && <section><h3 className="font-semibold text-mint">Points forts</h3>{data.advice.strengths.map((i) => <p key={i.title}><b>{i.title}.</b> {i.detail}</p>)}</section>}
    </div>
  );
}

export function Neuille() {
  const prefs = usePrefs();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'chat' | 'history' | 'summary'>('chat');
  const [store, setStore] = useState<Store>(loadChats);
  const [chatId, setChatId] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [, redraw] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const chat = store.chats.find((c) => c.id === chatId);
  const messages = chat?.messages ?? [];

  useEffect(() => (open ? watch(() => redraw((n) => n + 1)) : undefined), [open]);
  // learning the examples takes a moment: do it as the chat opens, not at the first question
  useEffect(() => { if (open) setTimeout(train, 50); }, [open]);
  useEffect(() => { document.documentElement.classList.toggle('neuille-open', open); return () => document.documentElement.classList.remove('neuille-open'); }, [open]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length, busy, open]);
  useEffect(() => {
    void syncNow();
    const synced = () => setStore(loadChats());
    const asked = (e: Event) => { setOpen(true); setTab('chat'); setDraft((e as CustomEvent<string>).detail); };
    addEventListener('neuille:synced', synced); addEventListener('neuille:ask', asked);
    return () => { removeEventListener('neuille:synced', synced); removeEventListener('neuille:ask', asked); };
  }, []);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setDraft('');
    const id = chat?.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const history: Message[] = [...messages, { role: 'user', text: q }];
    const keep = (list: Message[]) => setStore((s) => upsert(s, { id, title: (list[0]?.text ?? q).slice(0, 60), at: Date.now(), messages: list }));
    setChatId(id); keep(history);
    const controller = new AbortController();
    abort.current = controller;
    setBusy('Neuille réfléchit…');
    try {
      const { message, auto } = await answer(messages, q, prefs.level, controller.signal);
      keep([...history, message]);
      if (auto) send(auto);
      void syncNow();
    } catch (e) {
      const stopped = (e as Error).name === 'AbortError';
      keep([...history, { role: 'assistant', text: stopped ? 'Réponse interrompue.' : (e as Error).message, error: true }]);
    } finally { setBusy(''); }
  };

  if (!open) return <button className="neuille-fab" aria-label="Parler à Neuille" onClick={() => setOpen(true)}><Mascot mood="logo" size={44} /></button>;
  return (
    <aside className="neuille-panel" role="dialog" aria-label="Discussion avec Neuille">
      <div className="neuille-grip" role="separator" aria-label="Redimensionner le panneau"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) document.documentElement.style.setProperty('--neuille-w', `${Math.min(640, Math.max(280, innerWidth - e.clientX))}px`); }} />
      <header className="flex items-center gap-2 border-b border-edge p-2">
        <Mascot mood={busy ? 'analysis' : 'teacher'} size={36} />
        <b className="mr-auto">Neuille</b>
        {([['chat', 'Chat'], ['history', 'Historique'], ['summary', 'Bilan']] as const).map(([t, l]) => <button key={t} className={`cursor-pointer rounded-lg px-2 py-1 text-xs ${tab === t ? 'bg-violet text-white' : 'text-zinc-400'}`} onClick={() => setTab(t)}>{l}</button>)}
        <button className="btn !px-2 !py-1" aria-label="Fermer Neuille" onClick={() => setOpen(false)}>✕</button>
      </header>
      {tab === 'summary' ? <Summary /> : tab === 'history' ? (
        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          <button className="btn btn-primary w-full" onClick={() => { setChatId(''); setTab('chat'); }}>Nouvelle conversation</button>
          {readMissed().length > 0 && <button className="btn w-full" onClick={(e) => { void navigator.clipboard?.writeText(readMissed().join('\n')); e.currentTarget.textContent = 'Copié'; }}>Copier les {readMissed().length} phrases mal comprises</button>}
          {!store.chats.length && <p className="p-2 text-sm text-zinc-500">Aucune conversation enregistrée.</p>}
          {store.chats.map((c) => (
            <div key={c.id} className="flex items-center gap-1">
              <button className="btn min-w-0 flex-1 truncate text-left" onClick={() => { setChatId(c.id); setTab('chat'); }}>{c.title} <span className="text-xs text-zinc-500">{new Date(c.at).toLocaleDateString('fr-FR')}</span></button>
              <button className="btn !px-2" aria-label="Supprimer la conversation" onClick={() => { setStore(remove(store, c.id)); void syncNow(); }}>🗑</button>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-2 overflow-y-auto p-2 text-sm" aria-live="polite">
            {!messages.length && <p className="text-zinc-400">Salut ! Je suis l’IA d’échecs de NeuilleChess : rien à installer, aucune limite. Tes questions restent sur ton appareil.</p>}
            {messages.map((m, i) => (
              <div key={i} className={`flex gap-1.5 ${m.role === 'user' ? 'justify-end' : ''}`}>
                {m.role === 'assistant' && <span className="mt-1 shrink-0"><Mascot mood="logo" size={24} /></span>}
                <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 ${m.role === 'user' ? 'rounded-br-md bg-violet text-white' : m.error ? 'border border-rose-500/60' : 'rounded-bl-md bg-raised'}`}>
                  {m.role === 'assistant' ? <Reply text={m.text} /> : m.text}
                  {m.diagram && <Diagram demo={m.diagram} />}
                  {m.role === 'assistant' && !m.error && messages[i - 1] && <button className="mt-1 block cursor-pointer text-[11px] text-zinc-500 underline" onClick={(e) => { addMissed(`${messages.slice(Math.max(0, i - 5), i).filter((x) => x.role === 'user').map((x) => x.text).join(' >> ')}`); e.currentTarget.textContent = 'Noté, merci'; }}>Mal compris ?</button>}
                  {m.actions && <div className="mt-2 flex flex-wrap gap-1">{m.actions.map((a, j) => <button key={j} className="btn !py-1 !text-xs" onClick={() => { if ('hash' in a) location.hash = a.hash.slice(1); else send(a.command); if (innerWidth < 1024 && !('hash' in a)) document.getElementById('board')?.scrollIntoView({ block: 'start' }); }}>▶ {a.label}</button>)}</div>}
                </div>
              </div>
            ))}
            {busy && <p className="animate-pulse text-zinc-400" role="status">{busy}</p>}
            <div ref={bottom} />
          </div>
          <div className="border-t border-edge p-2">
            {!busy && <div className="mb-1.5 flex gap-1 overflow-x-auto">{(messages[messages.length - 1]?.chips ?? suggestions()).map((s) => <button key={s} className="btn shrink-0 !py-1 !text-xs" onClick={() => ask(s)}>{s}</button>)}</div>}
            <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
              <input className="field min-w-0 flex-1" aria-label="Message pour Neuille" placeholder="Écris à Neuille…" value={draft} maxLength={1000} onChange={(e) => setDraft(e.target.value)} />
              {busy ? <button type="button" className="btn" onClick={() => abort.current?.abort()}>Arrêter</button> : <button className="btn btn-primary" disabled={!draft.trim()}>Envoyer</button>}
            </form>
            <label className="mt-1 flex items-center gap-1 text-xs text-zinc-500">Niveau
              <select className="field !py-0.5 !text-xs" value={prefs.level} onChange={(e) => setPrefs({ level: e.target.value as Level })}><option value="simple">Débutant</option><option value="strategic">Intermédiaire</option><option value="expert">Expert</option></select>
            </label>
          </div>
        </>
      )}
    </aside>
  );
}
