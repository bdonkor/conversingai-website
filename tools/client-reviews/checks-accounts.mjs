/* Who may do what with credits: other clients, the owner, free accounts. Runs against dev.mjs in this folder, like checks-credits.mjs. */
import fs from 'node:fs';
import { neon } from '@neondatabase/serverless';
const B = 'http://localhost:8091', local = new URL('.local/', import.meta.url);
const db = neon(fs.readFileSync(new URL('db.txt', local), 'utf8').trim());      // the TEST branch
let bad = 0, n = 0, ip = 1;
const run = `14.${Date.now() % 250}.${process.pid % 250}.`, tag = 'a' + Date.now().toString(36);
const ok = (what, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', what, JSON.stringify(got)); } };
const mail = (to, subject = '') => fs.readFileSync(new URL('outbox.jsonl', local), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).filter((m) => m.to === to && m.subject.includes(subject));
async function call(path, body, cookie, extra) {
  const r = await fetch(B + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', origin: B, 'x-forwarded-for': run + ip, ...(cookie && { cookie }), ...extra } });
  return { s: r.status, h: r.headers, d: await r.json().catch(() => null) };
}
const admin = (b, c) => call('/api/client-reviews-admin', b, c), see = (slug, q = '') => call(`/api/client-reviews?c=${slug}${q}&v=${Math.random()}`);
async function enter(body) {
  ip++;
  const a = await admin(body);
  const code = /\b(\d{6})\b/.exec(mail(body.email).at(-1).text.split('\n\n').slice(1).join('\n\n'))[1];
  const v = await admin({ action: 'verify', id: a.d.id, code });
  return { v, c: v.h.get('set-cookie')?.split(';')[0] };
}
const E = `plan${tag}@example.com`, name = 'Plan Shop ' + tag, slug = 'plan-shop-' + tag;

const { c } = await enter({ action: 'signup', name, email: E });
const id = (await admin(null, c)).d.client.id;
await db`update clients set credits = 424, bought = 425 where id = ${id}`;
const waiting = (await db`insert into reviews (client_id, name, rating, body, consent_at) values (${id}, 'S', 5, 'Sample words', now()) returning id`)[0].id;
const credits = async (x = c) => (await admin(null, x)).d.billing.credits;
const review = (o) => ({ client: slug, rating: 5, body: 'Sample words for a test review only. ' + Math.random(), name: 'Sample', consent: true, ...o });
const approve = (x, w = c) => admin({ action: 'approve', id: x }, w);

/* accounts */
const twice = await enter({ action: 'signup', name: 'Other', email: E });
ok('signing up again just signs in', twice.v.d.created === false && (await admin(null, twice.c)).d.client.slug === slug && await credits() === 424, twice.v.d);
const two = await enter({ action: 'signup', name, email: 'b' + E });
const t = await admin(null, two.c), tid = t.d.client.id;
ok('same name gets another link', t.d.client.slug === slug + '-2' && t.d.billing.credits === 5, t.d);
const nosy = (await call('/api/client-reviews-admin?client=' + id, null, two.c)).d;
ok("cannot reach the first one's reviews", nosy.reviews.length === 0 && nosy.client.slug === slug + '-2');
ok("cannot approve the first one's review", (await approve(waiting, two.c)).d.error === 'changed' && await credits() === 424 && await credits(two.c) === 5);
const own = await enter({ action: 'signup', name: 'x', email: 'owner@example.com' });
const o = await admin(null, own.c), row = o.d.clients.find((x) => x.id === id);
ok('owner email stays the owner', o.d.owner && own.v.d.created === false && row.state === 'paid' && row.credits === 424 && row.bought === 425, row);
ok('owner has nothing to pay', (await admin({ action: 'pay', pack: '25' }, own.c)).s === 403);
ok("owner approving uses the client's credit", (await approve(waiting, own.c)).s === 200 && await credits() === 423);
const save = (free) => admin({ action: 'save-client', id: tid, name, email: 'b' + E, color: '#12224a', free }, own.c);
await save(true);
const fr = (await admin(null, two.c)).d.billing;
ok('owner gives free access: no limit, nothing to buy', fr.state === 'free' && fr.credits === null && !fr.packs && (await admin({ action: 'pay', pack: '25' }, two.c)).s === 409, fr);
const many = (await db`insert into reviews (client_id, name, rating, body, consent_at) select ${tid}, 'S', 5, 'Sample ' || i, now() from generate_series(1, 7) i returning id`).map((x) => x.id);
await Promise.all(many.map((x) => approve(x, two.c)));
ok('free account goes past 5', (await see(slug + '-2')).d.reviews.length === 7);
await save(false);
ok('and takes it back: 5 credits, reviews stay', await credits(two.c) === 5 && (await see(slug + '-2')).d.reviews.length === 7);
await admin({ action: 'switch', id, on: false }, own.c);
const had = mail(E).length;
await admin({ action: 'signup', name, email: E });
ok('switched off: signing up does not get round it', mail(E).length === had && (await admin(null, c)).s === 401 && (await see(slug)).s === 404 && (await call('/api/client-reviews', review())).s === 404);

/* tidy: only what this run made */
await admin({ action: 'switch', id: tid, on: false }, own.c);
for (const x of [id, tid]) ok('delete', (await admin({ action: 'delete-client', id: x }, own.c)).s === 200);
console.log(`${n - bad} of ${n} account checks passed`);
process.exit(bad ? 1 : 0);
