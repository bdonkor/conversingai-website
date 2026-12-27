/* Shared by api/reviews.js (public) and api/admin.js (signed-in team). */
import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';

let client;
/** Tagged-template SQL. Values are always sent as parameters, never joined in. */
export function sql(strings, ...values) {
  client ||= neon(process.env.REVIEWS_DATABASE_URL);
  return client(strings, ...values);
}

export const json = (status, body, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const isUuid = (s) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(s));

/** Trimmed text with control characters removed, cut to a length. */
export const clean = (v, max) => (typeof v === 'string' ? v : '')
  .replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);

/** A real http(s) address, or ''. "example.com" becomes "https://example.com/". */
export function cleanUrl(v) {
  const s = clean(v, 200);
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
}

export function sameSite(request) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  try { return new URL(request.headers.get('origin')).host === host; } catch { return false; }
}

export function siteUrl(request) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  return `${/^(localhost|127\.)/.test(host) ? 'http' : 'https'}://${host}`;
}

/* Best effort per warm instance, the same approach as api/chat.js. */
const hits = new Map();
export function rateLimited(request, name, max, windowMs) {
  const ip = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const key = `${name}|${ip}`;
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return true;
  hits.set(key, [...recent, now]);
  return false;
}

export function photoResponse(row, cache) {
  if (!row?.photo) return json(404, { ok: false, error: 'not_found' });
  return new Response(Buffer.from(row.photo, 'base64'), {
    headers: { 'Content-Type': row.photo_type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache },
  });
}
