/** Stockfish as a child process, speaking UCI over stdin/stdout. */
import { spawn } from 'node:child_process';
import { parseInfo, type Engine, type Line } from '../src/engine/stockfish';

/** `command` is a native binary (`stockfish`) or a .js build of Stockfish, run with this Node. */
export function createProcessEngine(command: string): Promise<Engine> {
  return new Promise((ready, failed) => {
    const script = /\.(c|m)?js$/.test(command);
    const child = spawn(script ? process.execPath : command, script ? [command] : [], { stdio: ['pipe', 'pipe', 'ignore'] });
    const send = (s: string) => { if (child.stdin.writable) child.stdin.write(s + '\n'); };
    let name = 'Stockfish', buffer = '', onLine: (l: string) => void = () => {}, onDeath: (e: Error) => void = () => {};
    const die = (e: Error) => { clearTimeout(boot); failed(e); onDeath(e); };
    const boot = setTimeout(() => { child.kill(); die(new Error('Stockfish did not start')); }, 30000);
    child.on('error', die);
    child.on('exit', () => die(new Error('Stockfish exited')));
    child.stdout.on('data', (d: Buffer) => {
      const lines = (buffer + d.toString()).split('\n');
      buffer = lines.pop()!;
      for (const l of lines) onLine(l.trim());
    });
    const engine: Engine = {
      get name() { return name; },
      quit: () => { send('quit'); child.kill(); },
      stop: () => send('stop'),
      search: (fen, depth, maxMs, _signal, multipv = 2) => new Promise((resolve, reject) => {
        if (child.exitCode !== null) return reject(new Error('Stockfish exited'));
        const lines: Line[] = [];
        const watchdog = setTimeout(() => { child.kill(); reject(new Error('Stockfish stopped responding')); }, maxMs + 30000);
        onDeath = (e) => { clearTimeout(watchdog); reject(e); };
        onLine = (text) => {
          const info = parseInfo(text);
          if (info) lines[info.multipv - 1] = info;
          if (text.startsWith('bestmove')) { clearTimeout(watchdog); resolve({ lines, best: text.split(' ')[1] }); }
        };
        send(`setoption name MultiPV value ${multipv}`);
        send(`position fen ${fen}`);
        send(`go depth ${depth} movetime ${maxMs}`);
      }),
    };
    onLine = (l) => {
      if (l.startsWith('id name ')) name = l.slice(8);
      if (l === 'uciok') { send('setoption name Threads value 1'); send('setoption name Hash value 32'); send('isready'); }
      if (l === 'readyok') { clearTimeout(boot); ready(engine); }
    };
    send('uci');
  });
}
