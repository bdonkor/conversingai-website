/* Local copy of the client reviews pages: static files, the /api functions, and a pretend mailbox, so no real email is sent.
   Needs tools/client-reviews/.local/db.txt holding the connection string of the TEST database branch, never the live one.
   Emails land in tools/client-reviews/.local/outbox.jsonl. Run: node tools/client-reviews/dev.mjs, then open http://localhost:8091/client-reviews */
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(here, '../..'), local = path.join(here, '.local');
const outbox = path.join(local, 'outbox.jsonl');
fs.writeFileSync(outbox, '');
Object.assign(process.env, { CLIENT_REVIEWS_DATABASE_URL: fs.readFileSync(path.join(local, 'db.txt'), 'utf8').trim(), CLIENT_REVIEWS_OWNER: 'owner@example.com',
  SMTP_HOST: '127.0.0.1', SMTP_PORT: '2526', SMTP_USER: 'sender@example.com', SMTP_PASS: 'x' });

net.createServer((s) => {
  let data = null, to = '', buf = '';
  s.write('220 test\r\n');
  s.on('error', () => {});
  s.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const l = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (data !== null) {
        if (l !== '.') { data += l + '\n'; continue; }
        const text = data.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
        fs.appendFileSync(outbox, JSON.stringify({ to, subject: /^Subject: (.*)$/m.exec(text)?.[1], text }) + '\n');
        data = null;
        s.write('250 ok\r\n');
      } else if (/^EHLO/i.test(l)) s.write('250-test\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH/i.test(l)) s.write('235 ok\r\n');
      else if (/^RCPT TO:<(.*)>/i.test(l)) { to = RegExp.$1; s.write('250 ok\r\n'); }
      else if (/^DATA/i.test(l)) { data = ''; s.write('354 go\r\n'); }
      else if (/^QUIT/i.test(l)) s.end('221 bye\r\n');
      else s.write('250 ok\r\n');
    }
  });
}).listen(2526, '127.0.0.1');

const rules = JSON.parse(fs.readFileSync(path.join(here, '../../vercel.json'), 'utf8')).headers;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' };
const api = { '/api/client-reviews': await import('../../api/client-reviews.js'), '/api/client-reviews-admin': await import('../../api/client-reviews-admin.js') };
http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (api[url.pathname]) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const fn = api[url.pathname][req.method];
    const r = fn ? await fn(new Request(url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined })) : new Response('', { status: 405 });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let p = url.pathname;
  const headers = {};
  for (const h of rules) if (new RegExp(`^${h.source}$`).test(p)) for (const x of h.headers) headers[x.key] = x.value;
  if (/^\/r\/[^/]+$/.test(p)) p = '/client-reviews/form';
  if (!path.extname(p)) p += '.html';
  const file = path.join(pub, path.normalize(p));
  if (!file.startsWith(pub) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { ...headers, 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
}).listen(8091, () => console.log('ready on http://localhost:8091/client-reviews'));
