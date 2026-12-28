/* /client-reviews: the owner manages clients; a client approves their own reviews. Server: api/client-reviews-admin.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let reviews = [], client = null, tab = '', codeId = '', editing = null, logo = '';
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
    code: 'That code is wrong or has expired. Check it, or get a new one.',
    email_address: 'Please check the email address.', client_name: 'Please add the business name.',
    owner_email: 'That is your own sign-in email. Each client needs a different one.',
    email_taken: 'Another client already uses that email.', slug_taken: 'That short name is taken. Please choose another.',
    slug: 'The short name can only have small letters, numbers and single dashes.',
    website: 'That website address does not look right.', color: 'Please choose a colour.',
    photo: 'We could not use that picture. Please try a JPG or PNG.',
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
    $('sent-to').textContent = `If ${$('email').value.trim()} has an account, a code is on its way. Check your spam folder too.`;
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
  function clientItem(c) {
    const box = el('article', 'item ' + (c.active ? 'live' : 'off'));
    const who = el('div', 'who'), text = el('div');
    text.append(el('strong', '', c.name), el('small', '', [c.email, c.website.replace(/^https?:\/\//, '').replace(/\/$/, '')].filter(Boolean).join(' · ')));
    who.append(text, el('span', 'tag', c.active ? `${c.live} on the website` : 'Switched off'));
    if (c.waiting) who.append(el('span', 'tag', `${c.waiting} to approve`));
    const actions = el('div', 'actions');
    actions.append(button('', 'Open', () => { client = c.id; tab = ''; load(); scrollTo(0, 0); }), button('ghost', 'Edit', () => form(c)));
    if (c.active) {
      actions.append(button('ghost', 'Email sign-in steps', (b) => {
        if (confirm(`Email ${c.email} how to sign in?`)) act(b, { action: 'welcome', id: c.id }, 'Email sent');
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
    if (c) for (const k of ['name', 'email', 'website', 'color']) f.elements[k].value = c[k];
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
      slug: v.slug.value, website: v.website.value, color: v.color.value, logo });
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
      b.querySelector('b').textContent = reviews.filter((r) => r.status === b.dataset.tab).length;
      b.setAttribute('aria-current', String(b.dataset.tab === tab));
    });
    const rows = reviews.filter((r) => r.status === tab);
    $('list').replaceChildren(...(rows.length ? rows.map(item) : [el('p', 'empty', empty[tab])]));
  }
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; draw(); }; });
  $('back').onclick = () => { client = null; load(); };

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
      builder: [['Add the “Embed”, “Custom Liquid” or “Code” block to the page.', 'Paste the code into it.', 'Publish. Some cheaper plans do not allow custom code.'], plain],
    };
    const [steps, code] = ways[$('kind').value];
    $('steps').replaceChildren(...steps.map((s) => el('li', '', s)));
    $('snippet').textContent = code;
  }

  async function load() {
    const d = await api(null, client ? '?client=' + client : '');
    if (!d.ok) {
      if (d.error === 'signed_out') return;
      if ($('clients').hidden && $('app').hidden) { show('login'); fault('login-error', problem(d)); } else toast(problem(d));
      return;
    }
    if (d.clients) {
      $('client-list').replaceChildren(...(d.clients.length ? d.clients.map(clientItem) : [el('p', 'empty', 'No clients yet. Press “Add client” to start.')]));
      return show('clients');
    }
    reviews = d.reviews;
    if (!tab) tab = reviews.some((r) => r.status === 'new') || !reviews.some((r) => r.status === 'live') ? 'new' : 'live';
    $('back').hidden = !d.owner;
    $('title').textContent = d.client.name + (d.client.active ? '' : ' (switched off)');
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
  load();
})();
