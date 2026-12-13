/** Measures Neuille on sentence files: `npx tsx tests/measure.ts tests/validation/a.txt [--errors]`. */
import { readFileSync } from 'node:fs';
import { compute, type Turn } from '../src/neuille/offline';
import { moves, signal, views } from './fixture';

export async function measure(path: string) {
  const rows: any[] = [];
  for (const line of readFileSync(path, 'utf8').split('\n').filter((l) => l && !l.startsWith('#'))) {
    const [category, accepted, sentence, ...check] = line.split('|'), want = accepted.split(' '), must = check.join('|');
    const view = want.includes('hint') ? { exercise: { id: 'x', theme: 'Mat', fen: moves[3].fenBefore, solved: false, wrong: 0, hints: 0, piece: 'dame' } } : views(3);
    const history: Turn[] = [];
    let last;
    for (const q of sentence.split(' >> ')) {
      last = await compute(q, view, 'simple', signal, history);
      history.push({ role: 'user', text: q }, { role: 'assistant', text: last.text, ctx: last.ctx });
    }
    const f = last!, off = want.includes('offtopic');
    const read = f.read ?? 'unclear';
    const understood = want.includes(read);
    const shown = !!(f.auto || f.diagram || f.actions.some((a) => 'command' in a));
    // what the answer itself shows, when the file says what it must contain
    const correct = must ? (must.startsWith('@show') ? shown || (must.length > 6 && new RegExp(must.slice(6), 'i').test(f.text)) : new RegExp(must, 'i').test(f.text)) && f.known : undefined;
    const clarified = !f.known && !off && read !== 'offtopic';
    rows.push({ category, sentence, want: accepted, read, understood, relevant: understood && (off || f.known), clarified, wrong: !understood && !clarified, correct, text: f.text });
  }
  return rows;
}

const [path, flag] = process.argv.slice(2);
if (path) measure(path).then((rows) => {
  const pct = (list: typeof rows, k: 'understood' | 'relevant' | 'wrong' | 'clarified') => `${Math.round((100 * list.filter((r) => r[k]).length) / list.length)} %`;
  console.log(`${path}: ${rows.length} phrases | intention comprise ${pct(rows, 'understood')} | réponse pertinente ${pct(rows, 'relevant')} | mauvaise interprétation ${pct(rows, 'wrong')} | clarification inutile ${pct(rows, 'clarified')}`);
  for (const c of [...new Set(rows.map((r) => r.category))]) { const l = rows.filter((r) => r.category === c); console.log(`  ${c.padEnd(10)} ${l.filter((r) => r.understood).length}/${l.length}`); }
  const refs = rows.filter((r) => r.correct !== undefined), off = rows.filter((r) => r.want === 'offtopic'), on = rows.filter((r) => r.want !== 'offtopic');
  if (refs.length) console.log(`  contenu attendu (références et doubles demandes) : ${refs.filter((r) => r.correct).length}/${refs.length}`);
  console.log(`  hors sujet reconnu : ${off.filter((r) => r.read === 'offtopic').length}/${off.length} | échecs pris pour hors sujet : ${on.filter((r) => r.read === 'offtopic').length}/${on.length}`);
  if (flag === '--errors') for (const r of rows.filter((r) => !r.relevant || r.correct === false)) console.log(`✗ [${r.category}] ${r.sentence} → ${r.read} (attendu ${r.want})`);
});
