/* /admin: send review links, approve what comes back. Server: api/admin.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let reviews = [], tab = '', codeId = '';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => $('toast').classList.remove('show'), 3500);
  }
  async function api(body) {
    try {
      const r = await fetch('/api/admin', body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : { cache: 'no-store' });
      const d = await r.json();
      if (d.error === 'signed_out') showLogin();
      return d;
    } catch { return { ok: false, error: 'network' }; }
  }
  const messages = {
    network: 'No connection. Please check your internet and try again.',
    rate_limited: 'Too many tries. Please wait a while and try again.',
    email: 'The email could not be sent. Please try again in a moment.',
    code: 'That code is wrong or has expired. Check it, or send a new one.',
    name: 'Please add the client’s name.',
    email_address: 'Please check the email address.',
    website: 'That website address does not look right.',
    changed: 'This review has already changed. The list is now up to date.',
    signed_out: 'Please sign in again.',
  };
  const problem = (d) => messages[d.error] || 'Something went wrong. Please try again.';

  /* ------------------------------------------------------------- sign in */
  function showLogin() {
    $('app').hidden = $('logout').hidden = true;
    $('login').hidden = false;
  }
  function loginError(text) { $('login-error').textContent = text || ''; $('login-error').hidden = !text; }
  async function sendCode(e) {
    const b = e.currentTarget;
    b.disabled = true;
    loginError();
    const d = await api({ action: 'code' });
    b.disabled = false;
    if (!d.ok) return loginError(problem(d));
    codeId = d.id;
    $('ask').hidden = true;
    $('code-form').hidden = false;
    $('code').value = '';
    $('code').focus();
    if (b.id === 'again') toast('New code sent');
  }
  $('send-code').onclick = $('again').onclick = sendCode;
  $('code-form').onsubmit = async (e) => {
    e.preventDefault();
    loginError();
    const b = e.target.querySelector('[type=submit]');
    b.disabled = true;
    const d = await api({ action: 'verify', id: codeId, code: $('code').value });
    b.disabled = false;
    if (!d.ok) return loginError(problem(d));
    $('ask').hidden = false;
    $('code-form').hidden = true;
    load();
  };
  $('logout').onclick = async () => {
    const d = await api({ action: 'logout' });
    if (!d.ok && d.error !== 'signed_out') return toast(problem(d));
    reviews = [];
    $('list').replaceChildren();
    showLogin();
  };

  /* --------------------------------------------------------------- list */
  const empty = {
    new: 'Nothing to approve. New reviews appear here, and you also get an email.',
    live: 'No reviews on the homepage yet. The section stays hidden there until you approve one.',
    hidden: 'No hidden reviews.',
    sent: 'No links waiting. This tab is for personal links only.',
  };
  const date = (s) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const linkOf = (r) => `${location.origin}/review?t=${r.token}`;

  function whatsapp(r) {
    let n = r.contact_phone.replace(/\D/g, '');
    if (/^0\d{9}$/.test(n)) n = '233' + n.slice(1);      // a Ghana number typed locally
    const text = `Hello ${r.client_name.split(/\s+/)[0]}, thank you for working with Conversing AI. ` +
      `Could you leave us a short, honest review? It takes about two minutes: ${linkOf(r)}`;
    return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
  }

  async function act(b, r, action, done) {
    b.disabled = true;
    const d = await api({ action, id: r.id });
    b.disabled = false;
    toast(d.ok ? done : problem(d));
    if (d.ok || d.error === 'changed') load();
  }
  function button(cls, text, onclick) {
    const b = el('button', 'btn small ' + cls, text);
    b.type = 'button';
    b.onclick = () => onclick(b);
    return b;
  }

  function item(r) {
    const waiting = r.status === 'sent';
    const box = el('article', 'item ' + (r.status === 'hidden' ? 'hidden-item' : r.status));
    const who = el('div', 'who');
    const name = r.name || r.client_name;
    const av = el('span', 'avatar', name.charAt(0).toUpperCase());
    if (r.photo) {
      const img = el('img');
      img.src = '/api/admin?photo=' + r.id;
      img.alt = '';
      av.replaceChildren(img);
    }
    const text = el('div');
    text.append(el('strong', '', name),
      el('small', '', [r.role, r.business, r.website.replace(/^https?:\/\//, '').replace(/\/$/, '')].filter(Boolean).join(' · ')),
      el('small', '', (waiting ? 'Link made ' : 'Received ') + date(r.submitted_at || r.created_at)));
    who.append(av, text);
    if (r.kind === 'user') who.append(el('span', 'tag', 'App user'));
    if (r.work) who.append(el('span', 'tag', r.work));
    if (r.featured) who.append(el('span', 'tag', 'Large card'));
    box.append(who);

    const actions = el('div', 'actions');
    if (waiting) {
      box.append(el('p', 'linkbox', linkOf(r)));
      const wa = el('a', 'btn small', 'Send on WhatsApp');
      wa.href = whatsapp(r);
      wa.target = '_blank';
      wa.rel = 'noopener';
      actions.append(wa, button('ghost', 'Copy link', () => {
        copy(linkOf(r));
      }));
      if (r.contact_email) actions.append(button('ghost', 'Send by email', (b) => {
        if (confirm(`Email this link to ${r.contact_email}?`)) act(b, r, 'email', 'Email sent');
      }));
    } else {
      const stars = el('span', 'rating', '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating));
      stars.setAttribute('role', 'img');
      stars.setAttribute('aria-label', `${r.rating} out of 5 stars`);
      who.append(stars);
      box.append(el('p', 'quote', r.body));
      if (r.status !== 'live') actions.append(button('', r.status === 'new' ? 'Approve' : 'Put on the homepage', (b) => act(b, r, 'approve', 'Now on the homepage')));
      if (r.status === 'live' && !r.featured) actions.append(button('', 'Make it the large card', (b) => act(b, r, 'feature', 'This is now the large card')));
      if (r.status !== 'hidden') actions.append(button('ghost', r.status === 'live' ? 'Take off the homepage' : 'Keep hidden', (b) => act(b, r, 'hide', 'Hidden from the homepage')));
    }
    actions.append(button('danger', 'Delete', (b) => {
      const what = waiting ? `Delete the link for ${name}? It will stop working.` : `Delete the review from ${name} for good? This cannot be undone.`;
      if (confirm(what)) act(b, r, 'delete', 'Deleted');
    }));
    box.append(actions);
    return box;
  }

  function draw() {
    document.querySelectorAll('.tabs button').forEach((b) => {
      b.querySelector('b').textContent = reviews.filter((r) => r.status === b.dataset.tab).length;
      b.setAttribute('aria-current', String(b.dataset.tab === tab));
    });
    const rows = reviews.filter((r) => r.status === tab);
    if (tab === 'live') rows.sort((a, b) => b.featured - a.featured || new Date(b.approved_at) - new Date(a.approved_at));
    $('list').replaceChildren(...(rows.length ? rows.map(item) : [el('p', 'empty', empty[tab])]));
  }
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; draw(); }; });

  async function load() {
    const d = await api();
    if (!d.ok) {
      if (d.error !== 'signed_out') { if ($('app').hidden) { showLogin(); loginError(problem(d)); } else toast(problem(d)); }
      return;
    }
    reviews = d.reviews;
    if (!tab) tab = ['new', 'sent', 'live'].find((t) => reviews.some((r) => r.status === t)) || 'new';
    $('login').hidden = true;
    $('app').hidden = $('logout').hidden = false;
    draw();
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Link copied'); } catch { toast('Select the link above and copy it'); }
  }

  /* -------------------------------------------- the open link, for anyone */
  const openLink = location.origin + '/review';
  $('open-link').textContent = openLink;
  $('open-copy').onclick = () => copy(openLink);
  $('open-wa').href = 'https://wa.me/?text=' + encodeURIComponent('Hello, thank you for working with Conversing AI. ' +
    `Could you leave us a short, honest review? It takes about two minutes: ${openLink}`);

  /* ------------------------------------------------------ personal link */
  function toggleInvite(open) {
    $('invite').hidden = !open;
    $('new').setAttribute('aria-expanded', String(open));
    $('invite-error').hidden = true;
    if (open) $('invite').elements.client_name.focus();
  }
  $('new').onclick = () => toggleInvite($('invite').hidden);
  $('cancel').onclick = () => toggleInvite(false);
  $('invite').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, b = f.querySelector('[type=submit]');
    b.disabled = true;
    const d = await api({ action: 'invite', ...Object.fromEntries(new FormData(f)) });
    b.disabled = false;
    if (!d.ok) { $('invite-error').textContent = problem(d); $('invite-error').hidden = false; return; }
    f.reset();
    toggleInvite(false);
    tab = 'sent';
    await load();
    toast('Link ready. Send it to your client.');
  };

  load();
})();
