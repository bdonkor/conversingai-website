/* /api/client-reviews-cron: once a day (see "crons" in vercel.json).
 * Finds payments that finished after the client closed the page, then sends renewal reminders:
 * 5 days before the paid time ends, when it ends, and when the reviews come off the website. */
import crypto from 'node:crypto';
import { sql, json, hash } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';
import { settleOpen, planOf, day, SITE } from './_client-reviews-billing.js';

const words = {
  1: (c) => ['Your reviews plan ends soon', `Your ${planOf(c.plan).name} plan is paid until ${day(c.paid_until)}. Renew before then to keep your reviews on your website.`],
  2: (c) => ['Your reviews plan has ended', `Your ${planOf(c.plan).name} plan ended on ${day(c.paid_until)}. Your reviews stay on your website for 3 more days, so there is still time to renew.`],
  3: () => ['Your reviews are off your website', 'Your plan was not renewed, so your reviews no longer show and your review link is closed. Nothing was deleted. Renew at any time and everything comes back.'],
};

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  const sent = request.headers.get('authorization') || '';
  if (!secret || !crypto.timingSafeEqual(Buffer.from(hash(sent)), Buffer.from(hash('Bearer ' + secret)))) return json(401, { ok: false });
  try {
    const paid = await settleOpen();
    const due = await sql`select id, name, email, plan, paid_until, stage from (
        select *, case when paid_until > now() then 1 when paid_until > now() - interval '3 days' then 2 else 3 end as stage from clients
        where active and not free and paid_until < now() + interval '5 days' and paid_until > now() - interval '10 days') c
      where notice < stage limit 100`;
    let emails = 0;
    for (const c of due) {
      /* Take it first, so two runs cannot both send it. */
      const [mine] = await sql`update clients set notice = ${c.stage} where id = ${c.id} and notice < ${c.stage} and paid_until < now() + interval '5 days' returning id`;
      if (!mine) continue;
      const [heading, line] = words[c.stage](c);
      const ok = await sendEmail({ to: c.email, subject: heading, heading, lines: [`Hello ${c.name},`, line],
        button: { label: 'Renew my plan', url: SITE + '/client-reviews' }, footer: 'You get this email because your website shows customer reviews with Conversing AI.' });
      if (ok) emails++;
      else await sql`update clients set notice = ${c.stage - 1} where id = ${c.id} and notice = ${c.stage}`;
    }
    await sql`delete from sessions where expires_at < now()`;
    return json(200, { ok: true, paid, emails });
  } catch (err) {
    console.error('client reviews cron failed:', err?.message);
    return json(500, { ok: false });
  }
}
