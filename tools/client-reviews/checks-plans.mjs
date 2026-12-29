/* Sign-up, free trial, payment, limits and reminders. Runs against dev.mjs in this folder, which pretends to be Paystack.
   The important part: nobody gets past the 20 free reviews without a real, complete payment, and one payment buys one month only. */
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
const days = (d) => (new Date(d) - Date.now()) / 86400_000;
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
ok('prices in cedis', pl.d.ready && pl.d.plans[0].ghs === 229 && pl.d.plans[1].ghs === 602, pl.d);
ok('no name', (await admin({ action: 'signup', email: E })).d.error === 'client_name');
ok('bad email', (await admin({ action: 'signup', name, email: 'x' })).d.error === 'email_address');
const pre = await admin({ action: 'signup', name, email: 'never' + E });
ok('no account before the code', pre.s === 200 && !(await db`select 1 from clients where email = ${'never' + E}`).length);
const { v, c } = await enter({ action: 'signup', name, email: E, website: 'example.com' });
ok('signed up', v.s === 200 && v.d.created === true, v.d);
ok('owner told of sign-up', mail('owner@example.com', name).length === 1);
const first = await admin(null, c);
ok('new client is NOT the owner and is on the trial', !first.d.locked && !first.d.owner && !first.d.clients && first.d.billing.state === 'trial' && first.d.billing.limit === 20 && first.d.client.slug === slug, first.d);
const id = first.d.client.id;
const review = (o) => ({ client: slug, rating: 5, body: 'Sample words for a test review only. ' + Math.random(), name: 'Sample', consent: true, ...o });
await db`insert into reviews (client_id, status, name, rating, body, consent_at) select ${id}, 'live', 'Sample ' || i, 5, 'Sample review ' || i, now() from generate_series(1, 19) i`;
for (let i = 0; i < 3; i++) await call('/api/client-reviews', review());
const tr = (await call('/api/client-reviews-admin?status=new', null, c)).d.reviews.map((r) => r.id);
ok('trial: 20th approved', tr.length === 3 && (await admin({ action: 'approve', id: tr[0] }, c)).s === 200);
ok('trial: 21st refused', (await admin({ action: 'approve', id: tr[1] }, c)).d.error === 'limit' && (await admin({ action: 'hide', id: tr[1] }, c)).d.error === 'limit');
ok('trial: the 20 show, the 21st does not', (await see(slug)).d.reviews.length === 20);
ok('trial: customers can still send', (await call('/api/client-reviews', review())).s === 200);
ok('trial: a deleted one makes room', (await admin({ action: 'delete', id: tr[0] }, c)).s === 200 && (await admin({ action: 'approve', id: tr[1] }, c)).s === 200);
await db`delete from reviews where client_id = ${id}`;
for (const action of ['save-client', 'switch']) ok('client cannot ' + action, (await admin({ action, id: first.d.client.id, on: true, free: true, name, email: E, color: '#000000' }, c)).s === 403);
await admin({ action: 'save-profile', name, website: 'example.org', color: '#0b4aea', free: true, plan: 'unlimited', paid_until: '2099-01-01', email: 'h@example.com', slug: 'h' }, c);
const prof = await admin(null, c);
ok('own details saved, nothing else', prof.d.billing.state === 'trial' && prof.d.client.color === '#0b4aea' && prof.d.client.website === 'https://example.org/' && prof.d.client.slug === slug
  && (await db`select 1 from clients where email = ${E} and not free and plan is null and paid_until is null`).length === 1, prof.d);

