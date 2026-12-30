/* Sign-up, free credits, payment and using credits. Runs against dev.mjs in this folder, which pretends to be Paystack.
   The important part: nobody gets past the 5 free credits without a real, complete payment, one payment adds its credits once, and one credit puts up one review. */
import fs from 'node:fs';
import { neon } from '@neondatabase/serverless';
const B = 'http://localhost:8091', local = new URL('.local/', import.meta.url);
const db = neon(fs.readFileSync(new URL('db.txt', local), 'utf8').trim());      // the TEST branch
let bad = 0, n = 0, ip = 1;
const run = `11.${Date.now() % 250}.${process.pid % 250}.`, tag = Date.now().toString(36);
const ok = (what, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', what, JSON.stringify(got)); } };
const mail = (to, subject = '') => fs.readFileSync(new URL('outbox.jsonl', local), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).filter((m) => m.to === to && m.subject.includes(subject));
async function call(path, body, cookie, extra) {
  const r = await fetch(B + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', origin: B, 'x-forwarded-for': run + ip, ...(cookie && { cookie }), ...extra } });
  return { s: r.status, h: r.headers, d: await r.json().catch(() => null) };
}
const admin = (b, c) => call('/api/client-reviews-admin', b, c), see = (slug, q = '') => call(`/api/client-reviews?c=${slug}${q}&v=${Math.random()}`);
const pretend = (ref, q) => call(`/pretend/${ref}?${q}`), confirm = (reference) => admin({ action: 'confirm', reference });
const cron = (s) => call('/api/client-reviews-cron', null, '', s && { authorization: 'Bearer ' + s });
async function enter(body) {
  ip++;
  const a = await admin(body);
  const code = /\b(\d{6})\b/.exec(mail(body.email).at(-1).text.split('\n\n').slice(1).join('\n\n'))[1];
  const v = await admin({ action: 'verify', id: a.d.id, code });
  return { v, c: v.h.get('set-cookie')?.split(';')[0] };
}
const refOf = (d) => new URL(d.url).searchParams.get('pretend-paystack');
const E = `plan${tag}@example.com`, name = 'Plan Shop ' + tag, slug = 'plan-shop-' + tag;

/* sign-up */
const pl = await call('/api/client-reviews?plans');
ok('prices in cedis', pl.d.ready && pl.d.packs.map((p) => p.ghs).join() === '181,542,1191', pl.d);
ok('no name', (await admin({ action: 'signup', email: E })).d.error === 'client_name');
ok('bad email', (await admin({ action: 'signup', name, email: 'x' })).d.error === 'email_address');
const pre = await admin({ action: 'signup', name, email: 'never' + E });
ok('no account before the code', pre.s === 200 && !(await db`select 1 from clients where email = ${'never' + E}`).length);
const { v, c } = await enter({ action: 'signup', name, email: E, website: 'example.com' });
ok('signed up', v.s === 200 && v.d.created === true, v.d);
ok('owner told of sign-up', mail('owner@example.com', name).length === 1);
ok('welcome says 5 credits', mail(E, 'Welcome')[0].text.includes('5 free credits'));
const first = await admin(null, c);
ok('new client is NOT the owner and has 5 credits', !first.d.owner && !first.d.clients && first.d.billing.state === 'trial' && first.d.billing.credits === 5 && first.d.client.slug === slug, first.d);
const id = first.d.client.id;
const credits = async (x = c) => (await admin(null, x)).d.billing.credits;
const review = (o) => ({ client: slug, rating: 5, body: 'Sample words for a test review only. ' + Math.random(), name: 'Sample', consent: true, ...o });
const add = async (k) => (await db`insert into reviews (client_id, name, rating, body, consent_at) select ${id}, 'Sample ' || i, 5, 'Sample review ' || i, now() from generate_series(1, ${k}::int) i returning id`).map((r) => r.id);
const approve = (x, w = c) => admin({ action: 'approve', id: x }, w), hide = (x) => admin({ action: 'hide', id: x }, c), del = (x) => admin({ action: 'delete', id: x }, c);

/* using credits */
ok('customers can send', (await call('/api/client-reviews', review())).s === 200 && await credits() === 5);
const r = await add(9);
ok('approving uses one', (await approve(r[0])).s === 200 && await credits() === 4);
ok('approving again changes nothing', (await approve(r[0])).d.error === 'changed' && await credits() === 4);
ok('hide and show again is free', (await hide(r[0])).s === 200 && (await approve(r[0])).s === 200 && await credits() === 4);
ok('keeping a new one hidden is free', (await hide(r[1])).s === 200 && await credits() === 4);
ok('showing it for the first time uses one', (await approve(r[1])).s === 200 && await credits() === 3);
ok('deleting a new one is free', (await del(r[2])).s === 200 && await credits() === 3);
ok('deleting an approved one gives nothing back', (await del(r[1])).s === 200 && await credits() === 3);
const same = await Promise.all([1, 2, 3, 4].map(() => approve(r[3])));
ok('one review at the same moment: one credit', same.filter((x) => x.s === 200).length === 1 && await credits() === 2, same.map((x) => x.d));
const rush = await Promise.all(r.slice(4, 9).map((x) => approve(x)));
ok('five reviews, two credits: two go up', rush.filter((x) => x.s === 200).length === 2 && rush.filter((x) => x.d.error === 'credits').length === 3 && await credits() === 0, rush.map((x) => x.d));
const wait = r.slice(4, 9).filter((_, i) => rush[i].s !== 200);
ok('no credits: reviews stay on the website', (await see(slug)).d.reviews.length === 4);
ok('no credits: old ones still hide and show', (await hide(r[0])).s === 200 && (await approve(r[0])).s === 200);
ok('no credits: new ones still arrive', (await call('/api/client-reviews', review())).s === 200);
ok('no credits: hidden is not a way round', (await hide(wait[0])).s === 200 && (await approve(wait[0])).d.error === 'credits' && (await see(slug)).d.reviews.length === 4);

/* a client cannot give themselves anything */
for (const action of ['save-client', 'switch']) ok('client cannot ' + action, (await admin({ action, id, on: true, free: true, name, email: E, color: '#000000' }, c)).s === 403);
await admin({ action: 'save-profile', name, website: 'example.org', color: '#0b4aea', free: true, credits: 999, bought: 999, email: 'h@example.com', slug: 'h' }, c);
const prof = await admin(null, c);
ok('own details saved, nothing else', prof.d.billing.state === 'trial' && prof.d.billing.credits === 0 && prof.d.client.color === '#0b4aea' && prof.d.client.website === 'https://example.org/' && prof.d.client.slug === slug
  && (await db`select 1 from clients where email = ${E} and not free and bought = 0`).length === 1, prof.d);

/* payment */
ok('pay needs sign in', (await admin({ action: 'pay', pack: '25' })).s === 401);
ok('unknown pack', (await admin({ action: 'pay', pack: '5000' }, c)).s === 400 && (await admin({ action: 'pay', plan: 'starter' }, c)).s === 400);
const p1 = await admin({ action: 'pay', pack: '25', credits: 9999, amount: 1 }, c), r1 = refOf(p1.d), asked = (await pretend(r1, '')).d.asked;
ok('Paystack asked for the right money', asked.amount === 18100 && asked.currency === 'GHS' && asked.email === E && asked.callback_url === B + '/client-reviews', asked);
const none = async () => await credits() === 0;
ok('not finished', (await confirm(r1)).d.payment === 'failed' && await none());
await pretend(r1, 'status=success&amount=100');
ok('too little money refused', (await confirm(r1)).d.payment === 'failed' && await none());
await pretend(r1, 'amount=18100&currency=NGN');
ok('other currency refused', (await confirm(r1)).d.payment === 'failed' && await none());
await pretend(r1, 'currency=GHS&reference=cr-other');
ok('other reference refused', (await confirm(r1)).d.payment === 'failed' && await none());
ok('made-up reference', (await confirm('cr-' + crypto.randomUUID())).d.payment === 'unknown' && (await confirm("x' or 1=1")).d.payment === 'unknown');
await pretend(r1, 'reference=' + r1);
const five = await Promise.all([1, 2, 3, 4, 5].map(() => confirm(r1)));
const paid = await admin(null, c);
ok('paid once, 25 credits once', five.every((x) => x.d.payment === 'paid') && paid.d.billing.credits === 25 && paid.d.billing.state === 'paid', paid.d.billing);
ok('one receipt, one note to owner', mail(E, '25 credits added').length === 1 && mail('owner@example.com', name + ' bought 25').length === 1);
ok('a waiting review can go up', (await approve(wait[0])).s === 200 && await credits() === 24);
const r2 = refOf((await admin({ action: 'pay', pack: '100' }, c)).d);
await pretend(r2, 'status=success');
ok('found without coming back', await credits() === 124);
const r3 = refOf((await admin({ action: 'pay', pack: '300' }, c)).d);
await pretend(r3, 'status=success');
ok('daily check is private', (await cron()).s === 401 && (await cron('wrong')).s === 401);
await Promise.all([cron('pretend'), cron('pretend')]);
ok('daily check finds a payment, once', (await db`select credits, bought from clients where id = ${id}`).map((x) => [x.credits, x.bought].join()).join() === '424,425');

/* many reviews */
await db`insert into reviews (client_id, status, charged, name, rating, body, consent_at, submitted_at) select ${id}, 'live', true, 'Sample ' || i, 5, 'Sample review ' || i, now(), now() - interval '2 days' - i * interval '1 minute' from generate_series(1, 946) i`;
const seen = new Set(), pages = await Promise.all(Array.from({ length: 16 }, (_, i) => see(slug, '&from=' + i * 60)));
pages.forEach((p) => p.d.reviews.forEach((x) => seen.add(x.id)));
ok('visitors can reach every review', seen.size === 951 && pages.every((p, i) => p.d.more === (i < 15)), seen.size);
const pg = await call('/api/client-reviews-admin?status=live&from=950', null, c);
ok('client can reach every review', pg.d.reviews.length === 1 && pg.d.counts.live === 951, pg.d.counts);

/* tidy: only what this run made */
await db`delete from clients where id = ${id}`;
ok('payment records are kept', (await db`select 1 from payments where email = ${E} and status = 'paid'`).length === 3);
await db`delete from payments where email = ${E}`;
console.log(`${n - bad} of ${n} credit checks passed`);
process.exit(bad ? 1 : 0);
