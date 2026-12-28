/* /api/client-reviews-admin: the signed-in half (page: /client-reviews).
 * Two kinds of sign-in, both with a 6-digit code sent by email:
 *   owner   CLIENT_REVIEWS_OWNER, or info@conversingai.com; adds clients, switches them off, sees everyone
 *   client  the email saved on their account; sees only their own reviews
 * Every review query is limited by a client id that comes from the session.
 * Only the owner may name a different client.
 */
import crypto from 'node:crypto';
import { sql, json, hash, isUuid, isSlug, isEmail, clean, cleanUrl, sameSite, siteUrl, rateLimited, readImage, imageResponse } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';

const COOKIE = 'cr_session';
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api/client-reviews-admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const tokenOf = (request) =>
  (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`))?.[1];
const ownerEmail = () => (process.env.CLIENT_REVIEWS_OWNER || 'info@conversingai.com').trim().toLowerCase();

/** { owner, clientId } or null. A switched-off client is signed out at once. */
async function whoIs(request) {
  const t = tokenOf(request);
  if (!t) return null;
  const [s] = await sql`select s.client_id from sessions s left join clients c on c.id = s.client_id
    where s.token_hash = ${hash(t)} and s.expires_at > now() and (s.client_id is null or c.active)`;
  return s ? { owner: s.client_id === null, clientId: s.client_id } : null;
}
const scope = (who, asked) => (who.owner ? (isUuid(asked) ? asked : null) : who.clientId);

export async function GET(request) {
  try {
    const who = await whoIs(request);
    if (!who) return json(401, { ok: false, error: 'signed_out' });
    const q = new URL(request.url).searchParams;
    if (q.has('photo')) {
      if (!isUuid(q.get('photo'))) return json(404, { ok: false, error: 'not_found' });
      const [row] = await sql`select encode(photo, 'base64') as image, photo_type as type from reviews
        where id = ${q.get('photo')} and (${who.owner} or client_id = ${who.clientId})`;
      return imageResponse(row, 'private, max-age=300');
    }
    const id = scope(who, q.get('client'));
    if (!id) {
      const clients = await sql`select c.id, c.slug, c.name, c.email, c.website, c.color, c.active, c.created_at, c.logo is not null as logo,
          count(r.id) filter (where r.status = 'new')::int as waiting, count(r.id) filter (where r.status = 'live')::int as live
        from clients c left join reviews r on r.client_id = c.id group by c.id order by c.created_at desc`;
      return json(200, { ok: true, owner: true, clients });
    }
    const [client] = await sql`select id, slug, name, active from clients where id = ${id}`;
    if (!client) return json(404, { ok: false, error: 'not_found' });
    const reviews = await sql`select id, status, name, role, business, rating, body, submitted_at, photo is not null as photo
      from reviews where client_id = ${id} order by submitted_at desc limit 500`;
    return json(200, { ok: true, owner: who.owner, client, reviews });
  } catch (err) {
    console.error('admin GET failed:', err?.message);
    return json(500, { ok: false, error: 'server' });
  }
}

async function sendCode(request, d) {
  if (rateLimited(request, 'code', 8, 3600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const email = clean(d.email, 120).toLowerCase();
  if (!isEmail(email)) return json(400, { ok: false, error: 'email_address' });
  await sql`delete from login_codes where created_at < now() - interval '1 hour'`;
  await sql`delete from sessions where expires_at < now()`;

  /* The answer is the same for an address we do not know, so nobody can find out who the clients are. */
  const id = crypto.randomUUID();
  const owner = email === ownerEmail();
  const [client] = owner ? [] : await sql`select id from clients where email = ${email} and active`;
  if (!owner && !client) return json(200, { ok: true, id });
  const [{ n }] = await sql`select count(*)::int as n from login_codes where email = ${email}`;
  if (n >= 6) return json(429, { ok: false, error: 'rate_limited' });

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await sql`insert into login_codes (id, email, client_id, code_hash, expires_at)
    values (${id}, ${email}, ${client ? client.id : null}, ${hash(id + code)}, now() + interval '10 minutes')`;
  const sent = await sendEmail({ to: email, subject: 'Your sign-in code', heading: 'Your sign-in code',
    lines: ['Type this code on the sign-in page. It works for 10 minutes.'], code,
    footer: 'If you did not ask for this, ignore this email and do not share the code.' });
  return sent ? json(200, { ok: true, id }) : json(502, { ok: false, error: 'email' });
}

async function verify(request, d) {
  if (rateLimited(request, 'verify', 30, 600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const code = String(d.code || '').replace(/\D/g, '');
  if (!isUuid(d.id) || code.length !== 6) return json(400, { ok: false, error: 'code' });
  /* Count the guess first, so guesses made at the same moment cannot share one attempt. */
  const [row] = await sql`update login_codes set attempts = attempts + 1
    where id = ${d.id} and expires_at > now() and attempts < 5 returning code_hash`;
  if (!row || row.code_hash !== hash(d.id + code)) return json(400, { ok: false, error: 'code' });
  const [used] = await sql`delete from login_codes where id = ${d.id} returning client_id`;
  if (!used) return json(400, { ok: false, error: 'code' });
  const token = crypto.randomBytes(32).toString('base64url');
  await sql`insert into sessions (token_hash, client_id, expires_at) values (${hash(token)}, ${used.client_id}, now() + interval '30 days')`;
  return json(200, { ok: true }, { 'Set-Cookie': cookie(token, 30 * 86400) });
}

/** Owner only. The short name (slug) is fixed once made, because it is inside the code on the client's website. */
async function saveClient(request, d) {
  const c = { name: clean(d.name, 80), email: clean(d.email, 120).toLowerCase(), website: cleanUrl(d.website), color: clean(d.color, 7).toLowerCase() };
  const logo = readImage(d.logo);
  if (!c.name) return json(400, { ok: false, error: 'client_name' });
  if (!isEmail(c.email)) return json(400, { ok: false, error: 'email_address' });
  if (c.email === ownerEmail()) return json(400, { ok: false, error: 'owner_email' });
  if (clean(d.website, 200) && !c.website) return json(400, { ok: false, error: 'website' });
  if (!/^#[0-9a-f]{6}$/.test(c.color)) return json(400, { ok: false, error: 'color' });
  if (logo === false) return json(400, { ok: false, error: 'photo' });
  try {
    if (d.id) {
      if (!isUuid(d.id)) return json(400, { ok: false, error: 'bad_request' });
      const [old] = await sql`select email from clients where id = ${d.id}`;
      if (!old) return json(404, { ok: false, error: 'not_found' });
      await sql`update clients set name = ${c.name}, email = ${c.email}, website = ${c.website}, color = ${c.color},
          logo = coalesce(decode(${logo ? logo.data : null}, 'base64'), logo), logo_type = coalesce(${logo ? logo.type : null}, logo_type)
        where id = ${d.id}`;
      /* A new address means a new person: the old one must not stay signed in. */
      if (old.email !== c.email) {
        await sql`delete from sessions where client_id = ${d.id}`;
        await sql`delete from login_codes where client_id = ${d.id}`;
      }
      return json(200, { ok: true, id: d.id });
    }
    const slug = clean(d.slug, 40).toLowerCase();
    if (!isSlug(slug)) return json(400, { ok: false, error: 'slug' });
    const [row] = await sql`insert into clients (slug, name, email, website, color, logo, logo_type)
      values (${slug}, ${c.name}, ${c.email}, ${c.website}, ${c.color},
        decode(${logo ? logo.data : null}, 'base64'), ${logo ? logo.type : null}) returning id`;
    return json(200, { ok: true, id: row.id });
  } catch (err) {
    if (err?.code === '23505') return json(409, { ok: false, error: /slug/.test(err.constraint || err.message) ? 'slug_taken' : 'email_taken' });
    throw err;
  }
}

async function ownerAction(request, d) {
  if (d.action === 'save-client') return saveClient(request, d);
  if (!isUuid(d.id)) return json(400, { ok: false, error: 'bad_request' });
  let rows;
  if (d.action === 'switch') {
    rows = await sql`update clients set active = ${d.on === true} where id = ${d.id} returning id`;
  } else if (d.action === 'delete-client') {
    rows = await sql`delete from clients where id = ${d.id} and not active returning id`;   // switch off first
  } else {
    const [c] = await sql`select name, email from clients where id = ${d.id} and active`;
    if (!c) return json(409, { ok: false, error: 'changed' });
    if (rateLimited(request, 'welcome', 30, 3600_000)) return json(429, { ok: false, error: 'rate_limited' });
    const sent = await sendEmail({ to: c.email, subject: 'Your customer reviews are ready', heading: 'Your customer reviews are ready',
      lines: [`Hello ${c.name},`, 'You can now collect reviews and choose which ones appear on your website.',
        'Sign in with this email address. We send you a code each time, so there is no password to remember.'],
      button: { label: 'Sign in', url: siteUrl(request) + '/client-reviews' }, footer: 'Set up for you by Conversing AI.' });
    return sent ? json(200, { ok: true }) : json(502, { ok: false, error: 'email' });
  }
  return rows.length ? json(200, { ok: true }) : json(409, { ok: false, error: 'changed' });
}

export async function POST(request) {
  if (!sameSite(request)) return json(403, { ok: false, error: 'forbidden' });
  if (Number(request.headers.get('content-length')) > 400 * 1024) return json(413, { ok: false, error: 'too_large' });
  let d;
  try { d = await request.json(); } catch { d = null; }
  if (!d || typeof d !== 'object') return json(400, { ok: false, error: 'bad_request' });
  try {
    if (d.action === 'code') return await sendCode(request, d);
    if (d.action === 'verify') return await verify(request, d);
    const who = await whoIs(request);
    if (!who) return json(401, { ok: false, error: 'signed_out' });
    if (d.action === 'logout') {
      await sql`delete from sessions where token_hash = ${hash(tokenOf(request))}`;
      return json(200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    if (['save-client', 'switch', 'delete-client', 'welcome'].includes(d.action)) {
      return who.owner ? await ownerAction(request, d) : json(403, { ok: false, error: 'forbidden' });
    }
    if (!isUuid(d.id)) return json(400, { ok: false, error: 'bad_request' });
    let rows;
    if (d.action === 'approve') {
      rows = await sql`update reviews set status = 'live', approved_at = now() where id = ${d.id}
        and status in ('new', 'hidden') and (${who.owner} or client_id = ${who.clientId}) returning id`;
    } else if (d.action === 'hide') {
      rows = await sql`update reviews set status = 'hidden' where id = ${d.id}
        and status in ('new', 'live') and (${who.owner} or client_id = ${who.clientId}) returning id`;
    } else if (d.action === 'delete') {
      rows = await sql`delete from reviews where id = ${d.id} and (${who.owner} or client_id = ${who.clientId}) returning id`;
    } else return json(400, { ok: false, error: 'bad_request' });
    return rows.length ? json(200, { ok: true }) : json(409, { ok: false, error: 'changed' });
  } catch (err) {
    console.error('admin POST failed:', d.action, err?.message);
    return json(500, { ok: false, error: 'server' });
  }
}
