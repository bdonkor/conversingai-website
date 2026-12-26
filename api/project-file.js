/* POST /api/project-file
 *
 * Takes the one optional document a visitor attaches to the Project Request
 * Form and emails it to the team. The form answers themselves still go
 * through Web3Forms; its free plan does not carry attachments.
 *
 * The recipient is fixed on the server, so this cannot be used to mail
 * anyone else. Nothing is stored. Vercel caps a request at 4.5 MB, hence 4 MB.
 */

import { sendProjectFile } from './_lead-email.js';

const MAX_BYTES = 4 * 1024 * 1024;
const starts = (...sig) => (b) => sig.every((x, i) => b[i] === x);
const ZIP = starts(0x50, 0x4b, 0x03, 0x04);          // docx, xlsx, pptx
const OLE = starts(0xd0, 0xcf, 0x11, 0xe0);          // doc, xls, ppt
const TYPES = {
  pdf:  ['application/pdf', starts(0x25, 0x50, 0x44, 0x46)],
  doc:  ['application/msword', OLE],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ZIP],
  xls:  ['application/vnd.ms-excel', OLE],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ZIP],
  ppt:  ['application/vnd.ms-powerpoint', OLE],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', ZIP],
  txt:  ['text/plain', (b) => !b.includes(0)],
  png:  ['image/png', starts(0x89, 0x50, 0x4e, 0x47)],
  jpg:  ['image/jpeg', starts(0xff, 0xd8, 0xff)],
  jpeg: ['image/jpeg', starts(0xff, 0xd8, 0xff)],
};

/* Best effort per warm instance, the same approach as api/chat.js. */
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  for (const [k, t] of hits) if (now - t[t.length - 1] > 600_000) hits.delete(k);
  const recent = (hits.get(ip) || []).filter((t) => now - t < 600_000);
  if (recent.length >= 5) return true;
  hits.set(ip, [...recent, now]);
  return false;
}

const reply = (status, error) => Response.json(error ? { ok: false, error } : { ok: true }, { status });

export async function POST(request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  let sameSite = false;
  try { sameSite = new URL(origin).host === host; } catch { /* missing or malformed */ }
  if (!sameSite) return reply(403, 'forbidden');
  if (Number(request.headers.get('content-length')) > MAX_BYTES + 64 * 1024) return reply(413, 'too_large');

  const ip = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (rateLimited(ip)) return reply(429, 'rate_limited');

  let form;
  try { form = await request.formData(); } catch { return reply(400, 'bad_request'); }

  const file = form.get('file');
  if (!file || typeof file === 'string' || !file.size) return reply(400, 'no_file');
  if (file.size > MAX_BYTES) return reply(413, 'too_large');

  const ext = (/\.([a-z0-9]+)$/i.exec(file.name) || [])[1]?.toLowerCase();
  const type = Object.hasOwn(TYPES, ext || '') ? TYPES[ext] : null;
  const content = Buffer.from(await file.arrayBuffer());
  // The name alone proves nothing: the first bytes have to match it too.
  if (!type || !type[1](content)) return reply(415, 'bad_type');

  const field = (k) => String(form.get(k) || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 200);
  const email = field('email');
  if (!field('name') || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) return reply(400, 'bad_request');

  const base = file.name.slice(0, -(ext.length + 1)).replace(/[^\p{L}\p{N} ._-]+/gu, '_').slice(0, 80) || 'document';
  const sent = await sendProjectFile({
    name: field('name'), email, whatsapp: field('whatsapp'), company: field('company'), services: field('services'),
    file: { filename: `${base}.${ext}`, content, contentType: type[0] },
  });
  return sent.ok ? reply(200) : reply(502, 'not_sent');
}
