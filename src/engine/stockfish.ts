/** UCI client. Stockfish itself runs in a Web Worker, so the UI thread never blocks. */
export interface Line { cp?: number; mate?: number; depth: number; pv: string[]; }
export interface SearchResult { lines: Line[]; best: string; }
export interface Engine {
  name: string;
  search(fen: string, depth: number, maxMs: number, signal?: AbortSignal, multipv?: number): Promise<SearchResult>;
  /** Ends the current search early; its promise resolves with what was found so far. */
  stop(): void;
  quit(): void;
}

const LOCAL = 'engine/stockfish-19-lite-single.js';
const FALLBACK = 'https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js';

export function parseInfo(text: string): (Line & { multipv: number }) | null {
  if (!text.startsWith('info ') || !text.includes(' pv ') || /(lowerbound|upperbound)/.test(text)) return null;
  const score = text.match(/ score (cp|mate) (-?\d+)/);
  if (!score) return null;
  return {
    multipv: Number(text.match(/ multipv (\d+)/)?.[1] ?? 1),
    depth: Number(text.match(/ depth (\d+)/)?.[1] ?? 0),
    [score[1] as 'cp']: Number(score[2]),
    pv: text.split(' pv ')[1].trim().split(' '),
  };
}

function boot(worker: Worker, timeout: number): Promise<{ worker: Worker; name: string }> {
  return new Promise((resolve, reject) => {
    let name = 'Stockfish';
    const fail = () => { clearTimeout(timer); worker.terminate(); reject(new Error('engine failed to start')); };
    const timer = setTimeout(fail, timeout);
    worker.onerror = fail;
    worker.onmessage = (e) => {
      for (const line of String(e.data).split('\n')) {
        if (line.startsWith('id name ')) name = line.slice(8);
        if (line === 'uciok') { worker.postMessage('isready'); }
        if (line === 'readyok') { clearTimeout(timer); resolve({ worker, name }); }
      }
    };
    worker.postMessage('uci');
  });
}

export async function startWorker() {
  try {
    const head = await fetch(LOCAL, { method: 'HEAD' });
    if (!head.ok || !/javascript/.test(head.headers.get('content-type') ?? '')) throw new Error('no local engine');
    return await boot(new Worker(LOCAL), 30000);
  } catch {
    try {
      const blob = new Blob([`importScripts(${JSON.stringify(FALLBACK)});`], { type: 'text/javascript' });
      return await boot(new Worker(URL.createObjectURL(blob)), 45000);
    } catch {
      throw new Error('Stockfish could not be loaded. Check your connection (or ad blocker) and retry.');
    }
  }
}

export async function createEngine(): Promise<Engine> {
  const { worker, name } = await startWorker();
  return {
    name,
    quit: () => worker.terminate(),
    stop: () => worker.postMessage('stop'),
    search(fen, depth, maxMs, signal, multipv = 2) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
        const lines: Line[] = [];
        const abort = () => { worker.postMessage('stop'); clearTimeout(watchdog); reject(new DOMException('Aborted', 'AbortError')); };
        const watchdog = setTimeout(() => reject(new Error('Stockfish stopped responding.')), maxMs + 30000);
        signal?.addEventListener('abort', abort, { once: true });
        worker.onmessage = (e) => {
          for (const text of String(e.data).split('\n')) {
            const info = parseInfo(text);
            if (info) lines[info.multipv - 1] = info;
            if (text.startsWith('bestmove')) {
              clearTimeout(watchdog);
              signal?.removeEventListener('abort', abort);
              resolve({ lines, best: text.split(' ')[1] });
            }
          }
        };
        worker.postMessage(`setoption name MultiPV value ${multipv}`);
        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go depth ${depth} movetime ${maxMs}`);
      });
    },
  };
}
