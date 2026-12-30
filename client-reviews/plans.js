/* /client-reviews/plans: start free or choose a pack of credits, prove the email, then the admin page or Paystack. Server: api/client-reviews-admin.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let pack = '', codeId = '';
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

  fetch('/api/client-reviews?plans').then((r) => r.json()).then((d) => {
    if (!d.ok) return;
    for (const p of d.packs) document.querySelector(`[data-ghs="${p.id}"]`).textContent = p.ghs ? `About GH₵${p.ghs.toLocaleString('en-GB')} today` : '';
    $('rates').hidden = !d.packs[0].ghs;
    if (d.ready) return;
    $('soon').hidden = false;
    document.querySelectorAll('[data-pack]').forEach((b) => { b.hidden = b.dataset.pack !== 'free'; });
  }).catch(() => {});

  document.querySelectorAll('[data-pack]').forEach((b) => {
    b.onclick = () => {
      pack = b.dataset.pack;
      document.querySelectorAll('.plan').forEach((p) => p.classList.toggle('chosen', !!p.querySelector(`[data-pack="${pack}"]`)));
      $('join-title').textContent = pack === 'free' ? 'Create your free account' : `Create your account, then buy ${pack} credits`;
      $('join').hidden = false;
      $('join').scrollIntoView({ block: 'center' });
      if ($('prove').hidden) $('signup').elements.name.focus({ preventScroll: true });
    };
  });
  /* A link to /client-reviews/plans#join opens the free sign-up straight away. */
  if (location.hash === '#join') document.querySelector('[data-pack="free"]').click();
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
    const p = d.created && pack !== 'free' ? await busy(e.target, { action: 'pay', pack }) : {};
    location.href = p.url || '/client-reviews';
  };
})();
