/* /api/client-reviews-cron: once a day (see "crons" in vercel.json).
 * Finds payments that finished after the client closed the page, then sends a reminder
 * 5 days before the paid time ends, the invoice on the day it ends, and a note when the reviews come off the website.
 * Last come the tips for clients on the free trial (api/_client-reviews-tips.js). */
import crypto from 'node:crypto';
import { sql, json, hash } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';
import { sendTips } from './_client-reviews-tips.js';
import { settleOpen, openInvoice, planOf, planList, day, SITE } from './_client-reviews-billing.js';

const words = {
  1: (c) => ['Your reviews plan ends soon', `Your ${planOf(c.plan).name} plan is paid until ${day(c.paid_until)}. Renew before then to keep your reviews on your website.`],
  2: (c, i, ghs) => [`Invoice ${i.number}: renew your reviews plan`, `${planOf(i.plan).name} plan, one ${i.period}: $${i.usd}${ghs ? ` (GH₵${ghs} at today's rate)` : ''}.\nPlease pay by ${day(i.due_at)}.`,
    `Your paid time ends on ${day(c.paid_until)}. Your reviews stay on your website for 3 days after that.`],
  3: () => ['Your reviews are off your website', 'Your plan was not renewed, so your reviews no longer show and your review link is closed. Nothing was deleted. Renew at any time and everything comes back.'],
};

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  const sent = request.headers.get('authorization') || '';
  if (!secret || !crypto.timingSafeEqual(Buffer.from(hash(sent)), Buffer.from(hash('Bearer ' + secret)))) return json(401, { ok: false });
  try {
    const paid = await settleOpen();
    const due = await sql`select id, name, email, plan, paid_until, stage from (
        select *, case when paid_until >= date_trunc('day', now()) + interval '1 day' then 1 when paid_until > now() - interval '3 days' then 2 else 3 end as stage from clients
        where active and not free and paid_until < now() + interval '5 days' and paid_until > now() - interval '10 days') c
      where notice < stage limit 100`;
    let emails = 0;
    for (const c of due) {
      /* Take it first, so two runs cannot both send it. */
      const [mine] = await sql`update clients set notice = ${c.stage} where id = ${c.id} and notice < ${c.stage} and paid_until < now() + interval '5 days' returning id`;
      if (!mine) continue;
      const i = c.stage === 1 ? null : await openInvoice(c.id);
      if (c.stage === 2 && !i) continue;                         // paid a moment ago
      const plan = i && (await planList()).plans.find((p) => p.id === i.plan);
      const [heading, ...lines] = words[c.stage](c, i, plan && (i.period === 'year' ? plan.ghsYear : plan.ghs));
      const ok = await sendEmail({ to: c.email, subject: heading, heading, lines: [`Hello ${c.name},`, ...lines],
        button: { label: i ? 'Pay the invoice' : 'Renew my plan', url: SITE + '/client-reviews' }, footer: 'You get this email because your website shows customer reviews with Conversing AI.' });
      if (ok) emails++;
      else await sql`update clients set notice = ${c.stage - 1} where id = ${c.id} and notice = ${c.stage}`;
    }
    await sql`delete from sessions where expires_at < now()`;
    const tips = await sendTips();
    return json(200, { ok: true, paid, emails, tips });
  } catch (err) {
    console.error('client reviews cron failed:', err?.message);
    return json(500, { ok: false });
  }
}
