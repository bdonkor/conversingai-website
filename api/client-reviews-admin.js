/* /api/client-reviews-admin: the signed-in half (page: /client-reviews).
 * Two kinds of sign-in, both with a 6-digit code sent by email:
 *   owner   CLIENT_REVIEWS_OWNER, or info@conversingai.com; adds clients, switches them off, sees everyone
 *   client  the email saved on their account; sees only their own reviews
 * A client is added by the owner, or signs up at /client-reviews/plans. A new client gets a few reviews
 * free, then pays. When a paid plan has run out a client can sign in and pay, and nothing else.
 * "free" on a client means no payment and no limit; only the owner can give it.
 * Every review query is limited by a client id that comes from the session.
 * Only the owner may name a different client.
 */
import crypto from 'node:crypto';
import { sql, json, hash, isUuid, isSlug, isEmail, clean, cleanUrl, sameSite, siteUrl, rateLimited, readImage, imageResponse } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';
import { TRIAL, limitOf, openInvoice, planList, startPayment, settle, settleOpen, stateOf, ownerEmail } from './_client-reviews-billing.js';

const COOKIE = 'cr_session';
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api/client-reviews-admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const tokenOf = (request) =>
  (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`))?.[1];
const PAGE = 50;

/** { owner, clientId, open } or null. open is false when their paid plan has run out. A switched-off client is signed out at once. */
async function whoIs(request) {
  const t = tokenOf(request);
  if (!t) return null;
  const [s] = await sql`select s.client_id, is_open(c) as open from sessions s left join clients c on c.id = s.client_id
    where s.token_hash = ${hash(t)} and s.expires_at > now() and (s.client_id is null or c.active)`;
  return s ? { owner: s.client_id === null, clientId: s.client_id, open: s.client_id === null || s.open === true } : null;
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
      const clients = await sql`select c.id, c.slug, c.name, c.email, c.website, c.color, c.active, c.created_at, c.logo is not null as logo, c.free, c.plan, c.paid_until,
          count(r.id) filter (where r.status = 'new')::int as waiting, count(r.id) filter (where r.status = 'live')::int as live
        from clients c left join reviews r on r.client_id = c.id group by c.id order by c.created_at desc`;
      return json(200, { ok: true, owner: true, clients: clients.map((c) => ({ ...c, state: stateOf(c) })) });
    }
    /* A client who paid and closed the page before coming back is let in here. */
    if (!who.owner && await settleOpen(id)) who.open = true;
    const [row] = await sql`select c.id, c.slug, c.name, c.active, c.website, c.color, c.free, c.plan, c.paid_until,
        count(r.id) filter (where r.status = 'new')::int as new, count(r.id) filter (where r.status = 'live')::int as live, count(r.id) filter (where r.status = 'hidden')::int as hidden
      from clients c left join reviews r on r.client_id = c.id where c.id = ${id} group by c.id`;
    if (!row) return json(404, { ok: false, error: 'not_found' });
    const { free, plan, paid_until, new: waiting, live, hidden, ...client } = row;
    const billing = { state: stateOf(row), plan, paid_until, used: live + hidden, limit: limitOf(row) };
    if (!who.owner && !free) {
      const [list, invoice] = await Promise.all([planList(), paid_until ? openInvoice(id) : null]);
      Object.assign(billing, list, { invoice });
    }
    if (!who.open) return json(200, { ok: true, owner: false, locked: true, client, billing });
    const status = ['new', 'live', 'hidden'].includes(q.get('status')) ? q.get('status') : waiting || !live ? 'new' : 'live';
    const from = Math.min(Math.max(parseInt(q.get('from'), 10) || 0, 0), 1e6);
    const reviews = await sql`select id, status, name, role, business, rating, body, submitted_at, photo is not null as photo
      from reviews where client_id = ${id} and status = ${status} order by submitted_at desc, id limit ${PAGE} offset ${from}`;
    return json(200, { ok: true, owner: who.owner, client, billing, counts: { new: waiting, live, hidden }, status, reviews });
  } catch (err) {
    console.error('admin GET failed:', err?.message);
    return json(500, { ok: false, error: 'server' });
  }
}

/** For signing in, and with d.signup for a new client, who is only created once the code proves the email is theirs. */
async function sendCode(request, d) {
  if (rateLimited(request, 'code', 20, 3600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const email = clean(d.email, 120).toLowerCase();
  if (!isEmail(email)) return json(400, { ok: false, error: 'email_address' });
  let signup = null;
  if (d.action === 'signup') {
    signup = { name: clean(d.name, 80), website: cleanUrl(d.website) };
    if (!signup.name) return json(400, { ok: false, error: 'client_name' });
    if (clean(d.website, 200) && !signup.website) return json(400, { ok: false, error: 'website' });
  }
  await sql`delete from login_codes where created_at < now() - interval '1 hour'`;
  await sql`delete from sessions where expires_at < now()`;

  /* The answer is the same for an address we do not know, so nobody can find out who the clients are. */
  const id = crypto.randomUUID();
  const owner = email === ownerEmail();
  const [client] = owner ? [] : await sql`select id, active from clients where email = ${email}`;
  if (owner || client) signup = null;                                  // already has an account: just sign in
  if (!owner && !signup && !client?.active) return json(200, { ok: true, id });
  const [{ n, tries }] = await sql`select count(*)::int as n, coalesce(sum(attempts), 0)::int as tries from login_codes where email = ${email}`;
  if (n >= 8 || tries >= 15) return json(429, { ok: false, error: 'rate_limited' });

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await sql`insert into login_codes (id, email, client_id, signup, code_hash, expires_at)
    values (${id}, ${email}, ${client ? client.id : null}, ${signup && JSON.stringify(signup)}::jsonb, ${hash(id + code)}, now() + interval '30 minutes')`;
  const sent = await sendEmail({ to: email, subject: `${code} is your sign-in code`, heading: 'Your sign-in code',
    lines: ['Type this code on the sign-in page. It works for 30 minutes.'], code,
    footer: 'If you did not ask for this, ignore this email and do not share the code.' });
  return sent ? json(200, { ok: true, id }) : json(502, { ok: false, error: 'email' });
}

/** A new client from the sign-up page. Their short name comes from the business name and is fixed from then on. */
async function createClient(email, signup) {
  const base = signup.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-$/, '') || 'client';
  for (const end of ['', '-2', '-3', ...Array.from({ length: 4 }, () => '-' + crypto.randomBytes(3).toString('hex'))]) {
    const [made] = await sql`insert into clients (slug, name, email, website) values (${base + end}, ${signup.name}, ${email}, ${signup.website}) on conflict do nothing returning id`;
    if (made) {
      await sendEmail({ to: ownerEmail(), subject: `New sign-up: ${signup.name.replace(/\n/g, ' ')}`, heading: 'A new client signed up',
        lines: [`${signup.name} (${email})`, signup.website || 'No website given.', `They started with ${TRIAL} free reviews. You get another email if they pay for a plan.`], footer: 'From the client reviews sign-up page.' });
      return { id: made.id, created: true };
    }
    const [old] = await sql`select id from clients where email = ${email}`;
    if (old) return { id: old.id, created: false };
  }
  throw new Error('no free short name');
}

async function verify(request, d) {
  if (rateLimited(request, 'verify', 30, 600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const code = String(d.code || '').replace(/\D/g, '');
  if (!isUuid(d.id) || code.length !== 6) return json(400, { ok: false, error: 'code' });
  /* Count the guess first, so guesses made at the same moment cannot share one attempt. */
  const [asked] = await sql`update login_codes set attempts = attempts + 1
    where id = ${d.id} and attempts < 5 returning email`;
  if (!asked) return json(400, { ok: false, error: 'code' });
  /* Emails can arrive late or out of order, so any code sent to this address that is still in date will do.
     Fifteen guesses for the address in all, however many codes were asked for. */
  const sent = await sql`select id, code_hash, expires_at > now() as fresh, attempts from login_codes where email = ${asked.email}`;
  if (sent.reduce((n, r) => n + r.attempts, 0) > 15) return json(400, { ok: false, error: 'code' });
  const match = sent.find((r) => r.fresh && r.code_hash === hash(r.id + code));
  if (!match) return json(400, { ok: false, error: 'code' });
  const gone = await sql`delete from login_codes where email = ${asked.email} returning id, client_id, email, signup`;
  const used = gone.find((r) => r.id === match.id);                    // two tries at once: only one gets in
  if (!used) return json(400, { ok: false, error: 'code' });
  const made = used.signup ? await createClient(used.email, used.signup) : null;
  const clientId = made ? made.id : used.client_id;
  /* No client id means the owner, so be certain. */
  if (!clientId && used.email !== ownerEmail()) return json(400, { ok: false, error: 'code' });
  const token = crypto.randomBytes(32).toString('base64url');
  await sql`insert into sessions (token_hash, client_id, expires_at) values (${hash(token)}, ${clientId}, now() + interval '30 days')`;
  return json(200, { ok: true, created: !!made?.created }, { 'Set-Cookie': cookie(token, 30 * 86400) });
}

/** Owner only. The short name (slug) is fixed once made, because it is inside the code on the client's website. */
async function saveClient(request, d) {
  const c = { name: clean(d.name, 80), email: clean(d.email, 120).toLowerCase(), website: cleanUrl(d.website), color: clean(d.color, 7).toLowerCase(), free: d.free !== false };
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
      await sql`update clients set name = ${c.name}, email = ${c.email}, website = ${c.website}, color = ${c.color}, free = ${c.free},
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
    const [row] = await sql`insert into clients (slug, name, email, website, color, free, logo, logo_type)
      values (${slug}, ${c.name}, ${c.email}, ${c.website}, ${c.color}, ${c.free},
        decode(${logo ? logo.data : null}, 'base64'), ${logo ? logo.type : null}) returning id`;
    return json(200, { ok: true, id: row.id });
  } catch (err) {
    if (err?.code === '23505') return json(409, { ok: false, error: /slug/.test(err.constraint || err.message) ? 'slug_taken' : 'email_taken' });
    throw err;
  }
}

