/* /client-reviews: the owner manages clients; a client approves their own reviews. Server: api/client-reviews-admin.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let reviews = [], counts = {}, client = null, tab = '', codeId = '', editing = null, logo = '', profile = null, profileLogo = '', period = 'month';
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => $('toast').classList.remove('show'), 3500);
  }
  const show = (id) => {
    ['login', 'clients', 'app'].forEach((x) => { $(x).hidden = x !== id; });
    $('logout').hidden = id === 'login';
  };
  async function api(body, query) {
    try {
      const r = await fetch('/api/client-reviews-admin' + (query || ''), body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
      const d = await r.json();
      if (d.error === 'signed_out') show('login');
      return d;
    } catch { return { ok: false, error: 'network' }; }
  }
  const messages = {
    network: 'No connection. Please check your internet and try again.',
    rate_limited: 'Too many tries. Please wait a while and try again.',
    email: 'The email could not be sent. Please try again in a moment.',
    code: 'That code did not work. Use a code from the last 30 minutes, or get a new one.',
    email_address: 'Please check the email address.', client_name: 'Please add the business name.',
    owner_email: 'That is your own sign-in email. Each client needs a different one.',
    email_taken: 'Another client already uses that email.', slug_taken: 'That short name is taken. Please choose another.',
    slug: 'The short name can only have small letters, numbers and single dashes.',
    website: 'That website address does not look right.', color: 'Please choose a colour.',
    photo: 'We could not use that picture. Please try a JPG or PNG.',
    limit: 'You have used all the reviews on your plan. Choose a bigger plan, or delete some old ones.',
    payment_needed: 'Please choose a plan first.', payment: 'The payment page did not open. Please try again in a moment.',
    not_ready: 'Payment is not available right now. Please try again later.',
    changed: 'This has already changed. The list is now up to date.', signed_out: 'Please sign in again.',
  };
  const problem = (d) => messages[d.error] || 'Something went wrong. Please try again.';
  const fault = (id, text) => { $(id).textContent = text || ''; $(id).hidden = !text; };
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('Select the text and copy it'); }
  }
  function button(cls, text, onclick) {
    const b = el('button', 'btn ' + cls, text);
    b.type = 'button';
    b.onclick = () => onclick(b);
    return b;
  }

  /* ------------------------------------------------------------- sign in */
  $('ask').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('[type=submit]');
    b.disabled = true;
    fault('login-error');
    const d = await api({ action: 'code', email: $('email').value });
    b.disabled = false;
    if (!d.ok) return fault('login-error', problem(d));
    codeId = d.id;
    $('sent-to').textContent = `If ${$('email').value.trim()} has an account, a code is on its way. It can take a minute or two. Check your spam folder too.`;
    $('ask').hidden = true;
    $('code-form').hidden = false;
    $('code').value = '';
    $('code').focus();
  };
  $('again').onclick = () => { fault('login-error'); $('code-form').hidden = true; $('ask').hidden = false; $('email').focus(); };
  $('code-form').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('[type=submit]');
    b.disabled = true;
    fault('login-error');
    const d = await api({ action: 'verify', id: codeId, code: $('code').value });
    b.disabled = false;
    if (!d.ok) return fault('login-error', problem(d));
    $('code-form').hidden = true;
    $('ask').hidden = false;
    client = null;
    load();
  };
  $('logout').onclick = async () => {
    const d = await api({ action: 'logout' });
    if (!d.ok && d.error !== 'signed_out') return toast(problem(d));
    location.reload();
  };

  /* ------------------------------------------------------------- clients */
  const date = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const planName = (id) => (id === 'unlimited' ? 'Unlimited' : 'Starter');
  function standing(c) {
    return { free: 'No payment needed', trial: 'Free trial', active: `${planName(c.plan)}, paid until ${date(c.paid_until)}`,
      grace: `${planName(c.plan)}, ended ${date(c.paid_until)}`, ended: `Not renewed since ${date(c.paid_until)}` }[c.state];
  }
  function clientItem(c) {
    const box = el('article', 'item ' + (c.active ? 'live' : 'off'));
    const who = el('div', 'who'), text = el('div');
    text.append(el('strong', '', c.name), el('small', '', [c.email, c.website.replace(/^https?:\/\//, '').replace(/\/$/, '')].filter(Boolean).join(' · ')));
    who.append(text, el('span', 'tag', c.active ? `${c.live} on the website` : 'Switched off'), el('span', 'tag', standing(c)));
    if (c.waiting) who.append(el('span', 'tag', `${c.waiting} to approve`));
    const actions = el('div', 'actions');
    actions.append(button('', 'Open', () => { client = c.id; tab = ''; load(); scrollTo(0, 0); }), button('ghost', 'Edit', () => form(c)));
    if (c.active) {
      actions.append(button('ghost', 'Email the welcome steps', (b) => {
        if (confirm(`Email ${c.email} their link, how to sign in and how to add the code?`)) act(b, { action: 'welcome', id: c.id }, 'Email sent');
      }), button('danger', 'Switch off', (b) => {
        if (confirm(`Switch off ${c.name}? Their reviews disappear from their website and they cannot sign in. Nothing is deleted.`)) act(b, { action: 'switch', id: c.id, on: false }, 'Switched off');
      }));
    } else {
      actions.append(button('ghost', 'Switch on', (b) => act(b, { action: 'switch', id: c.id, on: true }, 'Switched on')),
        button('danger', 'Delete', (b) => {
          if (confirm(`Delete ${c.name} and all their reviews for good? This cannot be undone.`)) act(b, { action: 'delete-client', id: c.id }, 'Deleted');
        }));
    }
    box.append(who, actions);
    return box;
  }
  function form(c) {
    editing = c || null;
    logo = '';
    const f = $('client-form');
    f.reset();
    fault('form-error');
    $('form-title').textContent = c ? `Edit ${c.name}` : 'Add a client';
    $('slug-field').hidden = !!c;
    if (c) {
      for (const k of ['name', 'email', 'website', 'color']) f.elements[k].value = c[k];
      f.elements.free.checked = c.free;
    }
    f.hidden = false;
    f.scrollIntoView({ block: 'center' });
    f.elements.name.focus({ preventScroll: true });
  }
  $('add').onclick = () => form();
  $('cancel').onclick = () => { $('client-form').hidden = true; };
  const suggest = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-$/, '');
  $('client-form').elements.name.addEventListener('change', (e) => {
    const s = $('client-form').elements.slug;
    if (!editing && !s.value) s.value = suggest(e.target.value);
  });
  $('logo').onchange = async (e) => {
    logo = '';
    fault('form-error');
    if (!e.target.files[0]) return;
    try { logo = await window.shrinkPicture(e.target.files[0], 'logo'); } catch { e.target.value = ''; fault('form-error', messages.photo); }
  };
  $('client-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, b = f.querySelector('[type=submit]'), v = f.elements;
    b.disabled = true;
    const d = await api({ action: 'save-client', id: editing ? editing.id : undefined, name: v.name.value, email: v.email.value,
      slug: v.slug.value, website: v.website.value, color: v.color.value, free: v.free.checked, logo });
    b.disabled = false;
    if (!d.ok) return fault('form-error', problem(d));
    f.hidden = true;
    if (editing) { toast('Saved'); return load(); }
    client = d.id;
    tab = '';
    await load();
    $('install').open = true;
    toast('Client added. Here is their link and code.');
  };

  /* ------------------------------------------------------------- reviews */
  const empty = { new: 'Nothing to approve. New reviews appear here, and you also get an email.',
    live: 'No reviews on the website yet. The section stays empty there until you approve one.', hidden: 'No hidden reviews.' };
  async function act(b, body, done) {
    b.disabled = true;
    const d = await api(body);
    b.disabled = false;
    toast(d.ok ? done : problem(d));
    if (d.ok || d.error === 'changed') load();
    if (d.error === 'payment_needed') load();
  }
  function item(r) {
    const box = el('article', 'item ' + (r.status === 'hidden' ? 'off' : r.status));
    const who = el('div', 'who'), text = el('div'), av = el('span', 'avatar', r.name.charAt(0).toUpperCase());
    if (r.photo) {
      const img = el('img');
      img.src = '/api/client-reviews-admin?photo=' + r.id;
      img.alt = '';
      av.replaceChildren(img);
    }
    text.append(el('strong', '', r.name), el('small', '', [r.role, r.business].filter(Boolean).join(', ')),
      el('small', '', 'Received ' + new Date(r.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })));
    const stars = el('span', 'rating', '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating));
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', `${r.rating} out of 5 stars`);
    who.append(av, text, stars);
    const actions = el('div', 'actions');
    if (r.status !== 'live') actions.append(button('', r.status === 'new' ? 'Approve' : 'Put on the website', (b) => act(b, { action: 'approve', id: r.id }, 'Now on the website')));
    if (r.status !== 'hidden') actions.append(button('ghost', r.status === 'live' ? 'Take off the website' : 'Keep hidden', (b) => act(b, { action: 'hide', id: r.id }, 'Hidden from the website')));
    actions.append(button('danger', 'Delete', (b) => {
      if (confirm(`Delete the review from ${r.name} for good? This cannot be undone.`)) act(b, { action: 'delete', id: r.id }, 'Deleted');
    }));
    box.append(who, el('p', 'quote', r.body), actions);
    return box;
  }
  function draw() {
    document.querySelectorAll('.tabs button').forEach((b) => {
      b.querySelector('b').textContent = counts[b.dataset.tab];
      b.setAttribute('aria-current', String(b.dataset.tab === tab));
    });
    $('list').replaceChildren(...(reviews.length ? reviews.map(item) : [el('p', 'empty', empty[tab])]));
    $('more').hidden = reviews.length >= counts[tab];
  }
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; load(); }; });
  $('more').onclick = async (e) => {
    e.target.disabled = true;
    const d = await api(null, address(reviews.length));
    e.target.disabled = false;
    if (!d.ok) return toast(problem(d));
    const seen = new Set(reviews.map((r) => r.id));
    reviews.push(...d.reviews.filter((r) => !seen.has(r.id)));
    counts = d.counts;
    draw();
  };
  $('back').onclick = () => { client = null; load(); };

  /* ------------------------------------------------------------- plan and payment */
  function planCard(p, now) {
    const box = el('section', 'panel plan' + (p.limit ? '' : ' dark')), price = el('p', 'price'), yearly = period === 'year', ghs = yearly ? p.ghsYear : p.ghs, list = el('ul');
    price.append(el('b', '', '$' + (yearly ? p.year : p.usd)), yearly ? ' a year' : ' a month');
    list.append(el('li', '', p.limit ? `Up to ${p.limit.toLocaleString('en-GB')} reviews` : 'Unlimited reviews'));
    box.append(el('h2', '', p.name), price, el('p', 'ghs', ghs ? `You pay GH₵${ghs.toLocaleString('en-GB')}` : ''), list,
      button('wide', now === p.id ? `Pay for another ${period}` : `Pay for ${p.name}`, (b) => pay(b, p.id, period)));
    return box;
  }
  async function pay(b, plan, period) {
    b.disabled = true;
    const d = await api({ action: 'pay', plan, period });
    if (d.ok) { location.href = d.url; return; }
    b.disabled = false;
    toast(problem(d));
  }
  function invoice(b) {
    const i = b.invoice;
    $('invoice').hidden = !i;
    if (!i) return;
    const plan = b.plans.find((p) => p.id === i.plan), ghs = i.period === 'year' ? plan.ghsYear : plan.ghs;
    $('inv-number').textContent = `Invoice ${i.number}`;
    $('inv-dates').textContent = `Issued ${date(i.issued_at)}. Please pay by ${date(i.due_at)}.`;
    $('inv-to').replaceChildren(i.name, el('br'), i.email);
    $('inv-item').textContent = `Conversing Reviews, ${plan.name} plan, one ${i.period}`;
    $('inv-usd').textContent = `$${i.usd}`;
    $('inv-total').textContent = `$${i.usd}` + (ghs ? ` (GH₵${ghs.toLocaleString('en-GB')})` : '');
    $('inv-note').textContent = 'You pay in cedis at the rate on the day you pay, by mobile money or card.' + (b.ready ? '' : ' Online payment is not available right now. Please contact us to pay.');
    $('inv-pay').hidden = !b.ready;
    $('inv-pay').onclick = (e) => pay(e.target, i.plan, i.period);
  }
  $('inv-print').onclick = () => print();
  function billing(d) {
    const b = d.billing, used = b.limit ? `${b.used} of ${b.limit.toLocaleString('en-GB')} reviews used. ` : '';
    $('billing').hidden = d.owner;
    $('invoice').hidden = true;
    if (d.owner) return;
    invoice(b);
    const full = b.limit !== null && b.used >= b.limit;
    const upgrade = b.state === 'trial' || b.state === 'free';
    const [title, text] = {
      free: ['Free account', 'Your account is active, with no limit on reviews and nothing to pay. If you upgrade, the plan you choose takes the place of this free account.'],
      trial: ['Free trial', `${b.used} of ${b.limit} free reviews used. ` + (full ? 'New reviews still arrive. Choose a plan to approve them.' : 'Try everything first. You only pay if you want more.')],
      active: [`${planName(b.plan)} plan`, `${used}Paid until ${date(b.paid_until)}.` + (full ? ' New reviews still arrive, but you need Unlimited to approve them.' : '')],
      grace: ['Your plan has ended', `It ended on ${date(b.paid_until)}. Pay the invoice above before your reviews come off your website.`],
      ended: ['Your reviews are off your website', `Your plan ended on ${date(b.paid_until)}. Nothing was deleted. Pay the invoice above and everything comes back.`],
    }[b.state];
    $('plan-title').textContent = title;
    $('plan-text').textContent = text;
    if (b.ready === false) $('plan-text').textContent += ' Paid plans open soon.';
    $('show-plans').textContent = upgrade ? 'Upgrade' : b.invoice ? 'Choose another plan' : 'Renew or change plan';
    $('show-plans').classList.toggle('ghost', !upgrade);
    $('show-plans').hidden = !b.ready;
    const open = b.ready && upgrade && (full || location.hash === '#plans');   // #plans comes from the emails
    const cards = () => {
      document.querySelectorAll('[data-period]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.period === period)));
      $('plan-list').replaceChildren(...(b.plans || []).map((p) => planCard(p, b.plan)));
    };
    document.querySelectorAll('[data-period]').forEach((x) => { x.onclick = () => { period = x.dataset.period; cards(); }; });
    cards();
    showPlans(open);
  }
  const showPlans = (on) => ['period', 'plan-list', 'plan-fine'].forEach((id) => { $(id).hidden = !on; });
  $('show-plans').onclick = () => showPlans($('plan-list').hidden);

  $('edit-profile').onclick = () => {
    const f = $('profile');
    f.reset();
    profileLogo = '';
    fault('profile-error');
    for (const k of ['name', 'website', 'color']) f.elements[k].value = profile[k];
    f.hidden = false;
    f.scrollIntoView({ block: 'center' });
  };
  $('profile-cancel').onclick = () => { $('profile').hidden = true; };
  $('profile').elements.logo.onchange = async (e) => {
    profileLogo = '';
    fault('profile-error');
    if (!e.target.files[0]) return;
    try { profileLogo = await window.shrinkPicture(e.target.files[0], 'logo'); } catch { e.target.value = ''; fault('profile-error', messages.photo); }
  };
  $('profile').onsubmit = async (e) => {
    e.preventDefault();
    const v = e.target.elements, b = e.target.querySelector('[type=submit]');
    b.disabled = true;
    const d = await api({ action: 'save-profile', name: v.name.value, website: v.website.value, color: v.color.value, logo: profileLogo });
    b.disabled = false;
    if (!d.ok) return fault('profile-error', problem(d));
    $('profile').hidden = true;
    toast('Saved');
    load();
  };

  /* Coming back from Paystack. Mobile money can take a moment, so ask a few times. */
  async function returned(reference) {
    history.replaceState(null, '', location.pathname);
    toast('Checking your payment…');
    let d;
    for (let i = 0; i < 6; i++) {
      d = await api({ action: 'confirm', reference });
      if (d.payment !== 'pending') break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    await load();
    toast({ paid: $('login').hidden ? 'Thank you. Your payment was received.' : 'Payment received. Sign in to continue.',
      pending: 'Your payment is still being confirmed. We will email you as soon as it arrives.' }[d.payment] || 'The payment was not finished, so nothing has changed.');
  }

  /* The code to paste, and where, for each kind of website */
  function showCode(link) {
    const src = `${location.origin}/client-reviews/widget.js`, place = `<div data-client-reviews="${link}"></div>`, tag = `<script src="${src}" async><\/script>`;
    const plain = `${place}\n${tag}`;
    const ways = {
      html: [['Open the page’s HTML file.', 'Paste the code where the reviews should appear.', 'Save and publish, for example by pushing to GitHub.'], plain],
      next: [['Put the import at the top of the page or component file.', 'Put the other two lines where the reviews should appear.', 'Push to publish.'],
        `import Script from 'next/script';\n\n${place.replace('></div>', ' />')}\n<Script src="${src}" />`],
      react: [['Put the script line in index.html, before </body>.', 'Put the div line in the component where the reviews should appear.', 'Push to publish.'],
        `<!-- index.html -->\n${tag}\n\n{/* your component */}\n${place.replace('></div>', ' />')}`],
      wordpress: [['Open the page and add a “Custom HTML” block.', 'Paste the code into it.', 'Press Update. You need to be an administrator of the site.'], plain],
      wix: [['Add an “Embed HTML” box to the page.', 'Paste the code into it and make the box about 400 pixels high.', 'Publish.'], plain],
      shopify: [['In the theme editor, add a “Custom Liquid” section.', 'Paste the code into it.', 'Save.'], plain],
      squarespace: [['Add a “Code” block to the page.', 'Paste the code into it.', 'Save. You need the Core plan or higher.'], plain],
      webflow: [['Add a “Code Embed” element to the page.', 'Paste the code into it.', 'Publish. You need a paid plan.'], plain],
      other: [['Add your website builder’s HTML or embed block to the page.', 'Paste the code into it.', 'Save and publish.'], plain],
    };
    $('guide').href = `/client-reviews/guide?c=${link.split('/').pop()}#${$('kind').value}`;
    const [steps, code] = ways[$('kind').value];
    $('steps').replaceChildren(...steps.map((s) => el('li', '', s)));
    $('snippet').textContent = code;
  }

  const address = (from) => '?' + new URLSearchParams({ ...(client && { client }), ...(tab && { status: tab }), ...(from && { from }) });
  async function load() {
    const d = await api(null, address());
    if (!d.ok) {
      if (d.error === 'signed_out') return;
      if ($('clients').hidden && $('app').hidden) { show('login'); fault('login-error', problem(d)); } else toast(problem(d));
      return;
    }
    if (d.clients) {
      $('client-list').replaceChildren(...(d.clients.length ? d.clients.map(clientItem) : [el('p', 'empty', 'No clients yet. Press “Add client” to start.')]));
      return show('clients');
    }
    profile = d.client;
    billing(d);
    $('work').hidden = !!d.locked;
    $('back').hidden = !d.owner;
    $('title').textContent = d.client.name + (d.client.active ? '' : ' (switched off)');
    if (d.locked) return show('app');
    reviews = d.reviews;
    counts = d.counts;
    tab = d.status;
    const link = `${location.origin}/r/${d.client.slug}`;
    $('link').textContent = link;
    showCode(link);
    $('kind').onchange = () => showCode(link);
    $('copy-link').onclick = () => copy(link, 'Link copied');
    $('copy-code').onclick = () => copy($('snippet').textContent, 'Code copied');
    $('wa').href = 'https://wa.me/?text=' + encodeURIComponent(`Hello, thank you for choosing ${d.client.name}. Could you leave us a short, honest review? It takes about two minutes: ${link}`);
    show('app');
    draw();
  }
  const reference = new URLSearchParams(location.search).get('reference');
  if (reference) returned(reference); else load();
})();
