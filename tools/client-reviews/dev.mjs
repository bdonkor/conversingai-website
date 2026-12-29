/* Local copy of the client reviews pages: static files, the /api functions, and a pretend mailbox, so no real email is sent.
   Needs tools/client-reviews/.local/db.txt holding the connection string of the TEST database branch, never the live one.
   Emails land in tools/client-reviews/.local/outbox.jsonl. To try it by hand, open /pretend-inbox for the emails and the sign-in codes. Run: node tools/client-reviews/dev.mjs, then open http://localhost:8091/client-reviews */
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(here, '../..'), local = path.join(here, '.local');
const outbox = path.join(local, 'outbox.jsonl');
fs.writeFileSync(outbox, '');
Object.assign(process.env, { CLIENT_REVIEWS_DATABASE_URL: fs.readFileSync(path.join(local, 'db.txt'), 'utf8').trim(), CLIENT_REVIEWS_OWNER: 'owner@example.com',
  SMTP_HOST: '127.0.0.1', SMTP_PORT: '2526', SMTP_USER: 'sender@example.com', SMTP_PASS: 'x', CLIENT_REVIEWS_SMTP_PASS: 'y',
  PAYSTACK_SECRET_KEY: 'sk_test_pretend', CRON_SECRET: 'pretend' });

/* A pretend Paystack and exchange rate, so no real money or outside service is used.
   POST /pretend/<reference>?status=success&amount=1&currency=USD decides what "Paystack" will say. */
const pretend = new Map(), realFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  const u = String(url);
  if (u.includes('open.er-api.com')) return Response.json({ result: 'success', rates: { GHS: 12.03 } });
  if (!u.startsWith('https://api.paystack.co')) return realFetch(url, o);
  if (u.endsWith('/transaction/initialize')) {
    const b = JSON.parse(o.body);
    pretend.set(b.reference, { status: 'abandoned', reference: b.reference, amount: b.amount, currency: b.currency, asked: b });
    return Response.json({ status: true, data: { authorization_url: `http://localhost:8091/pretend-checkout?pretend-paystack=${b.reference}` } });
  }
  const p = pretend.get(u.split('/').pop());
  return p ? Response.json({ status: true, data: p }) : Response.json({ status: false, message: 'Transaction reference not found' }, { status: 404 });
};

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
const api = { '/api/client-reviews': await import('../../api/client-reviews.js'), '/api/client-reviews-admin': await import('../../api/client-reviews-admin.js'),
  '/api/client-reviews-emails': await import('../../api/client-reviews-emails.js'),
  '/api/client-reviews-cron': await import('../../api/client-reviews-cron.js') };
/* For trying it by hand: a pretend payment page and inbox. */
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const page = (title, body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><link rel="stylesheet" href="/client-reviews/style.css"><main class="page narrow"><div class="panel stack"><h1>${title}</h1>${body}</div></main>`;
async function byHand(url) {
  const ref = url.searchParams.get('pretend-paystack');
  if (url.pathname === '/pretend-checkout') {
    const p = pretend.get(ref);
    if (!p) return page('Not found', '<p>Please start again.</p>');
    const back = `/client-reviews?reference=${esc(ref)}`;
    return page('Pretend Paystack', `<p>Practice only. No real money is used.</p><p class="price"><b>GH₵${(p.asked.amount / 100).toFixed(2)}</b></p><p>${esc(p.asked.metadata.plan)} plan, one ${esc(p.asked.metadata.period)}<br>${esc(p.asked.email)}</p>
      <div class="actions"><a class="btn" href="/pretend-pay?pretend-paystack=${esc(ref)}">Pay with pretend money</a><a class="btn ghost" href="${back}">Cancel</a></div>`);
  }
  if (url.pathname === '/pretend-pay') {
    if (pretend.has(ref)) pretend.get(ref).status = 'success';
    return { to: '/client-reviews?reference=' + encodeURIComponent(ref) };
  }
  if (url.pathname === '/pretend-end') {
    const { sql } = await import('../../api/_client-reviews-shared.js');
    await sql`update clients set paid_until = now(), notice = 1 where email = ${url.searchParams.get('email')} and paid_until is not null and email like '%@example.com'`;
    await api['/api/client-reviews-cron'].GET(new Request('http://localhost', { headers: { authorization: 'Bearer pretend' } }));
    return { to: '/client-reviews' };
  }
  if (url.pathname === '/pretend-inbox') {
    const all = fs.readFileSync(outbox, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).reverse().slice(0, 15);
    return page('Pretend inbox', '<p>Newest first. Refresh to see new emails.</p>' + (all.map((m) => {
      const code = m.subject.endsWith('is your sign-in code') && /\b(\d{6})\b/.exec(m.text.split('\n\n').slice(1).join('\n\n'))?.[1];
      return `<div class="row"><b>${esc(m.subject)}</b><br><small>To ${esc(m.to)}</small>${code ? `<p class="price"><b>${code}</b></p>` : ''}${m.subject.startsWith('Payment received')
        ? `<p><a class="btn ghost" href="/pretend-end?email=${encodeURIComponent(m.to)}">Make this plan end today</a></p>` : ''}</div>`;
    }).join('') || '<p>No emails yet.</p>'));
  }
  return null;
}
http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const hand = await byHand(url).catch((err) => page('Problem', esc(err.message)));
  if (hand?.to) { res.writeHead(302, { Location: hand.to }); return res.end(); }
  if (hand) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(hand); }
  if (url.pathname.startsWith('/pretend/')) {
    const p = pretend.get(url.pathname.split('/').pop());
    if (p) Object.assign(p, Object.fromEntries(url.searchParams), url.searchParams.has('amount') && { amount: Number(url.searchParams.get('amount')) });
    res.writeHead(p ? 200 : 404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(p || {}));
  }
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
}).listen(8091, 'localhost', () => console.log('ready on http://localhost:8091/client-reviews'));
