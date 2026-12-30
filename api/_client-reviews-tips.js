/* The emails that help a new client: the welcome, and short tips while they are on the free trial.
 * Tips go out from api/client-reviews-cron.js: at most one every three days, five in all, plus one when the
 * free reviews are nearly used and one when they are gone. They stop for good when the client pays or presses the stop link.
 * Clients marked "free" never get tips: they have nothing to upgrade to.
 */
import crypto from 'node:crypto';
import { sql } from './_client-reviews-shared.js';
import { sendEmail } from './_client-reviews-email.js';
import { PLANS, TRIAL, SITE, ownerEmail, planList, stateOf } from './_client-reviews-billing.js';

const HOME = SITE + '/client-reviews', PRICES = HOME + '#plans';
const link = (c) => `${SITE}/r/${c.slug}`, guide = (c) => `${HOME}/guide?c=${c.slug}`;
const one = (s) => String(s).replace(/\s+/g, ' ');
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const [starter, unlimited] = PLANS;

/** Sent when somebody signs up, and when the owner presses "Email sign-in steps". */
export function sendWelcome(c) {
  const state = stateOf(c);
  return sendEmail({ to: c.email, replyTo: ownerEmail(), subject: `Welcome, ${one(c.name)}: how to start`, heading: 'Your customer reviews are ready',
    lines: [`Hello ${c.name},`, 'Your account is ready. Follow these steps in order. Steps 1 to 3 set everything up, and you only do them once. Keep this email, so you always have your links.'],
    steps: [
      { title: 'Sign in to your account', text: `Use the button below to sign in with your email address: ${c.email}. Type it in, press “Send my code”, then enter the 6-digit code we email you. You do not need a password.`, url: HOME, button: 'Sign in to my account' },
      { title: 'Add your logo and colour', text: 'In your account, press “Edit Account”. Choose your colour and add your logo, so the review page and the cards match your business.' },
      { title: 'Put the reviews on your website', text: 'Our step-by-step guide shows you exactly what to do. Choose your kind of website (WordPress, Wix, Shopify, HTML and more), copy your own code and paste it where the guide says.', url: guide(c), button: 'Open the step-by-step guide', bright: true },
      { title: 'Send your review link to your customers', text: 'Now you are ready for reviews. Copy this link and send it on WhatsApp or by email. The same link works for everybody.', url: link(c) },
      { title: 'Approve the reviews you receive', text: 'We email you each time a review arrives. Sign in, read it and press “Approve”. It then appears on your website by itself.' },
    ],
    after: state === 'trial' ? [`Your first ${TRIAL} reviews are free, with no time limit. You only pay if you want more.`] : [],
    footer: `Stuck on any step? Reply to this email or write to ${ownerEmail()}.` });
}

/* Each returns the email, or null when it would not help this client. c.waiting, c.used and c.total are counts. */
const TIPS = [
  { day: 2, make: (c) => (c.waiting ? {
    subject: `You have ${count(c.waiting, 'review')} waiting`, heading: `${count(c.waiting, 'review')} waiting for you`,
    lines: ['Your customers have written to you. Nothing shows on your website until you approve it, so take a minute to read what they said.'],
    button: { label: 'Read and approve', url: HOME },
  } : c.total ? null : {
    subject: 'How to get your first review', heading: 'Get your first review this week',
    lines: ['Most people are happy to leave a review. They just need to be asked. Choose three customers you served recently and send them this on WhatsApp:',
      `“Hello, thank you for choosing ${one(c.name)}. Could you leave us a short, honest review? It takes about two minutes: ${link(c)}”`,
      'Your account has a Send on WhatsApp button that writes this message for you.'],
    button: { label: 'Send my link', url: HOME },
  }) },
  { day: 5, make: (c) => ({
    subject: 'Show your reviews on your website', heading: 'Put your reviews where buyers can see them',
    lines: ['If you have not added the code to your website yet, today is a good day. You paste it once. After that, every review you approve appears by itself.',
      'The guide has your own code, ready to copy, with steps for WordPress, Wix, Shopify, Squarespace, Webflow and plain HTML.',
      'Not sure how? Reply to this email with your website address and we will help you.'],
    button: { label: 'Open my guide', url: guide(c) },
  }) },
  { day: 9, make: (c) => ({
    subject: 'Three easy ways to get more reviews', heading: 'Three easy ways to get more reviews',
    lines: ['Reviews come in when asking becomes a habit.'],
    steps: [
      { title: 'Ask on the same day', text: 'Send the link as soon as the work is done or the order arrives, while it is still fresh.' },
      { title: 'Put the link where customers already look', text: 'Add it to your receipts, your email signature and your WhatsApp Business profile.', url: link(c) },
      { title: 'Ask everybody', text: 'Do not choose only the customers you think are happy. A mix of honest reviews is easier to believe.' },
    ],
    button: { label: 'Open my account', url: HOME },
  }) },
  { day: 14, plans: true, make: (c) => ({
    subject: 'What you get when you upgrade', heading: `Ready for more than ${TRIAL} reviews?`,
    lines: [`You have used ${Math.min(c.used, TRIAL)} of your ${TRIAL} free reviews. When you want more room, there are two plans:`],
    steps: [
      { title: `Starter: $${starter.usd} a month`, text: `Up to ${starter.limit.toLocaleString('en-GB')} reviews.` },
      { title: `Unlimited: $${unlimited.usd} a month`, text: 'No limit on reviews.' },
    ],
    after: ['Your link, your code and your reviews all stay the same. You pay with mobile money or a card, and nothing renews by itself.',
      ...(c.used < TRIAL ? ['Still happy with the free reviews? Keep using them. They do not run out with time.'] : [])],
    button: { label: 'See my plans', url: PRICES },
  }) },
  { day: 24, plans: true, make: () => ({
    subject: 'Pay for 10 months, get 12', heading: 'Two months free when you pay yearly',
    lines: [`Starter is $${starter.year} a year instead of $${starter.usd * 12}. Unlimited is $${unlimited.year} instead of $${unlimited.usd * 12}.`,
      'Is something stopping you? Reply and tell us. A person reads every answer.',
      'This is the last of our regular tips. Your free account stays open.'],
    button: { label: 'See my plans', url: PRICES },
  }) },
];
const USED = {
  1: (c) => ({ subject: `${count(TRIAL - c.used, 'free review')} left`, heading: `You have ${count(TRIAL - c.used, 'free review')} left`,
    lines: [`You have used ${c.used} of your ${TRIAL} free reviews. Well done, your customers are talking about you.`,
      `With Starter you can have up to ${starter.limit.toLocaleString('en-GB')} reviews for $${starter.usd} a month. If you upgrade now, there is no gap when the free ones are used.`],
    button: { label: 'See my plans', url: PRICES } }),
  2: (c) => ({ subject: 'You have used your free reviews', heading: `All ${TRIAL} free reviews are used`,
    lines: [c.waiting ? `${count(c.waiting, 'new review')} ${c.waiting === 1 ? 'is' : 'are'} waiting for you. Choose a plan to approve ${c.waiting === 1 ? 'it' : 'them'}.`
      : 'New reviews can still arrive, but you need a plan to approve them.',
      'The reviews already on your website stay there. Nothing is removed.',
      `Starter is $${starter.usd} a month for up to ${starter.limit.toLocaleString('en-GB')} reviews, and Unlimited is $${unlimited.usd} a month.`],
    button: { label: 'Choose a plan', url: PRICES } }),
};

