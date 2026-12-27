/* /api/admin — the team's half of the review system (page: /admin).
 *
 * Signing in: a 6-digit code goes to the team's own inbox, never to an
 * address typed by the visitor. The code only works together with the random
 * id given to the browser that asked for it, for 10 minutes and 5 guesses.
 * Codes and sessions are stored as hashes. Sessions last 30 days.
 */
import crypto from 'node:crypto';
import { sql, json, hash, isUuid, clean, cleanUrl, sameSite, siteUrl, rateLimited, photoResponse } from './_reviews-shared.js';
import { sendSimpleEmail } from './_lead-email.js';

const COOKIE = 'cai_admin';
const cookie = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const sessionToken = (request) =>
  (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`))?.[1];

async function signedIn(request) {
  const t = sessionToken(request);
  if (!t) return false;
  const rows = await sql`select 1 from admin_sessions where token_hash = ${hash(t)} and expires_at > now()`;
  return rows.length > 0;
}

export async function GET(request) {
  try {
    if (!(await signedIn(request))) return json(401, { ok: false, error: 'signed_out' });
    const photo = new URL(request.url).searchParams.get('photo');
    if (photo) {
      if (!isUuid(photo)) return json(404, { ok: false, error: 'not_found' });
      const [row] = await sql`select encode(photo, 'base64') as photo, photo_type from reviews where id = ${photo}`;
      return photoResponse(row, 'private, max-age=300');
    }
    const reviews = await sql`select id, token, status, kind, client_name, business, website, work, contact_email,
        contact_phone, name, role, rating, body, photo is not null as photo, featured, created_at, submitted_at, approved_at
      from reviews order by coalesce(submitted_at, created_at) desc limit 500`;
    return json(200, { ok: true, reviews });
  } catch (err) {
    console.error('admin GET failed:', err?.message);
    return json(500, { ok: false, error: 'server' });
  }
}

async function sendCode(request) {
  if (rateLimited(request, 'code', 5, 3600_000)) return json(429, { ok: false, error: 'rate_limited' });
  await sql`delete from admin_codes where created_at < now() - interval '1 hour'`;
  await sql`delete from admin_sessions where expires_at < now()`;
  const [{ n }] = await sql`select count(*)::int as n from admin_codes`;
  if (n >= 20) return json(429, { ok: false, error: 'rate_limited' });

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const id = crypto.randomUUID();
  await sql`insert into admin_codes (id, code_hash, expires_at) values (${id}, ${hash(id + code)}, now() + interval '10 minutes')`;
  const sent = await sendSimpleEmail({
    subject: 'Your Conversing AI admin code',
    heading: 'Your sign-in code',
    lines: ['Type this code on the admin page. It works for 10 minutes.'],
    code,
    footer: 'If you did not ask for this, ignore this email and do not share the code.',
  });
  return sent.ok ? json(200, { ok: true, id }) : json(502, { ok: false, error: 'email' });
}

async function verify(request, d) {
  if (rateLimited(request, 'verify', 20, 600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const code = String(d.code || '').replace(/\D/g, '');
  if (!isUuid(d.id) || code.length !== 6) return json(400, { ok: false, error: 'code' });
  /* Count the guess first, so guesses made at the same moment cannot share one attempt. */
  const [row] = await sql`update admin_codes set attempts = attempts + 1
    where id = ${d.id} and expires_at > now() and attempts < 5 returning code_hash`;
  if (!row || row.code_hash !== hash(d.id + code)) return json(400, { ok: false, error: 'code' });
  const used = await sql`delete from admin_codes where id = ${d.id} returning id`;
  if (!used.length) return json(400, { ok: false, error: 'code' });
  const token = crypto.randomBytes(32).toString('base64url');
  await sql`insert into admin_sessions (token_hash, expires_at) values (${hash(token)}, now() + interval '30 days')`;
  return json(200, { ok: true }, { 'Set-Cookie': cookie(token, 30 * 86400) });
}

const reviewLink = (request, token) => `${siteUrl(request)}/review?t=${token}`;

async function invite(d) {
  const name = clean(d.client_name, 80);
  const email = clean(d.contact_email, 120);
  const website = cleanUrl(d.website);
  if (!name) return json(400, { ok: false, error: 'name' });
  if (email && !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) return json(400, { ok: false, error: 'email_address' });
  if (clean(d.website, 200) && !website) return json(400, { ok: false, error: 'website' });
  const token = crypto.randomBytes(18).toString('base64url');
  const [row] = await sql`insert into reviews (token, kind, client_name, business, website, work, contact_email, contact_phone)
    values (${token}, ${d.kind === 'user' ? 'user' : 'client'}, ${name}, ${clean(d.business, 100)}, ${website},
      ${clean(d.work, 80)}, ${email}, ${clean(d.contact_phone, 30)}) returning id`;
  return json(200, { ok: true, id: row.id });
}

async function emailInvite(request, d) {
  if (rateLimited(request, 'invite-email', 30, 3600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const [row] = await sql`select token, client_name, contact_email, work from reviews where id = ${d.id} and status = 'sent'`;
  if (!row?.contact_email) return json(400, { ok: false, error: 'email_address' });
  const sent = await sendSimpleEmail({
    to: row.contact_email,
    subject: 'Could you share a short review of Conversing AI?',
    heading: 'How did we do?',
    lines: [`Hello ${row.client_name.split(/\s+/)[0]},`,
      `Thank you for working with us${row.work ? ` on your ${row.work.replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase())}` : ''}. Could you tell us how it went? Two or three honest sentences are enough, and it takes about two minutes.`],
    button: { label: 'Write my review', url: reviewLink(request, row.token) },
    footer: 'This link is only for you. With your permission, we may show your review on conversingai.com.',
  });
  return sent.ok ? json(200, { ok: true }) : json(502, { ok: false, error: 'email' });
}

export async function POST(request) {
  if (!sameSite(request)) return json(403, { ok: false, error: 'forbidden' });
  let d;
  try { d = await request.json(); } catch { d = null; }
  if (!d || typeof d !== 'object') return json(400, { ok: false, error: 'bad_request' });

  try {
    if (d.action === 'code') return await sendCode(request);
    if (d.action === 'verify') return await verify(request, d);

    if (!(await signedIn(request))) return json(401, { ok: false, error: 'signed_out' });
    if (d.action === 'logout') {
      await sql`delete from admin_sessions where token_hash = ${hash(sessionToken(request))}`;
      return json(200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    if (d.action === 'invite') return await invite(d);

    if (!isUuid(d.id)) return json(400, { ok: false, error: 'bad_request' });
    if (d.action === 'email') return await emailInvite(request, d);

    /* Only reviews a client has actually written can go live. */
    let rows;
    if (d.action === 'approve') {
      rows = await sql`update reviews set status = 'live', approved_at = now()
        where id = ${d.id} and status in ('new', 'hidden') and consent_at is not null returning id`;
    } else if (d.action === 'hide') {
      rows = await sql`update reviews set status = 'hidden', featured = false
        where id = ${d.id} and status in ('new', 'live') returning id`;
    } else if (d.action === 'feature') {
      rows = await sql`update reviews set featured = (id = ${d.id})
        where (id = ${d.id} or featured) and exists (select 1 from reviews where id = ${d.id} and status = 'live') returning id`;
    } else if (d.action === 'delete') {
      rows = await sql`delete from reviews where id = ${d.id} returning id`;
    } else {
      return json(400, { ok: false, error: 'bad_request' });
    }
    return rows.length ? json(200, { ok: true }) : json(409, { ok: false, error: 'changed' });
  } catch (err) {
    console.error('admin POST failed:', d.action, err?.message);
    return json(500, { ok: false, error: 'server' });
  }
}
