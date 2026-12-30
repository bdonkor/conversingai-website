/* Credits, prices and Paystack for the client reviews service.
 * One credit is used the first time a review is approved (api/client-reviews-admin.js). Credits do not expire,
 * and reviews already on a website stay there when the credits are used up.
 * Prices are in dollars; Paystack in Ghana can only charge cedis, so the day's rate is used.
 * A payment counts only after asking Paystack itself, never because a browser says so. Nothing is charged by itself.
 * No webhook, because the Paystack business has one slot and another site uses it. Unfinished payments are
 * checked when the client comes back, when they next open their page, and once a day.
 */
import { sql } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';

export const PACKS = [{ id: '25', credits: 25, usd: 15 }, { id: '100', credits: 100, usd: 45, best: true }, { id: '300', credits: 300, usd: 99 }];
export const FREE = 5;   // credits a new client starts with; the database column has the same default
export const SITE = 'https://conversingai.com';
export const ownerEmail = () => (process.env.CLIENT_REVIEWS_OWNER || 'info@conversingai.com').trim().toLowerCase();

/** The secret key, or '' when payment is not set up. Test keys take pretend money, so the live site refuses them. */
function key() {
  const k = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!/^sk_(test|live)_/.test(k)) return '';
  return k.startsWith('sk_test_') && process.env.VERCEL_ENV === 'production' ? '' : k;
}
async function paystack(path, body) {
  const r = await fetch('https://api.paystack.co' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12_000) });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.status || !d.data) throw new Error(`Paystack ${r.status} ${d?.message || 'no answer'}`);
  return d.data;
}

let rate = { value: 0, at: 0 };
/** Cedis for one dollar, or 0 when unknown. A strange answer is refused: a wrong price is worse than none. */
async function cedis() {
  if (rate.value && Date.now() - rate.at < 6 * 3600_000) return rate.value;
  try {
    const d = await (await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(5000) })).json();
    const v = Number(d.rates?.GHS);
    if (d.result === 'success' && v > 5 && v < 60) rate = { value: v, at: Date.now() };
  } catch (err) { console.error('exchange rate failed:', err?.message); }
  return Date.now() - rate.at < 48 * 3600_000 ? rate.value : 0;
}

/** What the pages show. ready is false until a live Paystack key is set. */
export async function packList() {
  const r = await cedis();
  return { ready: !!key() && r > 0, packs: PACKS.map((p) => ({ ...p, ghs: r ? Math.ceil(p.usd * r) : null })) };
}

/** Starts a payment and returns the Paystack page to open. */
export async function startPayment(client, packId, back) {
  const { ready, packs } = await packList(), pack = packs.find((p) => p.id === packId);
  if (!ready) return { error: 'not_ready' };
  if (!pack) return { error: 'bad_request' };
  const amount = pack.ghs * 100;
  const [p] = await sql`insert into payments (client_id, client_name, email, credits, amount)
    values (${client.id}, ${client.name}, ${client.email}, ${pack.credits}, ${amount}) returning id`;
  try {
    const d = await paystack('/transaction/initialize', { email: client.email, amount, currency: 'GHS', reference: 'cr-' + p.id, callback_url: back,
      channels: ['mobile_money', 'card'], metadata: { service: 'Conversing Reviews', client: client.slug, credits: pack.credits } });
    return { url: d.authorization_url };
  } catch (err) {
    console.error('payment start failed:', err?.message);
    return { error: 'payment' };
  }
}

/** Asks Paystack about one payment. Returns paid, failed, pending or unknown. Safe to call any number of times. */
export async function settle(id) {
  const [p] = await sql`select id, amount, status from payments where id = ${id}`;
  if (!p) return 'unknown';
  if (p.status === 'paid') return 'paid';
  if (!key()) return 'pending';
  let d;
  try { d = await paystack('/transaction/verify/cr-' + p.id); } catch (err) { console.error('payment check failed:', err?.message); return 'pending'; }
  if (d.status !== 'success') return ['failed', 'abandoned', 'reversed'].includes(d.status) ? 'failed' : 'pending';
  if (d.reference !== 'cr-' + p.id || d.currency !== 'GHS' || !(d.amount >= p.amount)) {
    console.error('payment does not match:', p.id);
    return 'failed';
  }
  /* One statement, so a payment can add its credits only once. */
  const [c] = await sql`with p as (update payments set status = 'paid', paid_at = now() where id = ${p.id} and status = 'pending' returning client_id, credits)
    update clients c set credits = c.credits + p.credits, bought = c.bought + p.credits, used_notice = 0
    from p where c.id = p.client_id returning c.name, c.email, c.credits, p.credits as added`;
  if (c) {
    const paid = `GH₵${(d.amount / 100).toFixed(2)}`;
    await Promise.all([
      sendEmail({ to: c.email, subject: `Payment received: ${c.added} credits added`, heading: `Thank you, your ${c.added} credits are ready`,
        lines: [`Hello ${c.name},`, `We received ${paid} for ${c.added} credits. You now have ${c.credits}.`,
          'Each review you approve uses 1 credit. Credits do not expire, and we never charge you by ourselves. Please keep this email as your receipt.'],
        button: { label: 'Open my reviews', url: SITE + '/client-reviews' }, footer: `Payment reference: cr-${p.id}` }),
      sendEmail({ to: ownerEmail(), subject: `${c.name} bought ${c.added} credits`, heading: 'A client has paid',
        lines: [`${c.name} (${c.email}) paid ${paid} for ${c.added} credits.`, `They now have ${c.credits}.`],
        button: { label: 'Open clients', url: SITE + '/client-reviews' }, footer: `Payment reference: cr-${p.id}` }),
    ]);
  }
  return 'paid';
}

/** Payments somebody started and never came back from. */
export async function settleOpen(clientId) {
  const rows = clientId
    ? await sql`select id from payments where client_id = ${clientId} and status = 'pending' and created_at > now() - interval '3 days' order by created_at desc limit 3`
    : await sql`select id from payments where status = 'pending' and created_at > now() - interval '7 days' order by created_at desc limit 60`;
  const done = await Promise.all(rows.map((r) => settle(r.id).catch(() => 'pending')));
  return done.filter((x) => x === 'paid').length;
}

/** free: no payment and no limit. trial: still on the credits they started with. paid: has bought credits. */
export const stateOf = (c) => (c.free ? 'free' : c.bought ? 'paid' : 'trial');
