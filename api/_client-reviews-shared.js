/* Shared by api/client-reviews.js (anyone) and api/client-reviews-admin.js (signed in). */
import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';

let client;
/** Tagged-template SQL. Values are always sent as parameters, never joined in. */
export function sql(strings, ...values) {
  client ||= neon(process.env.CLIENT_REVIEWS_DATABASE_URL);
  return client(strings, ...values);
}

export const json = (status, body, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
export const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const isUuid = (s) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(s));
export const isSlug = (s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(s)) && String(s).length <= 40;
export const isEmail = (s) => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(s);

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

const hostOf = (request) => request.headers.get('x-forwarded-host') || request.headers.get('host');
export function sameSite(request) {
  try { return new URL(request.headers.get('origin')).host === hostOf(request); } catch { return false; }
}
export const siteUrl = (request) => {
  const host = hostOf(request);
  return `${/^(localhost|127\.)/.test(host) ? 'http' : 'https'}://${host}`;
};

/* Best effort per warm instance. The limits that matter are also kept in the database. */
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

/** A picture sent as a data URL. null when there is none, false when it is not a usable image. */
export function readImage(v) {
  if (!v) return null;
  const m = /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(v));
  const b = m && Buffer.from(m[1], 'base64');
  if (!b || b.length > 200 * 1024) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { data: b.toString('base64'), type: 'image/jpeg' };
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return { data: b.toString('base64'), type: 'image/png' };
  return false;
}
export function imageResponse(row, cache) {
  if (!row?.image) return json(404, { ok: false, error: 'not_found' });
  return new Response(Buffer.from(row.image, 'base64'), { headers: {
    'Content-Type': row.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache,
    'Cross-Origin-Resource-Policy': 'cross-origin' } });
}

/** Black or white, whichever is readable on this colour. */
export function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}
