/* Runs against dev.mjs in this folder. The important part: one client can never reach another client's reviews. */
import fs from 'node:fs';
const B = 'http://localhost:8091', box = new URL('.local/outbox.jsonl', import.meta.url);
let bad = 0, n = 0, ip = 1;
const run = `10.${Date.now() % 250}.${process.pid % 250}.`;   // each run has its own address, so the rate limits start fresh
const ok = (what, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', what, JSON.stringify(got)); } };
const mail = (to) => fs.readFileSync(box, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).filter((m) => m.to === to);
async function call(path, body, cookie, extra) {
  const r = await fetch(B + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', origin: B, 'x-forwarded-for': run + ip, ...(cookie && { cookie }), ...extra } });
  const type = r.headers.get('content-type') || '';
  return { s: r.status, h: r.headers, d: type.includes('json') ? await r.json() : (await r.arrayBuffer()).byteLength };
}
const admin = (b, c) => call('/api/client-reviews-admin', b, c);
async function signIn(email) {
  const a = await admin({ action: 'code', email });
  const code = /\b(\d{6})\b/.exec(mail(email).at(-1).text.split('\n\n').slice(1).join('\n\n'))[1];
  const wrong = await admin({ action: 'verify', id: a.d.id, code: code === '111111' ? '222222' : '111111' });
  ok('wrong code refused', wrong.s === 400, wrong);
  const v = await admin({ action: 'verify', id: a.d.id, code });
  ok('sign in ' + email, v.s === 200, v);
  const again = await admin({ action: 'verify', id: a.d.id, code });
  ok('code works once', again.s === 400, again);
  const set = v.h.get('set-cookie');
  ok('cookie flags', /HttpOnly; Secure; SameSite=Strict/.test(set), set);
  return set.split(';')[0];
}
const tag = Date.now().toString(36);
const A = `a${tag}@example.com`, Z = `z${tag}@example.com`, sa = 'shop-a-' + tag, sz = 'shop-z-' + tag;
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const review = (client, o) => ({ client, rating: 5, body: 'Sample words for a test review only. ' + Math.random(), name: 'Sample', consent: true, ...o });

/* signed out */
ok('list needs sign in', (await admin()).s === 401);
for (const action of ['save-client', 'approve', 'delete', 'switch', 'delete-client']) ok(action + ' needs sign in', (await admin({ action, id: crypto.randomUUID() })).s === 401);
ok('other sites refused', (await call('/api/client-reviews-admin', { action: 'code', email: 'owner@example.com' }, '', { origin: 'https://evil.example' })).s === 403);
const ghost = await admin({ action: 'code', email: 'nobody@example.com' });
ok('unknown email: same answer, no email', ghost.s === 200 && ghost.d.id && !mail('nobody@example.com').length, ghost);

/* owner */
const owner = await signIn('owner@example.com');
const add = (o) => admin({ action: 'save-client', name: 'Sample Shop', color: '#12224a', ...o }, owner);
const a = await add({ email: A.toUpperCase(), slug: sa, logo: png, website: 'example.com' }), z = await add({ email: Z, slug: sz, color: '#ffd400' });
ok('add clients', a.s === 200 && z.s === 200, [a, z]);
for (const [o, e] of [[{ email: 'x' + A, slug: sa }, 'slug_taken'], [{ email: A, slug: sa + 'x' }, 'email_taken'], [{ email: 'x' + A, slug: 'Bad Slug!' }, 'slug'],
  [{ email: 'owner@example.com', slug: 'q' }, 'owner_email'], [{ email: 'bad', slug: 'q' }, 'email_address'], [{ email: 'x' + A, slug: 'q', color: 'red' }, 'color'],
  [{ email: 'x' + A, slug: 'q', website: 'javascript:alert(1)' }, 'website'], [{ email: 'x' + A, slug: 'q', logo: 'data:image/svg+xml;base64,AAAA' }, 'photo']]) {
  const r = await add(o);
  ok('refuses ' + e, r.d.error === e, r.d);
}

/* customers */
ip++;
const pub = (b, h) => call('/api/client-reviews', b, '', h);
for (const [o, e] of [[{ rating: 9 }, 'rating'], [{ body: 'short' }, 'body'], [{ name: ' ' }, 'name'], [{ consent: 'yes' }, 'consent'], [{ photo: 'data:text/html;base64,AAAA' }, 'photo']]) {
  const r = await pub(review(sa, o));
  ok('form refuses ' + e, r.d.error === e, r.d);
}
ok('form: other sites refused', (await pub(review(sa), { origin: 'https://evil.example' })).s === 403);
ok('form: unknown client', (await pub(review('no-such-' + tag))).s === 404);
ok('bot is ignored', (await pub(review(sa, { name: 'Bot', leave_blank: 'x' }))).s === 200);
ip++;
const same = review(sa, { photo: png, name: '<img src=x onerror=alert(1)>' });
ok('review saved', (await pub(same)).s === 200);
ok('repeat tap', (await pub(same)).s === 200);
ok('review for Z', (await pub(review(sz, { name: 'Only Z' }))).s === 200);
ok('client is emailed, escaped', mail(A).length === 1 && !/<img src=x/.test(mail(A)[0].text.split(/<html/)[1]), mail(A).length);
const see = (slug) => call('/api/client-reviews?c=' + slug + '&v=' + Math.random());
const before = await see(sa);
ok('not public before approval', before.d.reviews.length === 0 && before.h.get('access-control-allow-origin') === '*', before.d);
ok('no private data in public answer', !JSON.stringify(before.d).includes('@') && !before.d.id, before.d);

/* client A signs in and must stay inside their own account */
const ca = await signIn(A), cz = await signIn(Z);
const la = await admin(null, ca), lz = await admin(null, cz);
ok('A sees own only', la.d.client.slug === sa && la.d.reviews.length === 1 && !la.d.owner && !la.d.clients, la.d);
const ra = la.d.reviews[0].id, rz = lz.d.reviews[0].id;
const peek = await call('/api/client-reviews-admin?client=' + z.d.id, null, ca);
ok('A asking for Z gets A', peek.d.client.slug === sa && !JSON.stringify(peek.d).includes('Only Z'), peek.d);
for (const action of ['approve', 'hide', 'delete']) ok('A cannot ' + action + ' Z', (await admin({ action, id: rz }, ca)).s === 409);
ok("Z cannot open A's photo", (await call('/api/client-reviews-admin?photo=' + ra, null, cz)).s === 404);
ok('A opens own photo', (await call('/api/client-reviews-admin?photo=' + ra, null, ca)).s === 200);
ok('photo private until approved', (await call('/api/client-reviews?photo=' + ra)).s === 404);
for (const action of ['save-client', 'switch', 'delete-client', 'welcome']) ok('A cannot ' + action, (await admin({ action, id: z.d.id, on: false, name: 'x', email: 'h@example.com', color: '#000000' }, ca)).s === 403);
ok('Z review untouched', (await admin(null, cz)).d.reviews[0].status === 'new');

/* approve, hide */
ok('A approves', (await admin({ action: 'approve', id: ra }, ca)).s === 200);
const live = await see(sa);
ok('now public', live.d.reviews.length === 1 && live.d.text === '#ffffff', live.d);
ok('photo now public', (await call('/api/client-reviews?photo=' + ra)).s === 200);
ok('logo', (await call('/api/client-reviews?logo=' + sa)).s === 200 && (await call('/api/client-reviews?logo=' + sz)).s === 404);
ok('dark text on yellow', (await see(sz)).d.text === '#000000');
ok('Z still shows none', (await see(sz)).d.reviews.length === 0);
ok('hide', (await admin({ action: 'hide', id: ra }, ca)).s === 200 && (await see(sa)).d.reviews.length === 0);
await admin({ action: 'approve', id: ra }, owner);

/* switch off */
ok('cannot delete while on', (await admin({ action: 'delete-client', id: a.d.id }, owner)).s === 409);
await admin({ action: 'switch', id: a.d.id, on: false }, owner);
ok('off: widget empty', (await see(sa)).s === 404);
ok('off: photo gone', (await call('/api/client-reviews?photo=' + ra)).s === 404);
ok('off: form closed', (await pub(review(sa))).s === 404);
ok('off: signed out', (await admin(null, ca)).s === 401);
const had = mail(A).length;
await admin({ action: 'code', email: A });
ok('off: no code sent', mail(A).length === had);
await admin({ action: 'switch', id: a.d.id, on: true }, owner);
ok('on again: reviews back', (await see(sa)).d.reviews.length === 1);

/* changed email signs the old person out; logout; guess limit */
await admin({ action: 'save-client', id: z.d.id, name: 'Z', email: 'new' + Z, color: '#ffd400' }, owner);
ok('old email signed out', (await admin(null, cz)).s === 401);
ip++;
const g = await admin({ action: 'code', email: A }), real = /\b(\d{6})\b/.exec(mail(A).at(-1).text.split('\n\n').slice(1).join('\n\n'))[1];
for (let i = 0; i < 5; i++) await admin({ action: 'verify', id: g.d.id, code: String((Number(real) + i + 1) % 1e6).padStart(6, '0') });
ok('locked after 5 guesses', (await admin({ action: 'verify', id: g.d.id, code: real })).s === 400);
/* asked three times: the first email still works, with spaces in it, and then every code is spent */
{
  const O = 'owner@example.com', codes = [], ids = [];
  for (let i = 0; i < 3; i++) { ids.push((await admin({ action: 'code', email: O })).d.id); codes.push(/^(\d{6}) is/.exec(mail(O).at(-1).subject)[1]); }
  const v = await admin({ action: 'verify', id: ids[2], code: ` ${codes[0].slice(0, 3)} ${codes[0].slice(3)} ` });
  ok('an earlier code still works', v.s === 200, v);
  ok('then all are spent', (await admin({ action: 'verify', id: ids[2], code: codes[2] })).s === 400 && (await admin({ action: 'verify', id: ids[1], code: codes[1] })).s === 400);
}
await admin({ action: 'logout' }, ca);
ok('logout', (await admin(null, ca)).s === 401);

/* tidy: only the two clients this run made */
for (const c of [a, z]) { await admin({ action: 'switch', id: c.d.id, on: false }, owner); ok('delete', (await admin({ action: 'delete-client', id: c.d.id }, owner)).s === 200); }
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