/* payment */
ok('pay needs sign in', (await admin({ action: 'pay', plan: 'starter' })).s === 401);
ok('unknown plan', (await admin({ action: 'pay', plan: 'gold' }, c)).s === 400);
const p1 = await admin({ action: 'pay', plan: 'starter' }, c), r1 = refOf(p1.d), asked = (await pretend(r1, '')).d.asked;
ok('Paystack asked for the right money', asked.amount === 22900 && asked.currency === 'GHS' && asked.email === E && asked.callback_url === B + '/client-reviews', asked);
const locked = async () => { const b = (await admin(null, c)).d.billing; return b.state === 'trial' && b.plan === null && b.limit === 20; };
ok('not finished', (await confirm(r1)).d.payment === 'failed' && await locked());
await pretend(r1, 'status=success&amount=100');
ok('too little money refused', (await confirm(r1)).d.payment === 'failed' && await locked());
await pretend(r1, 'amount=22900&currency=NGN');
ok('other currency refused', (await confirm(r1)).d.payment === 'failed' && await locked());
await pretend(r1, 'currency=GHS&reference=cr-other');
ok('other reference refused', (await confirm(r1)).d.payment === 'failed' && await locked());
ok('made-up reference', (await confirm('cr-' + crypto.randomUUID())).d.payment === 'unknown' && (await confirm("x' or 1=1")).d.payment === 'unknown');
await pretend(r1, 'reference=' + r1);
const five = await Promise.all([1, 2, 3, 4, 5].map(() => confirm(r1)));
const paid = await admin(null, c);
ok('paid: open', five.every((x) => x.d.payment === 'paid') && !paid.d.locked && paid.d.billing.plan === 'starter' && paid.d.billing.limit === 1000, paid.d);
ok('one payment, one month', days(paid.d.billing.paid_until) > 27 && days(paid.d.billing.paid_until) < 31.5, paid.d.billing);
ok('one receipt, one note to owner', mail(E, 'Payment received').length === 1 && mail('owner@example.com', name + ' paid').length === 1);
ok('review page open', (await see(slug)).s === 200);

/* 1,000 reviews */
await db`insert into reviews (client_id, status, name, rating, body, consent_at, submitted_at) select ${id}, case when i <= 950 then 'live' else 'hidden' end, 'Sample ' || i, 5, 'Sample review ' || i, now(), now() - interval '2 days' - i * interval '1 minute' from generate_series(1, 999) i`;
ip++;
for (let i = 0; i < 3; i++) await call('/api/client-reviews', review());
let l = await admin(null, c);
ok('new ones wait', l.d.counts.new === 3 && l.d.billing.used === 999, l.d.counts);
const [a, b, z] = l.d.reviews.map((r) => r.id);
ok('1000th approved', (await admin({ action: 'approve', id: a }, c)).s === 200);
ok('1001st refused', (await admin({ action: 'approve', id: b }, c)).d.error === 'limit' && (await admin({ action: 'hide', id: b }, c)).d.error === 'limit');
ok('hiding and showing old ones still works', (await admin({ action: 'hide', id: a }, c)).s === 200 && (await admin({ action: 'approve', id: a }, c)).s === 200);
ok('full: customers can still send', (await call('/api/client-reviews', review())).s === 200);
const seen = new Set();
const pages = await Promise.all(Array.from({ length: 16 }, (_, i) => see(slug, '&from=' + i * 60)));
pages.forEach((p) => p.d.reviews.forEach((r) => seen.add(r.id)));
ok('last page says so', pages.every((p, i) => p.d.more === (i < 15)));
ok('visitors can reach every review', seen.size === 951, seen.size);
const pg = await call('/api/client-reviews-admin?status=live&from=950', null, c);
ok('client can reach every review', pg.d.reviews.length === 1 && pg.d.counts.live === 951, pg.d.counts);

/* upgrade; the browser never comes back from Paystack */
const r2 = refOf((await admin({ action: 'pay', plan: 'unlimited' }, c)).d);
await pretend(r2, 'status=success');
const up = await admin(null, c), left = days(up.d.billing.paid_until);
ok('found without coming back', up.d.billing.plan === 'unlimited' && up.d.billing.limit === null, up.d.billing);
ok('days left kept at their value', left > 38 && left < 43.5, left);
ok('no limit now', (await admin({ action: 'approve', id: b }, c)).s === 200 && (await admin({ action: 'approve', id: z }, c)).s === 200);

