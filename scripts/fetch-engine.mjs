// Downloads the single-threaded "lite" Stockfish build (GPL-3.0) so the site serves it itself.
// If this fails, the app falls back to a slower Stockfish 10 from cdnjs.
import { mkdir, stat, writeFile } from 'node:fs/promises';

const base = 'https://github.com/nmrugg/stockfish.js/releases/download/v19.0.1/';
await mkdir('public/engine', { recursive: true });
// the engine script is CommonJS; this lets the server run it with Node although the project uses ES modules
await writeFile('public/engine/package.json', '{ "type": "commonjs" }\n');
for (const name of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  const target = `public/engine/${name}`;
  if (await stat(target).catch(() => null)) continue;
  try {
    const res = await fetch(base + name);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await writeFile(target, Buffer.from(await res.arrayBuffer()));
    console.log('Downloaded', name);
  } catch (e) {
    console.warn(`Could not download ${name}: ${e.message}. The CDN fallback engine will be used.`);
  }
}
