import nodemailer from 'nodemailer';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/* The mail server puts the name of the mailbox that signed in on every email, whatever we ask for. So we sign in as
   FROM when its password is set (CLIENT_REVIEWS_SMTP_PASS), and use the website's own mailbox (SMTP_USER) if that fails. */
const FROM = 'info@conversingai.com', mailers = {};
function transport(user, pass) {
  const host = process.env.SMTP_HOST, port = Number(process.env.SMTP_PORT) || 465;
  return mailers[user] ||= nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: host !== '127.0.0.1',
    auth: { user, pass }, connectionTimeout: 10_000, socketTimeout: 15_000 });
}

/** Every value is escaped here. Never throws; returns whether it was sent.
    steps: [{ title, text, url, button, bright }], numbered. button puts words on the link, bright makes the step stand out. stop: the page that ends these emails; stopNow: the address mail programs call for that. */
export async function sendEmail({ to, replyTo, subject, heading, lines, code, steps = [], after = [], button, footer, stop, stopNow }) {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, CLIENT_REVIEWS_SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) { console.error('email is not set up: SMTP_* missing'); return false; }
  const font = 'Arial,Helvetica,sans-serif';
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f1f5f9;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
<tr><td style="background:#12224a;padding:22px 24px;"><p style="margin:0;font:800 12px/1 ${font};letter-spacing:.14em;color:#c7d5ff;">CUSTOMER REVIEWS</p>
<h1 style="margin:8px 0 0;font:800 23px/1.3 ${font};color:#fbf9f4;">${esc(heading)}</h1></td></tr>
<tr><td style="padding:22px 24px 24px;font:400 15px/1.65 ${font};color:#000;">
${lines.map((l) => `<p style="margin:0 0 14px;white-space:pre-wrap;">${esc(l)}</p>`).join('')}
${code ? `<p style="margin:6px 0 14px;font:800 34px/1.2 ${font};letter-spacing:.22em;color:#12224a;">${esc(code)}</p>` : ''}
${steps.length ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:4px 0 6px;">${steps.map((s, i) => { const bg = s.bright ? 'background:#fff3c4;' : ''; return `<tr>
<td width="${bg ? 42 : 44}" valign="top" style="${bg}padding:${bg ? '14px 0 16px 12px' : '0 0 18px'};"><div style="width:30px;height:30px;border-radius:8px;background:#12224a;color:#fff;font:800 15px/30px ${font};text-align:center;">${i + 1}</div></td>
<td valign="top" style="${bg}padding:${bg ? '17px 14px 18px 2px' : '3px 0 18px'};font:400 15px/1.6 ${font};color:#000;"><strong style="font-size:16px;">${esc(s.title)}</strong><br>${esc(s.text)}${!s.url ? '' : s.button
    ? `<br><a href="${esc(s.url)}" style="display:inline-block;margin-top:10px;background:#1a4bff;color:#fff;font:700 15px/1.3 ${font};padding:11px 20px;border-radius:8px;text-decoration:none;">${esc(s.button)}</a>`
    : `<br><a href="${esc(s.url)}" style="color:#1a4bff;font-weight:700;word-break:break-all;">${esc(s.url.replace('https://', '').replace(/\?.*/, ''))}</a>`}</td></tr>${bg ? '<tr><td colspan="2" height="18"></td></tr>' : ''}`; }).join('')}</table>` : ''}
${after.map((l) => `<p style="margin:0 0 14px;">${esc(l)}</p>`).join('')}
${button ? `<p style="margin:8px 0 14px;"><a href="${esc(button.url)}" style="display:inline-block;background:#1a4bff;color:#fff;font:700 16px/1 ${font};padding:15px 24px;border-radius:8px;text-decoration:none;">${esc(button.label)}</a></p>` : ''}
<p style="margin:14px 0 0;font:400 13px/1.6 ${font};color:#64748b;">${esc(footer)}${stop ? ` <a href="${esc(stop)}" style="color:#64748b;">Stop these tips</a>` : ''}</p></td></tr></table></body></html>`;
  const text = [heading, ...lines, code, ...steps.map((s, i) => [`${i + 1}. ${s.title}`, s.text, s.url].filter(Boolean).join('\n')), ...after,
    button && `${button.label}: ${button.url}`, footer, stop && `Stop these tips: ${stop}`].filter(Boolean).join('\n\n');
  const post = (user, pass) => transport(user, pass).sendMail({ from: { name: 'Conversing AI Reviews', address: user }, to, replyTo: replyTo || FROM, subject, text, html,
    headers: stopNow && { 'List-Unsubscribe': `<${stopNow}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
  try {
    const info = !CLIENT_REVIEWS_SMTP_PASS ? await post(SMTP_USER, SMTP_PASS) : await post(FROM, CLIENT_REVIEWS_SMTP_PASS).catch((err) => {
      if (err?.code !== 'EAUTH' && !(err?.responseCode >= 500)) throw err;             // it may have been sent, so do not send it twice
      console.error(`could not send as ${FROM}, used the other mailbox:`, err.message);   // a sign-in code must still arrive
      return post(SMTP_USER, SMTP_PASS);
    });
    return info.accepted.length > 0;
  } catch (err) { console.error('email failed:', err?.code, err?.message); return false; }
}