/** What a client may change about themselves. The email stays with the owner, because it is the way in. */
async function saveProfile(who, d) {
  const c = { name: clean(d.name, 80), website: cleanUrl(d.website), color: clean(d.color, 7).toLowerCase() }, logo = readImage(d.logo);
  if (!c.name) return json(400, { ok: false, error: 'client_name' });
  if (clean(d.website, 200) && !c.website) return json(400, { ok: false, error: 'website' });
  if (!/^#[0-9a-f]{6}$/.test(c.color)) return json(400, { ok: false, error: 'color' });
  if (logo === false) return json(400, { ok: false, error: 'photo' });
  await sql`update clients set name = ${c.name}, website = ${c.website}, color = ${c.color},
      logo = coalesce(decode(${logo ? logo.data : null}, 'base64'), logo), logo_type = coalesce(${logo ? logo.type : null}, logo_type)
    where id = ${who.clientId}`;
  return json(200, { ok: true });
}

async function pay(request, who, d) {
  if (rateLimited(request, 'pay', 15, 3600_000)) return json(429, { ok: false, error: 'rate_limited' });
  const [c] = await sql`select id, slug, name, email, free from clients where id = ${who.clientId}`;
  if (!c || c.free) return json(409, { ok: false, error: 'changed' });
  const r = await startPayment(c, d.plan, d.period || 'month', siteUrl(request) + '/client-reviews');
  return r.url ? json(200, { ok: true, url: r.url }) : json(r.error === 'bad_request' ? 400 : 502, { ok: false, error: r.error });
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
    if (d.action === 'code' || d.action === 'signup') return await sendCode(request, d);
    if (d.action === 'verify') return await verify(request, d);
    /* Works signed out: mobile money is often finished on another phone. It only says whether that payment is paid. */
    if (d.action === 'confirm') {
      if (rateLimited(request, 'confirm', 60, 600_000)) return json(429, { ok: false, error: 'rate_limited' });
      const id = String(d.reference || '').replace(/^cr-/, '');
      return json(200, { ok: true, payment: isUuid(id) ? await settle(id) : 'unknown' });
    }
    const who = await whoIs(request);
    if (!who) return json(401, { ok: false, error: 'signed_out' });
    if (d.action === 'logout') {
      await sql`delete from sessions where token_hash = ${hash(tokenOf(request))}`;
      return json(200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    if (['save-client', 'switch', 'delete-client', 'welcome'].includes(d.action)) {
      return who.owner ? await ownerAction(request, d) : json(403, { ok: false, error: 'forbidden' });
    }
    if (d.action === 'save-profile' || d.action === 'pay') {
      if (who.owner) return json(403, { ok: false, error: 'forbidden' });
      return d.action === 'pay' ? await pay(request, who, d) : await saveProfile(who, d);
    }
    if (!who.open) return json(402, { ok: false, error: 'payment_needed' });
    if (!isUuid(d.id)) return json(400, { ok: false, error: 'bad_request' });
    /* On a plan with a limit, approved and hidden reviews use it up. New ones still arrive and wait. */
    if (d.action === 'approve' || d.action === 'hide') {
      const [c] = await sql`select c.free, c.plan, c.paid_until, (select count(*)::int from reviews x where x.client_id = c.id and x.status <> 'new') as used
        from reviews r join clients c on c.id = r.client_id where r.id = ${d.id} and r.status = 'new' and (${who.owner} or c.id = ${who.clientId})`;
      const limit = c ? limitOf(c) : null;
      if (limit !== null && c.used >= limit) return json(409, { ok: false, error: 'limit' });
    }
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
