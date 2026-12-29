/* Plans, prices and Paystack for the client reviews service.
 * Prices are in dollars; Paystack in Ghana can only charge cedis, so the day's rate is used.
 * A payment counts only after asking Paystack itself, never because a browser says so. Nothing renews by
 * itself (mobile money cannot): each payment buys one month or one year and api/client-reviews-cron.js sends reminders.
 * No webhook, because the Paystack business has one slot and another site uses it. Unfinished payments are
 * checked when the client comes back, when they next open their page, and once a day.
 */
import { sql } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';

export const PLANS = [{ id: 'starter', name: 'Starter', usd: 19, year: 190, limit: 1000 }, { id: 'unlimited', name: 'Unlimited', usd: 50, year: 500, limit: null }];
export const TRIAL = 50;   // free reviews for a client who has never paid
export const planOf = (id) => PLANS.find((p) => p.id === id);
export const SITE = 'https://conversingai.com';
export const ownerEmail = () => (process.env.CLIENT_REVIEWS_OWNER || 'info@conversingai.com').trim().toLowerCase();
export const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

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
export async function planList() {
  const r = await cedis();
  return { ready: !!key() && r > 0, plans: PLANS.map((p) => ({ ...p, ghs: r ? Math.ceil(p.usd * r) : null, ghsYear: r ? Math.ceil(p.year * r) : null })) };
}

/** Starts a payment and returns the Paystack page to open. */
export async function startPayment(client, planId, period, back) {
  const { ready, plans } = await planList(), plan = plans.find((p) => p.id === planId);
  if (!ready) return { error: 'not_ready' };
  if (!plan || !['month', 'year'].includes(period)) return { error: 'bad_request' };
  const amount = (period === 'year' ? plan.ghsYear : plan.ghs) * 100;
  const [p] = await sql`insert into payments (client_id, client_name, email, plan, period, amount)
    values (${client.id}, ${client.name}, ${client.email}, ${plan.id}, ${period}, ${amount}) returning id`;
  try {
    const d = await paystack('/transaction/initialize', { email: client.email, amount, currency: 'GHS', reference: 'cr-' + p.id, callback_url: back,
      channels: ['mobile_money', 'card'], metadata: { service: 'Client reviews', client: client.slug, plan: plan.name, period } });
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
  /* One statement, so a payment can add its month or year only once. Paying ends a free account: the plan takes its place. Days left on another plan are kept at their value. */
  const [starter, unlimited] = PLANS.map((x) => x.usd);
  const [c] = await sql`with p as (update payments set status = 'paid', paid_at = now() where id = ${p.id} and status = 'pending' returning client_id, plan, period),
    i as (update invoices i set closed_at = now(), status = case when i.plan = p.plan and i.period = p.period then 'paid' else 'replaced' end
      from p where i.client_id = p.client_id and i.status = 'open')
    update clients c set plan = p.plan, free = false, notice = 0, paid_until = now() + (case p.period when 'year' then interval '1 year' else interval '1 month' end) + case when c.paid_until > now() and not c.free then (c.paid_until - now())
        * ((case c.plan when 'starter' then ${starter}::float8 else ${unlimited}::float8 end) / (case p.plan when 'starter' then ${starter}::float8 else ${unlimited}::float8 end))
        else interval '0' end
    from p where c.id = p.client_id returning c.name, c.email, c.plan, c.paid_until`;
  if (c) {
    const plan = planOf(c.plan), paid = `GH₵${(d.amount / 100).toFixed(2)}`;
    await Promise.all([
      sendEmail({ to: c.email, subject: 'Payment received: your reviews are on', heading: 'Thank you, your reviews are on',
        lines: [`Hello ${c.name},`, `We received ${paid} for the ${plan.name} plan. It is paid until ${day(c.paid_until)}.`,
          'Sign in to get your review link and the code for your website. Nothing renews by itself: we email you before it ends.'],
        button: { label: 'Open my reviews', url: SITE + '/client-reviews' }, footer: `Payment reference: cr-${p.id}` }),
      sendEmail({ to: ownerEmail(), subject: `${c.name} paid for the ${plan.name} plan`, heading: 'A client has paid',
        lines: [`${c.name} (${c.email}) paid ${paid} for the ${plan.name} plan.`, `Paid until ${day(c.paid_until)}.`],
        button: { label: 'Open clients', url: SITE + '/client-reviews' }, footer: `Payment reference: cr-${p.id}` }),
    ]);
  }
  return 'paid';
}

/** The client's unpaid invoice, or null. Made on the day their paid time ends, for the plan they last paid for. One at a time. */
export async function openInvoice(clientId) {
  const [starter, unlimited] = PLANS;
  await sql`insert into invoices (client_id, client_name, email, plan, period, usd, period_end)
    select id, name, email, plan, period, case when plan = 'starter' then case when period = 'year' then ${starter.year}::int else ${starter.usd}::int end
        else case when period = 'year' then ${unlimited.year}::int else ${unlimited.usd}::int end end, paid_until
    from (select c.*, coalesce((select p.period from payments p where p.client_id = c.id and p.status = 'paid' order by p.paid_at desc limit 1), 'month') as period
      from clients c where c.id = ${clientId} and c.active and not c.free and c.plan is not null and c.paid_until < date_trunc('day', now()) + interval '1 day') x
    on conflict do nothing`;
  const [i] = await sql`select 'CR-' || i.number as number, i.client_name as name, i.email, i.plan, i.period, i.usd, i.issued_at, i.period_end, greatest(i.period_end + interval '3 days', i.issued_at) as due_at
    from invoices i join clients c on c.id = i.client_id where i.client_id = ${clientId} and i.status = 'open' and not c.free`;
  return i || null;
}

/** Payments somebody started and never came back from. */
export async function settleOpen(clientId) {
  const rows = clientId
    ? await sql`select id from payments where client_id = ${clientId} and status = 'pending' and created_at > now() - interval '3 days' order by created_at desc limit 3`
    : await sql`select id from payments where status = 'pending' and created_at > now() - interval '7 days' order by created_at desc limit 60`;
  const done = await Promise.all(rows.map((r) => settle(r.id).catch(() => 'pending')));
  return done.filter((x) => x === 'paid').length;
}

/** How many reviews a client may approve or hide, or null for no limit. */
export const limitOf = (c) => (c.free ? null : c.paid_until ? planOf(c.plan)?.limit ?? null : TRIAL);

/** free, trial, active, grace or ended */
export function stateOf(c) {
  if (c.free) return 'free';
  if (!c.paid_until) return 'trial';
  const left = new Date(c.paid_until) - Date.now();
  return left > 0 ? 'active' : left > -3 * 86400_000 ? 'grace' : 'ended';
}
