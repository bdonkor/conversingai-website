/* /client-reviews/plans: start free or choose a plan, prove the email, then the admin page or Paystack. Server: api/client-reviews-admin.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let plan = '', period = 'month', codeId = '', plans = [{ id: 'starter', name: 'Starter', usd: 19, year: 190 }, { id: 'unlimited', name: 'Unlimited', usd: 50, year: 500 }];
  const errors = {
    client_name: 'Please add your business name.', email_address: 'Please check your email address.', website: 'That website address does not look right.',
    rate_limited: 'Too many tries. Please wait a while and try again.', email: 'The email could not be sent. Please try again in a moment.',
    code: 'That code did not work. Use a code from the last 30 minutes, or get a new one.', not_ready: 'Payment is not available right now. Please try again later or contact us.',
    network: 'No connection. Please check your internet and try again.',
  };
  const fault = (d) => { $('error').textContent = d ? errors[d.error] || 'Something went wrong. Please try again.' : ''; $('error').hidden = !d; };
  async function api(body) {
    try {
      return await (await fetch('/api/client-reviews-admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    } catch { return { ok: false, error: 'network' }; }
  }
  async function busy(form, body) {
    const b = form.querySelector('[type=submit]');
    b.disabled = true;
    fault();
    const d = await api(body);
    b.disabled = false;
    if (!d.ok) fault(d);
    return d;
  }

  function prices() {
    if (plan === 'trial') $('join-title').textContent = 'Create your free account';
    const yearly = period === 'year';
    document.querySelectorAll('[data-period]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === period)));
    plans.forEach((p) => {
      const ghs = yearly ? p.ghsYear : p.ghs, big = document.createElement('b');
      big.textContent = '$' + (yearly ? p.year : p.usd);
      document.querySelector(`[data-price=${p.id}]`).replaceChildren(big, yearly ? ' a year' : ' a month');
      document.querySelector(`[data-ghs=${p.id}]`).textContent = ghs ? `About GH₵${ghs.toLocaleString('en-GB')} today` : '';
      if (p.id === plan) $('join-title').textContent = `Create your account: ${p.name}, $${yearly ? `${p.year} a year` : `${p.usd} a month`}`;
    });
  }
  document.querySelectorAll('[data-period]').forEach((b) => { b.onclick = () => { period = b.dataset.period; prices(); }; });

  fetch('/api/client-reviews?plans').then((r) => r.json()).then((d) => {
    if (!d.ok) return;
    plans = d.plans;
    prices();
    $('rates').hidden = !d.plans[0].ghs;
    if (d.ready) return;
    $('soon').hidden = false;
    document.querySelectorAll('[data-plan]').forEach((b) => { b.hidden = b.dataset.plan !== 'trial'; });
  }).catch(() => {});

  document.querySelectorAll('[data-plan]').forEach((b) => {
    b.onclick = () => {
      plan = b.dataset.plan;
      document.querySelectorAll('.plan').forEach((p) => p.classList.toggle('chosen', !!p.querySelector(`[data-plan=${plan}]`)));
      prices();
      $('join').hidden = false;
      $('join').scrollIntoView({ block: 'center' });
      if ($('prove').hidden) $('signup').elements.name.focus({ preventScroll: true });
    };
  });
  $('signup').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const d = await busy(e.target, { action: 'signup', name: f.name.value, email: f.email.value, website: f.website.value });
    if (!d.ok) return;
    codeId = d.id;
    $('sent-to').textContent = `We’ve sent a 6-digit code to ${f.email.value.trim()}. It can take a minute or two. Check your spam folder too.`;
    $('signup').hidden = true;
    $('prove').hidden = false;
    $('code').value = '';
    $('code').focus();
  };
  $('again').onclick = () => { fault(); $('prove').hidden = true; $('signup').hidden = false; };
  $('prove').onsubmit = async (e) => {
    e.preventDefault();
    const d = await busy(e.target, { action: 'verify', id: codeId, code: $('code').value });
    if (!d.ok) return;
    /* Somebody who already has an account sees it first, so nobody pays twice by accident. */
    const p = d.created && plan !== 'trial' ? await busy(e.target, { action: 'pay', plan, period }) : {};
    location.href = p.url || '/client-reviews';
  };
})();