/* the month ends */
const set = (d) => db`update clients set paid_until = now() + ${d}::float8 * interval '1 day' where id = ${id}`;
ok('cron is private', (await cron()).s === 401 && (await cron('wrong')).s === 401);
await set(4);
await Promise.all([cron('pretend'), cron('pretend')]);
ok('one reminder before', mail(E, 'ends soon').length === 1, mail(E).map((m) => m.subject));
await set(-1);
await cron('pretend'); await cron('pretend');
ok('one invoice when it ends, still open', mail(E, 'Invoice CR-').length === 1 && (await see(slug)).s === 200 && (await admin(null, c)).d.billing.state === 'grace');
await set(-3.1);
await cron('pretend'); await cron('pretend');
const off = await admin(null, c);
ok('one when it goes off', mail(E, 'off your website').length === 1 && off.d.locked && off.d.billing.state === 'ended' && !off.d.reviews, off.d);
for (const action of ['approve', 'hide', 'delete']) ok('off: no ' + action, (await admin({ action, id: a }, c)).s === 402);
ok('off: closed to visitors', (await see(slug)).s === 404 && (await call('/api/client-reviews', review())).s === 404);
const back = await enter({ action: 'code', email: E });
ok('can still sign in to renew', (await admin(null, back.c)).d.locked === true);
const r3 = refOf((await admin({ action: 'pay', plan: 'starter' }, back.c)).d);
await pretend(r3, 'status=success');
await cron('pretend');
const again = await admin(null, back.c);
ok('paid for another plan: old invoice is replaced', off.d.billing.invoice.plan === 'unlimited' && again.d.billing.invoice === null && (await db`select status from invoices where client_id = ${id}`).map((x) => x.status).join() === 'replaced', off.d.billing.invoice);
ok('daily check finds it, everything is back', !again.d.locked && again.d.counts.live === 953 && days(again.d.billing.paid_until) < 31.5 && (await see(slug)).s === 200, again.d.billing);

/* accounts */
const twice = await enter({ action: 'signup', name: 'Other', email: E });
ok('signing up again just signs in', twice.v.d.created === false && (await admin(null, twice.c)).d.client.slug === slug, twice.v.d);
const two = await enter({ action: 'signup', name, email: 'b' + E });
const t = await admin(null, two.c);
ok('same name gets another link', t.d.client.slug === slug + '-2' && t.d.billing.state === 'trial', t.d);
const nosy = (await call('/api/client-reviews-admin?client=' + id, null, two.c)).d;
ok("cannot reach the first one's reviews", nosy.reviews.length === 0 && nosy.client.slug === slug + '-2');
const own = await enter({ action: 'signup', name: 'x', email: 'owner@example.com' });
const o = await admin(null, own.c);
ok('owner email stays the owner', o.d.owner && own.v.d.created === false && o.d.clients.find((x) => x.id === id).state === 'active');
ok('owner has nothing to pay', (await admin({ action: 'pay', plan: 'starter' }, own.c)).s === 403);
const save = (free) => admin({ action: 'save-client', id: t.d.client.id, name, email: 'b' + E, color: '#12224a', free }, own.c);
await save(true);
const fr = (await admin(null, two.c)).d.billing;
ok('owner gives free access, plans are offered', fr.state === 'free' && fr.limit === null && fr.ready && fr.plans.length === 2 && !fr.invoice, fr);
const upRef = refOf((await admin({ action: 'pay', plan: 'starter' }, two.c)).d);
ok('opening the payment page changes nothing', (await confirm(upRef)).d.payment === 'failed' && (await admin(null, two.c)).d.billing.state === 'free');
await pretend(upRef, `status=success&amount=22900&currency=GHS&reference=${upRef}`);
const upped = (await confirm(upRef)).d.payment, ub = (await admin(null, two.c)).d.billing;
ok('free account upgraded', upped === 'paid' && ub.state === 'active' && ub.plan === 'starter' && ub.limit === 1000 && days(ub.paid_until) > 27 && days(ub.paid_until) < 31.5, ub);
await save(true);
ok('free again', (await admin(null, two.c)).d.billing.state === 'free');
await db`update clients set plan = null, paid_until = null where id = ${t.d.client.id}`;
await save(false);
ok('and takes it back', (await admin(null, two.c)).d.billing.limit === 20);
await admin({ action: 'switch', id, on: false }, own.c);
const had = mail(E).length;
await admin({ action: 'signup', name, email: E });
ok('switched off: signing up does not get round it', mail(E).length === had && (await admin(null, back.c)).s === 401 && (await see(slug)).s === 404);

/* tidy: only what this run made */
await admin({ action: 'switch', id: t.d.client.id, on: false }, own.c);
for (const x of [id, t.d.client.id]) ok('delete', (await admin({ action: 'delete-client', id: x }, own.c)).s === 200);
ok('payment records are kept', (await db`select 1 from payments where email = ${E} and status = 'paid'`).length === 3);
await db`delete from payments where email in (${E}, ${'b' + E})`;
await db`delete from invoices where email = ${E}`;
console.log(`${n - bad} of ${n} plan checks passed`);
process.exit(bad ? 1 : 0);
