// The shared-database Worker served on :8787 for the browser test.
import { createServer } from 'node:http';
import { cloud } from '../cloud';

const c = cloud();
createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const x of req) chunks.push(x as Buffer);
  const r = await (await import('../../server-cf/worker')).default.fetch(new Request(`http://x${req.url}`, { method: req.method, body: chunks.length ? Buffer.concat(chunks).toString() : undefined, headers: req.headers as Record<string, string> }), c.env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
}).listen(8787);