/** Proves that a stop link came from our own email. */
export const stopKey = (id) => crypto.createHmac('sha256', process.env.CRON_SECRET).update('tips|' + id).digest('hex').slice(0, 32);

function send(c, m) {
  const q = `?c=${c.id}&k=${stopKey(c.id)}`;
  return sendEmail({ ...m, to: c.email, replyTo: ownerEmail(), lines: [`Hello ${c.name},`, ...m.lines],
    footer: 'You get these tips because you started a free Conversing Reviews account with Conversing AI.',
    stop: `${HOME}/emails${q}`, stopNow: `${SITE}/api/client-reviews-emails${q}` });
}

/** Once a day. Returns how many were sent. */
export async function sendTips() {
  const rows = await sql`select c.id, c.slug, c.name, c.email, c.tip, c.used_notice, extract(epoch from now() - c.created_at)::float8 / 86400 as age,
      extract(epoch from now() - c.tip_at)::float8 / 86400 as since,
      count(r.id)::int as total, count(r.id) filter (where r.status = 'new')::int as waiting, count(r.id) filter (where r.status <> 'new')::int as used
    from clients c left join reviews r on r.client_id = c.id
    where c.active and not c.free and c.paid_until is null and not c.tips_off and c.created_at < now() - interval '1 hour'
      and (c.tip < ${TIPS.length} or c.used_notice < 2)
    group by c.id order by c.tip_at nulls first, c.created_at limit 500`;
  const { ready } = await planList();
  let sent = 0;
  for (const c of rows) {
    if (sent >= 60) break;                                        // the rest go tomorrow
    const level = !ready ? 0 : c.used >= TRIAL ? 2 : c.used >= TRIAL - 5 ? 1 : 0;
    let m, tip = c.tip, notice = c.used_notice;
    if (level > notice && (c.since === null || c.since > 0.5)) {
      m = USED[level](c);
      notice = level;
    } else if (c.since === null || c.since > 2.5) {               // the daily job does not run at exactly the same minute
      while (!m && tip < TIPS.length && c.age >= TIPS[tip].day && (ready || !TIPS[tip].plans)) m = TIPS[tip++].make(c);
    }
    if (!m) continue;
    /* Take it first, so two runs cannot both send it, and nobody who has just paid or stopped gets it. */
    const [mine] = await sql`update clients set tip = ${tip}, used_notice = ${notice}, tip_at = now()
      where id = ${c.id} and tip = ${c.tip} and used_notice = ${c.used_notice} and not tips_off and paid_until is null and active and not free returning id`;
    if (!mine) continue;
    if (await send(c, m)) sent++;
    else await sql`update clients set tip = ${c.tip}, used_notice = ${c.used_notice}, tip_at = case when ${c.since === null} then null else now() - interval '3 days' end where id = ${c.id} and tip = ${tip} and used_notice = ${notice}`;
  }
  return sent;
}
