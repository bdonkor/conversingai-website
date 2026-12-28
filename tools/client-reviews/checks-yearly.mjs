/* Paying for a year. Runs against dev.mjs in this folder, like checks-plans.mjs. */
import fs from 'node:fs';
import { neon } from '@neondatabase/serverless';
const B = 'http://localhost:8091', local = new URL('.local/', import.meta.url);
const db = neon(fs.readFileSync(new URL('db.txt', local), 'utf8').trim());      // the TEST branch
let bad = 0, n = 0, ip = 1;
const run = `12.${Date.now() % 250}.${process.pid % 250}.`, tag = 'y' + Date.now().toString(36);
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
const E = `year${tag}@example.com`;

const pl = (await call('/api/client-reviews?plans')).d.plans;
ok('yearly is ten months', pl.every((p) => p.year === p.usd * 10) && pl[0].ghsYear === 2286 && pl[1].ghsYear === 6015, pl);
const { c } = await enter({ action: 'signup', name: 'Year Shop ' + tag, email: E });
ok('strange period refused', (await admin({ action: 'pay', plan: 'starter', period: 'decade' }, c)).s === 400);

const r1 = refOf((await admin({ action: 'pay', plan: 'starter', period: 'year' }, c)).d);
ok('asked for the yearly price', (await pretend(r1, '')).d.amount === 228600);
await pretend(r1, 'status=success&amount=22900');
ok('a month of money does not buy a year', (await confirm(r1)).d.payment === 'failed' && (await admin(null, c)).d.billing.state === 'trial');
await pretend(r1, 'amount=228600');
await Promise.all([confirm(r1), confirm(r1), confirm(r1)]);
const y = (await admin(null, c)).d;
ok('one year, once', !y.locked && days(y.billing.paid_until) > 364 && days(y.billing.paid_until) < 366.5, y.billing);

/* the last day: one invoice in the workspace and one by email, for what they paid last time */
ok('no invoice before the last day', y.billing.invoice === null);
await db`update clients set paid_until = now() + interval '30 seconds' where email = ${E}`;
await Promise.all([cron('pretend'), cron('pretend'), admin(null, c), admin(null, c)]);
const last = (await admin(null, c)).d, inv = last.billing.invoice;
ok('invoice in the workspace', !last.locked && inv && /^CR-\d{4,}$/.test(inv.number) && inv.usd === 190 && inv.period === 'year' && inv.plan === 'starter', last.billing);
ok('only one, and one email', (await db`select 1 from invoices where email = ${E}`).length === 1 && mail(E, 'Invoice ' + inv.number).length === 1 && mail(E, 'Invoice').length === 1);
ok('email has the amounts', /\$190/.test(mail(E, 'Invoice')[0].text) && /2286/.test(mail(E, 'Invoice')[0].text));
const other = await enter({ action: 'signup', name: 'Nosy ' + tag, email: 'n' + E });
ok('nobody else sees it', !JSON.stringify((await admin(null, other.c)).d).includes(inv.number));
const ri = refOf((await admin({ action: 'pay', plan: inv.plan, period: inv.period }, c)).d);
await pretend(ri, 'status=success'); await confirm(ri);
const after = (await admin(null, c)).d;
ok('paid: invoice closed, another year', after.billing.invoice === null && days(after.billing.paid_until) > 364 && (await db`select status from invoices where email = ${E}`)[0].status === 'paid', after.billing);

const r2 = refOf((await admin({ action: 'pay', plan: 'starter' }, c)).d);
ok('no period means a month', (await pretend(r2, '')).d.amount === 22900);
await pretend(r2, 'status=success'); await confirm(r2);
const m = (await admin(null, c)).d;
ok('a month is added on top', days(m.billing.paid_until) > 391 && days(m.billing.paid_until) < 398, m.billing);

const r3 = refOf((await admin({ action: 'pay', plan: 'unlimited', period: 'year' }, c)).d);
await pretend(r3, 'status=success'); await confirm(r3);
const u = (await admin(null, c)).d, want = 365 + days(m.billing.paid_until) * 19 / 50;
ok('upgrade keeps the value of days left', u.billing.plan === 'unlimited' && Math.abs(days(u.billing.paid_until) - want) < 2, [days(u.billing.paid_until), want]);

await cron('pretend');
ok('no reminder a year early', mail(E, 'ends soon').length === 0);

/* tidy: only what this run made */
await db`delete from payments where email = ${E}`;
await db`delete from invoices where email = ${E}`;
await db`delete from clients where email in (${E}, ${'n' + E})`;
console.log(`${n - bad} of ${n} yearly checks passed`);
process.exit(bad ? 1 : 0);
