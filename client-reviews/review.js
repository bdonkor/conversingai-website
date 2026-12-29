/* /r/<client>: the form a customer fills in, in the client's name, logo and colour. Server: api/client-reviews.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const form = $('form'), client = location.pathname.split('/').pop();
  const words = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  let photo = '', site = '';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  function say(title, text) {
    form.hidden = true;
    $('state').hidden = false;
    $('state-title').textContent = title;
    $('state-text').textContent = text;
    $('state-link').hidden = !/^https?:/.test(site);
    if (site) $('state-link').href = site;
    scrollTo(0, 0);
  }

  fetch('/api/client-reviews?c=' + encodeURIComponent(client)).then((r) => r.json().then((d) => ({ status: r.status, d }))).then(({ status, d }) => {
    if (status === 404) return say('This link does not work', 'It may have been cut off when it was copied. Please ask for a new one.');
    if (!d.ok) throw new Error();
    site = d.website;
    document.title = `Review ${d.name}`;
    document.body.style.setProperty('--bg', d.color);
    document.body.style.setProperty('--fg', d.text);
    document.body.classList.toggle('light-card', !/^#fff/i.test(d.text));   // the yellow stars get a thin dark edge there, or they would vanish
    if (d.logo) {
      const img = el('img');
      img.src = '/api/client-reviews?logo=' + encodeURIComponent(client);
      img.alt = d.name;
      $('head').append(img);
    } else $('head').textContent = d.name;
    $('consent-text').textContent = `This is my honest opinion, and ${d.name} may show it on its website with my name, job title, business and photo.`;
    $('fine').textContent = `${d.name} reads every review before it appears. To change or remove yours later, contact them.`;
    $('state').hidden = true;
    form.hidden = false;
    add(d);
    $('reviews').hidden = !d.reviews.length;
    if (location.hash === '#reviews') $('reviews').scrollIntoView();
  }).catch(() => say('We could not open this page', 'Please check your internet connection and refresh the page.'));

  let shown = 0;
  function add(d) {
    shown += d.reviews.length;
    $('more').hidden = !d.more;
    d.reviews.forEach((r) => {
      const row = el('article', 'row'), by = el('p'), stars = el('span', 'rating', '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating));
      stars.setAttribute('role', 'img');
      stars.setAttribute('aria-label', `${r.rating} out of 5 stars`);
      by.append(el('strong', '', r.name), [r.role, r.business].filter(Boolean).map((x) => ', ' + x).join('') + ' · ' +
        new Date(r.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
      row.append(stars, el('p', '', r.body), by);
      $('rows').append(row);
    });
  }
  $('more').onclick = async (e) => {
    e.target.disabled = true;
    try { add(await (await fetch(`/api/client-reviews?c=${encodeURIComponent(client)}&from=${shown}`)).json()); } catch { /* the button stays, to try again */ }
    e.target.disabled = false;
  };

  form.addEventListener('change', (e) => {
    if (e.target.name !== 'rating') return;
    const n = Number(e.target.value);
    form.querySelectorAll('.star-row label').forEach((l, i) => l.classList.toggle('on', i < n));
    $('star-word').textContent = words[n];
  });
  form.elements.body.addEventListener('input', (e) => { $('count').textContent = `${e.target.value.length} of 700`; });
  $('photo').addEventListener('change', async (e) => {
    photo = '';
    $('preview').textContent = '+';
    $('error').hidden = true;
    if (!e.target.files[0]) return;
    try {
      photo = await window.shrinkPicture(e.target.files[0]);
      const img = el('img');
      img.src = photo;
      img.alt = '';
      $('preview').replaceChildren(img);
    } catch { e.target.value = ''; fail(errors.photo); }
  });

  function fail(text, field) {
    $('error').textContent = text;
    $('error').hidden = false;
    if (field) field.focus();
  }
  const errors = {
    rating: 'Please choose a star rating.', body: 'Please write at least one full sentence.', name: 'Please add your name.',
    consent: 'Please tick the box so your review may be shown.', photo: 'We could not use that picture. Please try a JPG or PNG, or leave it out.',
    rate_limited: 'Too many tries. Please wait a few minutes and send it again.',
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('error').hidden = true;
    const f = form.elements, rating = Number((form.querySelector('[name=rating]:checked') || {}).value || 0);
    if (!rating) return fail(errors.rating, $('r5'));
    if (f.body.value.trim().length < 20) return fail(errors.body, f.body);
    if (!f.name.value.trim()) return fail(errors.name, f.name);
    if (!f.consent.checked) return fail(errors.consent, f.consent);
    const b = form.querySelector('[type=submit]');
    b.disabled = true;
    b.textContent = 'Sending…';
    try {
      const r = await fetch('/api/client-reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client, rating, body: f.body.value, name: f.name.value, role: f.role.value, business: f.business.value,
          leave_blank: f.leave_blank.value, consent: true, photo }) });
      const d = await r.json();
      if (d.ok) return say('Thank you!', 'Your review was sent. We appreciate the time you took to write it.');
      fail(errors[d.error] || 'Your review was not sent. Please try again in a moment.');
    } catch { fail('Your review was not sent. Please check your internet connection and try again.'); } finally {
      b.disabled = false;
      b.textContent = 'Send my review';
    }
  });
})();
