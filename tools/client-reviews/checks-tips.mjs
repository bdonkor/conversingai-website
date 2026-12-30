/* The welcome email and the tips until a client buys credits. Runs against dev.mjs in this folder, like checks-credits.mjs. */
import fs from 'node:fs';
import { neon } from '@neondatabase/serverless';
const B = 'http://localhost:8091', local = new URL('.local/', import.meta.url);
const db = neon(fs.readFileSync(new URL('db.txt', local), 'utf8').trim());      // the TEST branch
let bad = 0, n = 0;
const ip = `13.${Date.now() % 250}.${process.pid % 250}.1`, tag = 't' + Date.now().toString(36);
const ok = (what, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', what, JSON.stringify(got)); } };
const mail = (to, subject = '') => fs.readFileSync(new URL('outbox.jsonl', local), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).filter((m) => m.to === to && m.subject.includes(subject));
async function call(path, body, method = body ? 'POST' : 'GET', extra) {
  const r = await fetch(B + path, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip, ...(body && { origin: B }), ...extra } });
  return { s: r.status, d: await r.json().catch(() => null) };
}
const cron = () => call('/api/client-reviews-cron', null, 'GET', { authorization: 'Bearer pretend' });
const E = `tips${tag}@example.com`, F = `free${tag}@example.com`;

/* sign up: the welcome arrives once the code is right, not before */
const a = await call('/api/client-reviews-admin', { action: 'signup', name: 'Tips ' + tag, email: E });
ok('no welcome before the code', !mail(E, 'Welcome').length);
await call('/api/client-reviews-admin', { action: 'verify', id: a.d.id, code: /^(\d{6})/.exec(mail(E, 'sign-in code')[0].subject)[1] });
const [c] = await db`select id, slug from clients where email = ${E}`, w = mail(E, 'Welcome');
ok('one welcome', w.length === 1, w.length);
ok('welcome has the link, the account and the guide', [`/r/${c.slug}`, 'conversingai.com/client-reviews\n', `/client-reviews/guide?c=${c.slug}`].every((x) => w[0].text.includes(x)), w[0].text.slice(0, 900));
ok('sent from the info address', /^From: .*<info@conversingai\.com>/m.test(w[0].text), w[0].text.slice(0, 200));
ok('the owner still hears about it', mail('owner@example.com', 'New sign-up: Tips ' + tag).length === 1);
await db`insert into clients (slug, name, email, free, created_at) values (${'f' + tag}, 'Free', ${F}, true, now() - interval '30 days')`;

/* tips, one at a time */
const tips = () => mail(E).filter((m) => m.text.includes('Stop these tips')).length;
const age = (d) => db`update clients set created_at = now() - make_interval(days => ${d}), tip_at = tip_at - interval '3 days' where id = ${c.id}`;
const add = (k, status) => db`insert into reviews (client_id, status, name, rating, body, consent_at) select ${c.id}, ${status}, 'S', 5, 'Sample words only ' || g, now() from generate_series(1, ${k}::int) g`;
await cron();
ok('nothing on the first day', tips() === 0);
await age(2);
await Promise.all([cron(), cron()]);
ok('first tip once, even with two runs', tips() === 1 && mail(E, 'first review').length === 1, mail(E).map((m) => m.subject));
await cron();
ok('no second one the same day', tips() === 1);
await age(5); await cron();
ok('second tip', mail(E, 'on your website').length === 1 && tips() === 2);
const have = (k, b = 0) => db`update clients set credits = ${k}, bought = ${b}, used_notice = case when ${k}::int > 5 then 0 else used_notice end where id = ${c.id}`;
await age(9); await have(2); await cron();
ok('few left comes first', mail(E, '2 credits left').length === 1 && tips() === 3);
await age(9); await cron();
ok('then the third tip', mail(E, 'Three easy ways').length === 1 && tips() === 4);
await have(0); await add(1, 'new'); await age(10); await cron();
ok('all used', mail(E, 'You have used all your credits').length === 1 && mail(E, 'used all your')[0].text.includes('1 new review is waiting'), mail(E).map((m) => m.subject));

/* the stop link */
const m = mail(E, 'Three easy ways')[0].text, q = /client-reviews\/emails(\?c=[0-9a-f-]{36}&k=[0-9a-f]{32})/.exec(m)?.[1];
ok('one-click header', /List-Unsubscribe-Post: List-Unsubscribe=One-Click/.test(m) && /List-Unsubscribe:/.test(m));
ok('opening the link changes nothing', (await call('/api/client-reviews-emails' + q)).s === 405);
ok('wrong key refused', (await call('/api/client-reviews-emails' + q.slice(0, -4) + '0000', null, 'POST')).s === 404 && (await call('/api/client-reviews-emails?c=x', null, 'POST')).s === 404);
ok('stop works', (await call('/api/client-reviews-emails' + q, null, 'POST')).s === 200);
let was = tips();
await age(20); await cron();
ok('stopped means stopped', tips() === was);
await call('/api/client-reviews-emails' + q + '&on=1', null, 'POST'); await cron();
ok('on again: the credits tip', mail(E, 'How credits work').length === 1 && mail(E, 'How credits work')[0].text.includes('300 credits for $99') && tips() === was + 1);
await have(30, 25);
was = tips(); await age(40); await cron();
ok('no tips after paying', tips() === was);
await have(5, 25); await age(43); await cron(); await cron();
ok('a buyer hears once at 5 left', mail(E, '5 credits left').length === 1 && tips() === was + 1);
await have(0, 25); await age(46); await cron(); await age(49); await cron();
ok('and once at none, again after buying', mail(E, 'used all your').length === 2 && tips() === was + 2);
await have(0);
await cron();
ok('the last tip', mail(E, 'Is something stopping you').length === 1);
was = tips(); await age(60); await cron();
ok('then no more, ever', tips() === was);
ok('clients who need not pay get none', mail(F).length === 0);

await db`delete from clients where email in (${E}, ${F})`;
console.log(`${n - bad} of ${n} tips checks passed`);
process.exit(bad ? 1 : 0);
