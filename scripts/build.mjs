// Bundles the app with esbuild and compiles Tailwind. `--serve` starts a local server.
import { createRequire } from 'node:module';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const { compile } = require('tailwindcss');

async function sources(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const all = await Promise.all(entries.map((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? readFile(join(dir, e.name), 'utf8') : '')));
  return all.flat();
}

async function build() {
  await rm('dist', { recursive: true, force: true });
  await mkdir('dist', { recursive: true });
  await cp('public', 'dist', { recursive: true });
  await cp('index.html', 'dist/index.html');
  await esbuild.build({ entryPoints: ['src/main.tsx'], bundle: true, minify: true, format: 'esm', target: 'es2022', jsx: 'automatic', outdir: 'dist', entryNames: 'app', chunkNames: 'chunks/[name]-[hash]', splitting: true, define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'none', nodePaths: process.env.NODE_PATH?.split(':') ?? [] });
  const root = dirname(require.resolve('tailwindcss/package.json'));
  const compiler = await compile(await readFile('src/styles.css', 'utf8'), {
    base: process.cwd(),
    loadStylesheet: async (id, base) => ({ base, path: join(root, 'index.css'), content: await readFile(join(root, id === 'tailwindcss' ? 'index.css' : id), 'utf8') }),
  });
  const candidates = new Set((await sources('src')).join('\n').split(/[\s"'`{}<>;]+|\$\{/));
  await writeFile('dist/app.css', compiler.build([...candidates]));
  // the entry files keep their names: a content stamp stops browsers from showing yesterday's version
  const stamp = async (name) => createHash('sha256').update(await readFile(`dist/${name}`)).digest('hex').slice(0, 8);
  let page = await readFile('dist/index.html', 'utf8');
  for (const name of ['app.js', 'app.css']) page = page.replace(`"${name}"`, `"${name}?v=${await stamp(name)}"`);
  await writeFile('dist/index.html', page);
  // offline copy: the page, its stamped entry files, the chunks, the images; Stockfish is cached when first used
  const list = async (dir) => (await readdir(`dist/${dir}`)).map((f) => `${dir}/${f}`);
  const files = ['./', 'index.html', 'manifest.webmanifest', 'favicon.png', 'icon-192.png', 'icon-512.png', 'fonts/archivo.woff',
    ...['app.js', 'app.css'].map((n) => page.match(new RegExp(`"(${n.replace('.', '\\.')}\\?v=[0-9a-f]+)"`))[1]),
    ...(await list('chunks')), ...(await list('brand')),
    // the default pieces (the other sets are kept the first time they are shown)
    ...(await list('pieces/cburnett'))];
  const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 10);
  const sw = (await readFile('dist/sw.js', 'utf8')).replace("'__VERSION__'", `'${version}'`).replace('= __FILES__;', `= ${JSON.stringify(files)};`);
  await writeFile('dist/sw.js', sw);
  console.log('Built dist/');
}

await build();

if (process.argv.includes('--serve')) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
  createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join('dist', path === '/' ? 'index.html' : path);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404).end('Not found'); }
  }).listen(5173, () => console.log('http://localhost:5173'));
}
