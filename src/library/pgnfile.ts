/** Reading PGN text from anywhere: splitting, fingerprinting and validating games. Shared by the app and the server. */
import { parsePgn, type ParsedGame } from '../chess/pgn';

export const MAX_GAMES_PER_IMPORT = 200;

export function headersOf(pgn: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, k, v] of pgn.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) out[k] = v;
  return out;
}

/** A new game starts at a header line that follows move text, or after a result token on its own. */
export function splitPgn(text: string): string[] {
  const games: string[] = [];
  let current: string[] = [], hasMoves = false, braces = 0;
  const flush = () => { const g = current.join('\n').trim(); if (g) games.push(g); current = []; hasMoves = false; };
  for (const line of text.replace(/^﻿/, '').replace(/\r/g, '').split('\n')) {
    const header = !braces && /^\s*\[\w+\s+"/.test(line);
    if (header && hasMoves) flush();
    current.push(line);
    braces = Math.max(0, braces + (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0));
    if (!header && line.trim() && !line.startsWith('%')) {
      hasMoves = true;
      if (!braces && /(^|\s)(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(line)) flush();
    }
  }
  flush();
  return games;
}

/** Drops '%' lines and ';' comments, leaving header lines and brace comments alone. */
const clean = (pgn: string) => pgn.split('\n').map((l) => (l.startsWith('%') ? '' : /^\s*\[\w+\s+"/.test(l) ? l : l.replace(/\{[^}]*\}|;.*$/g, (m) => (m[0] === '{' ? m : '')))).join('\n');

/** Move tokens without numbers, comments, variations or annotations. */
export function sanTokens(pgn: string): string[] {
  let text = clean(pgn).replace(/^\s*\[\w+\s+"[^\n]*\]\s*$/gm, ' ').replace(/\{[^}]*\}/g, ' ');
  for (let prev = ''; prev !== text;) { prev = text; text = text.replace(/\([^()]*\)/g, ' '); }
  return text.split(/\s+/).map((t) => t.replace(/^\d+\.+/, '').replace(/[+#!?]/g, '').replace(/0/g, 'O'))
    .filter((t) => t && !/^(1-O|O-1|1\/2-1\/2|1-0|0-1|\*|\$\d+|\.+)$/.test(t));
}

function cyrb128(s: string): string {
  let a = 1779033703, b = 3144134277, c = 1013904242, d = 2773480762;
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    a = b ^ Math.imul(a ^ k, 597399067); b = c ^ Math.imul(b ^ k, 2869860233);
    c = d ^ Math.imul(c ^ k, 951274213); d = a ^ Math.imul(d ^ k, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067); b = Math.imul(d ^ (b >>> 22), 2869860233);
  c = Math.imul(a ^ (c >>> 17), 951274213); d = Math.imul(b ^ (d >>> 19), 2716044179);
  return [a ^ b ^ c ^ d, b ^ a, c ^ a, d ^ a].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Same players, moves, date and result give the same fingerprint, however the PGN was formatted. */
export function fingerprint(pgn: string): string {
  const h = headersOf(pgn), name = (v?: string) => (v ?? '?').trim().toLowerCase();
  return cyrb128([h.FEN ?? '', sanTokens(pgn).join(' '), name(h.White), name(h.Black), h.UTCDate ?? h.Date ?? '', h.UTCTime ?? h.StartTime ?? h.Round ?? '', h.Result ?? ''].join('|'));
}

export interface ImportedPgn { pgn: string; fp: string; headers: Record<string, string>; parsed: ParsedGame; unfinished: boolean; }
export interface ImportReport { games: ImportedPgn[]; errors: { index: number; message: string }[]; duplicates: number; total: number; }

export function readPgnText(text: string): ImportReport {
  const chunks = splitPgn(text), report: ImportReport = { games: [], errors: [], duplicates: 0, total: chunks.length };
  const seen = new Set<string>();
  if (chunks.length > MAX_GAMES_PER_IMPORT) report.errors.push({ index: 0, message: `Seules les ${MAX_GAMES_PER_IMPORT} premières parties sont lues (${chunks.length} trouvées).` });
  chunks.slice(0, MAX_GAMES_PER_IMPORT).forEach((pgn, i) => {
    const headers = headersOf(pgn), label = headers.White && headers.Black ? `${headers.White} – ${headers.Black}` : `partie ${i + 1}`;
    try {
      if (headers.Variant && !/standard|from position/i.test(headers.Variant)) throw new Error(`variante « ${headers.Variant} » non prise en charge`);
      const parsed = parsePgn(clean(pgn));
      if (!parsed.moves.length) throw new Error('aucun coup trouvé');
      const fp = fingerprint(pgn);
      if (seen.has(fp)) { report.duplicates++; return; }
      seen.add(fp);
      report.games.push({ pgn, fp, headers, parsed, unfinished: !/^(1-0|0-1|1\/2-1\/2)$/.test(headers.Result ?? pgn.trim().split(/\s+/).pop() ?? '') });
    } catch (e) {
      const m = (e as Error).message.match(/Unreadable move "(.*)" in PGN/);
      report.errors.push({ index: i + 1, message: `${label} : ${m ? `le coup « ${m[1]} » est illisible ou illégal` : (e as Error).message}.` });
    }
  });
  return report;
}
