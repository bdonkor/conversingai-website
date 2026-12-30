/* /api/reviews — the public half of the review system.
 *
 *   GET                 approved reviews, for the homepage
 *   GET  ?photo=<id>    photo of an approved review
 *   GET  ?token=<t>     what a review link is for, so the form can greet the client
 *   POST                a client sends their review: once per personal link, or
 *                       without a token from the open link, /review
 *
 * Nothing sent here appears on the site until someone approves it in /admin.
 */
import crypto from 'node:crypto';
import { sql, json, isUuid, clean, cleanUrl, sameSite, siteUrl, rateLimited, photoResponse } from './_reviews-shared.js';
import { sendSimpleEmail } from './_lead-email.js';

const MAX_PHOTO = 200 * 1024;   // the form shrinks photos to about 30 KB first
const isToken = (t) => /^[A-Za-z0-9_-]{20,40}$/.test(String(t));

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  try {
    if (q.has('photo')) {
      if (!isUuid(q.get('photo'))) return json(404, { ok: false, error: 'not_found' });
      const [row] = await sql`select encode(photo, 'base64') as photo, photo_type from reviews
        where id = ${q.get('photo')} and status = 'live'`;
      return photoResponse(row, 'public, max-age=300');
    }
    if (q.has('token')) {
      if (rateLimited(request, 'open', 60, 600_000)) return json(429, { ok: false, error: 'rate_limited' });
      const [row] = isToken(q.get('token')) ? await sql`select status, client_name, business, website, work
        from reviews where token = ${q.get('token')}` : [];
      if (!row) return json(404, { ok: false, error: 'not_found' });
      if (row.status !== 'sent') return json(200, { ok: true, done: true });
      return json(200, { ok: true, done: false, name: row.client_name, business: row.business, website: row.website, work: row.work });
    }
    const rows = await sql`select id, name, role, business, website, work, kind, rating, body, submitted_at,
        photo is not null as photo, count(*) over ()::int as total, avg(rating) over ()::float8 as average
      from reviews where status = 'live' order by submitted_at desc limit 60`;
    const { total = 0, average = null } = rows[0] || {}, reviews = rows.map(({ total: t, average: a, ...r }) => r);
    return json(200, { ok: true, total, average, reviews }, { 'Cache-Control': 'public, max-age=0, s-maxage=20' });
  } catch (err) {
    console.error('reviews GET failed:', err?.message);
    return json(500, { ok: false, error: 'server' });
  }
}

/** The photo arrives as a data URL. Returns null when there is none, false when it is not a usable image. */
function readPhoto(v) {
  if (!v) return null;
  const m = /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(v));
  const b = m && Buffer.from(m[1], 'base64');
  if (!b || b.length > MAX_PHOTO) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { data: b.toString('base64'), type: 'image/jpeg' };
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return { data: b.toString('base64'), type: 'image/png' };
  return false;
}

export async function POST(request) {
  if (!sameSite(request)) return json(403, { ok: false, error: 'forbidden' });
  if (Number(request.headers.get('content-length')) > 400 * 1024) return json(413, { ok: false, error: 'too_large' });
  if (rateLimited(request, 'send', 10, 600_000)) return json(429, { ok: false, error: 'rate_limited' });

  let d;
  try { d = await request.json(); } catch { d = null; }
  if (!d || typeof d !== 'object') return json(400, { ok: false, error: 'bad_request' });

  const r = {
    rating: Number(d.rating), body: clean(d.body, 700), name: clean(d.name, 80),
    role: clean(d.role, 80), business: clean(d.business, 100), website: cleanUrl(d.website),
  };
  const photo = readPhoto(d.photo);
  const open = d.token === '' || d.token == null;
  if (open && d.leave_blank) return json(200, { ok: true });   // hidden field, only bots fill it in
  if (!open && !isToken(d.token)) return json(404, { ok: false, error: 'not_found' });
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) return json(400, { ok: false, error: 'rating' });
  if (r.body.length < 20) return json(400, { ok: false, error: 'body' });
  if (!r.name) return json(400, { ok: false, error: 'name' });
  if (clean(d.website, 200) && !r.website) return json(400, { ok: false, error: 'website' });
  if (d.consent !== true) return json(400, { ok: false, error: 'consent' });
  if (photo === false) return json(400, { ok: false, error: 'photo' });

  try {
    if (open) {
      /* Anyone can reach this form, so cap a flood; the same text twice is a repeat tap. */
      const [seen] = await sql`select count(*)::int as n, coalesce(bool_or(body = ${r.body} and name = ${r.name}), false) as repeat
        from reviews where open_link and submitted_at > now() - interval '1 day'`;
      if (seen.repeat) return json(200, { ok: true });
      if (seen.n >= 40) return json(429, { ok: false, error: 'rate_limited' });
      await sql`insert into reviews (token, open_link, status, client_name, business, website, work, name, role, rating, body,
          photo, photo_type, consent_at, submitted_at)
        values (${crypto.randomBytes(18).toString('base64url')}, true, 'new', ${r.name}, ${r.business}, ${r.website},
          ${clean(d.work, 80)}, ${r.name}, ${r.role}, ${r.rating}, ${r.body},
          decode(${photo ? photo.data : null}, 'base64'), ${photo ? photo.type : null}, now(), now())`;
    } else {
      /* "status = 'sent'" makes this once only, even if the button is tapped twice. */
      const [row] = await sql`update reviews set status = 'new', rating = ${r.rating}, body = ${r.body}, name = ${r.name},
          role = ${r.role}, business = ${r.business}, website = ${r.website},
          photo = decode(${photo ? photo.data : null}, 'base64'), photo_type = ${photo ? photo.type : null},
          consent_at = now(), submitted_at = now()
        where token = ${d.token} and status = 'sent' returning id`;
      if (!row) return json(409, { ok: false, error: 'used' });
    }
  } catch (err) {
    console.error('review save failed:', err?.message);
    return json(500, { ok: false, error: 'server' });
  }

  /* The review is safely stored by now, so a failed alert must not look like a failed review. */
  await sendSimpleEmail({
    subject: `New review to approve: ${r.name}${r.business ? ', ' + r.business : ''}`,
    heading: 'You have a new review',
    lines: [`${r.name}${r.business ? ' from ' + r.business : ''} gave you ${r.rating} out of 5 stars.`, `"${r.body}"`,
      'It is not on the website yet. Open the admin page to approve it or keep it hidden.'],
    button: { label: 'Open admin', url: siteUrl(request) + '/admin' },
  });
  return json(200, { ok: true });
}
