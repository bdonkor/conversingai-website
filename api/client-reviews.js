/* /api/client-reviews: what visitors use, on any website.
 *   GET ?c=<client>       approved reviews, newest first, 60 at a time (&from=60 for the next ones)
 *   GET ?plans            the plans and today's prices
 *   GET ?photo=<id>       photo on an approved review
 *   GET ?logo=<client>    the client's logo
 *   POST                  a customer sends a review from /r/<client>
 * A client who is switched off or has not paid looks the same as one who does not exist.
 */
import { sql, json, isUuid, isSlug, clean, sameSite, siteUrl, rateLimited, readImage, imageResponse, textOn } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';
import { planList } from './_client-reviews-billing.js';

const OPEN = { 'Access-Control-Allow-Origin': '*' };   // public data, read by the clients' own websites

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const missing = () => json(404, { ok: false, error: 'not_found' }, OPEN);
  try {
    if (q.has('plans')) return json(200, { ok: true, ...await planList() }, { 'Cache-Control': 'public, max-age=0, s-maxage=60' });
    if (q.has('photo')) {
      if (!isUuid(q.get('photo'))) return missing();
      const [row] = await sql`select encode(r.photo, 'base64') as image, r.photo_type as type
        from reviews r join clients c on c.id = r.client_id
        where r.id = ${q.get('photo')} and r.status = 'live' and is_open(c)`;
      return imageResponse(row, 'public, max-age=300');
    }
    const slug = q.get('logo') ?? q.get('c');
    if (!isSlug(slug)) return missing();
    if (q.has('logo')) {
      const [row] = await sql`select encode(logo, 'base64') as image, logo_type as type from clients where slug = ${slug} and is_open(clients)`;
      return imageResponse(row, 'public, max-age=300');
    }
    const [c] = await sql`select id, name, website, color, logo is not null as logo from clients where slug = ${slug} and is_open(clients)`;
    if (!c) return missing();
    const from = Math.min(Math.max(parseInt(q.get('from'), 10) || 0, 0), 1e6);
    const rows = await sql`select id, name, role, business, rating, body, submitted_at, photo is not null as photo
      from reviews where client_id = ${c.id} and status = 'live' order by submitted_at desc, id limit 61 offset ${from}`;
    const more = rows.length > 60, reviews = rows.slice(0, 60);
    return json(200, { ok: true, name: c.name, website: c.website, logo: c.logo, color: c.color, text: textOn(c.color), reviews, more },
      { ...OPEN, 'Cache-Control': 'public, max-age=0, s-maxage=30' });
  } catch (err) {
    console.error('public GET failed:', err?.message);
    return json(500, { ok: false, error: 'server' }, OPEN);
  }
}

export async function POST(request) {
  if (!sameSite(request)) return json(403, { ok: false, error: 'forbidden' });
  if (Number(request.headers.get('content-length')) > 400 * 1024) return json(413, { ok: false, error: 'too_large' });
  if (rateLimited(request, 'send', 10, 600_000)) return json(429, { ok: false, error: 'rate_limited' });
  let d;
  try { d = await request.json(); } catch { d = null; }
  if (!d || typeof d !== 'object') return json(400, { ok: false, error: 'bad_request' });
  if (d.leave_blank) return json(200, { ok: true });            // hidden field, only bots fill it in
  if (!isSlug(d.client)) return json(404, { ok: false, error: 'not_found' });

  const r = { rating: Number(d.rating), body: clean(d.body, 700), name: clean(d.name, 80), role: clean(d.role, 80), business: clean(d.business, 100) };
  const photo = readImage(d.photo);
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) return json(400, { ok: false, error: 'rating' });
  if (r.body.length < 20) return json(400, { ok: false, error: 'body' });
  if (!r.name) return json(400, { ok: false, error: 'name' });
  if (d.consent !== true) return json(400, { ok: false, error: 'consent' });
  if (photo === false) return json(400, { ok: false, error: 'photo' });

  let c, alerts;
  try {
    [c] = await sql`select id, email from clients where slug = ${d.client} and is_open(clients)`;
    if (!c) return json(404, { ok: false, error: 'not_found' });
    /* Anyone can reach the form, so cap a flood per client; the same text twice is a repeat tap. */
    const [seen] = await sql`select count(*)::int as n, coalesce(bool_or(body = ${r.body} and name = ${r.name}), false) as repeat
      from reviews where client_id = ${c.id} and submitted_at > now() - interval '1 day'`;
    if (seen.repeat) return json(200, { ok: true });
    if (seen.n >= 300) return json(429, { ok: false, error: 'rate_limited' });
    alerts = seen.n < 30;
    await sql`insert into reviews (client_id, name, role, business, rating, body, photo, photo_type, consent_at)
      values (${c.id}, ${r.name}, ${r.role}, ${r.business}, ${r.rating}, ${r.body},
        decode(${photo ? photo.data : null}, 'base64'), ${photo ? photo.type : null}, now())`;
  } catch (err) {
    console.error('review save failed:', err?.message);
    return json(500, { ok: false, error: 'server' });
  }
  /* The review is stored by now, so a failed alert must not look like a failed review. On a very busy day the emails stop, not the reviews. */
  if (alerts) await sendEmail({
    to: c.email, subject: `New review to approve from ${r.name.replace(/\n/g, ' ')}`, heading: 'You have a new review',
    lines: [`${r.name}${r.business ? ' from ' + r.business : ''} gave you ${r.rating} out of 5 stars.`, `"${r.body}"`,
      'It is not on your website yet. Sign in to approve it or keep it hidden.'],
    button: { label: 'Read and approve', url: siteUrl(request) + '/client-reviews' },
    footer: 'You get this email because your website shows customer reviews with Conversing AI.',
  });
  return json(200, { ok: true });
}
