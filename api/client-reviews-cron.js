/* /api/client-reviews-cron: once a day (see "crons" in vercel.json).
 * Finds payments that finished after the client closed the page, then sends the tips and
 * the "few credits left" emails (api/_client-reviews-tips.js). */
import crypto from 'node:crypto';
import { sql, json, hash } from './_client-reviews-shared.js';
import { sendTips } from './_client-reviews-tips.js';
import { settleOpen } from './_client-reviews-billing.js';

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  const sent = request.headers.get('authorization') || '';
  if (!secret || !crypto.timingSafeEqual(Buffer.from(hash(sent)), Buffer.from(hash('Bearer ' + secret)))) return json(401, { ok: false });
  try {
    const paid = await settleOpen();
    await sql`delete from sessions where expires_at < now()`;
    const tips = await sendTips();
    return json(200, { ok: true, paid, tips });
  } catch (err) {
    console.error('client reviews cron failed:', err?.message);
    return json(500, { ok: false });
  }
}
