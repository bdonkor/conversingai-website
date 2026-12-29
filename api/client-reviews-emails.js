/* /api/client-reviews-emails: stops or restarts the tips to one client. POST ?c=<client id>&k=<key from the email>[&on=1].
 * No sign-in and no same-site check, because mail programs call it themselves from their own "unsubscribe" button.
 * It is POST only, so a mail scanner that opens every link cannot stop the emails. */
import crypto from 'node:crypto';
import { sql, json, hash, isUuid, rateLimited } from './_client-reviews-shared.js';
import { stopKey } from './_client-reviews-tips.js';

export async function POST(request) {
  if (rateLimited(request, 'tips', 30, 600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const q = new URL(request.url).searchParams, id = q.get('c');
  try {
    if (!isUuid(id) || !crypto.timingSafeEqual(Buffer.from(hash(q.get('k'))), Buffer.from(hash(stopKey(id))))) return json(404, { ok: false, error: 'not_found' });
    const rows = await sql`update clients set tips_off = ${!q.has('on')} where id = ${id} returning id`;
    return rows.length ? json(200, { ok: true }) : json(404, { ok: false, error: 'not_found' });
  } catch (err) {
    console.error('tips switch failed:', err?.message);
    return json(500, { ok: false, error: 'server' });
  }
}
