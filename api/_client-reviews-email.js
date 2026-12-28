import nodemailer from 'nodemailer';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let mailer;
function transport() {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass } = process.env;
  const port = Number(process.env.SMTP_PORT) || 465;
  return mailer ||= nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: host !== '127.0.0.1',
    auth: { user, pass }, connectionTimeout: 10_000, socketTimeout: 15_000 });
}

/** Every value is escaped here. Never throws; returns whether it was sent. */
export async function sendEmail({ to, subject, heading, lines, code, button, footer }) {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) { console.error('email is not set up: SMTP_* missing'); return false; }
  const font = 'Arial,Helvetica,sans-serif';
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f1f5f9;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
<tr><td style="background:#12224a;padding:22px 24px;"><p style="margin:0;font:800 12px/1 ${font};letter-spacing:.14em;color:#c7d5ff;">CUSTOMER REVIEWS</p>
<h1 style="margin:8px 0 0;font:800 23px/1.3 ${font};color:#fbf9f4;">${esc(heading)}</h1></td></tr>
<tr><td style="padding:22px 24px 24px;font:400 15px/1.65 ${font};color:#000;">
${lines.map((l) => `<p style="margin:0 0 14px;white-space:pre-wrap;">${esc(l)}</p>`).join('')}
${code ? `<p style="margin:6px 0 14px;font:800 34px/1.2 ${font};letter-spacing:.22em;color:#12224a;">${esc(code)}</p>` : ''}
${button ? `<p style="margin:8px 0 14px;"><a href="${esc(button.url)}" style="display:inline-block;background:#1a4bff;color:#fff;font:700 16px/1 ${font};padding:15px 24px;border-radius:8px;text-decoration:none;">${esc(button.label)}</a></p>` : ''}
<p style="margin:14px 0 0;font:400 13px/1.6 ${font};color:#64748b;">${esc(footer)}</p></td></tr></table></body></html>`;
  const text = [heading, ...lines, code, button && `${button.label}: ${button.url}`, footer].filter(Boolean).join('\n\n');
  try {
    const info = await transport().sendMail({ from: { name: 'Conversing AI Reviews', address: MAIL_FROM || SMTP_USER }, to, subject, text, html });
    return info.accepted.length > 0;
  } catch (err) { console.error('email failed:', err?.code, err?.message); return false; }
}
