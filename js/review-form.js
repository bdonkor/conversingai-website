/* /review: the form a client fills in. Open to any client, or personal with ?t=<token>. Server: api/reviews.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const form = $('form');
  const token = new URLSearchParams(location.search).get('t') || '';
  const words = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  let photo = '';

  function say(title, text, link) {
    form.hidden = true;
    $('state').hidden = false;
    $('state-title').textContent = title;
    $('state-text').textContent = text;
    $('state-link').hidden = !link;
    scrollTo(0, 0);
  }
  const thanks = () => say('Thank you!', 'We have your review, and we really appreciate the time you took to write it.', true);

  if (!token) {                       // the open link we send to everyone
    $('work-field').hidden = false;
    $('state').hidden = true;
    form.hidden = false;
  } else fetch('/api/reviews?token=' + encodeURIComponent(token), { cache: 'no-store' })
    .then((r) => r.json().then((d) => ({ status: r.status, d })))
    .then(({ status, d }) => {
      if (status === 404) return say('This link does not work', 'It may have been cut off when it was copied. Please ask us for a new one at info@conversingai.com.', true);
      if (!d.ok) throw new Error();
      if (d.done) return thanks();
      $('hello').textContent = `Hello ${d.name.split(/\s+/)[0]}, how did we do?`;
      if (d.work) $('intro').textContent = `We worked with you on: ${d.work}. Two or three honest sentences are enough.`;
      form.elements.name.value = d.name;
      form.elements.business.value = d.business;
      form.elements.website.value = d.website.replace(/^https?:\/\//, '').replace(/\/$/, '');
      $('state').hidden = true;
      form.hidden = false;
    })
    .catch(() => say('We could not open your review page', 'Please check your internet connection and refresh the page.', false));

  form.addEventListener('change', (e) => {
    if (e.target.name !== 'rating') return;
    const n = Number(e.target.value);
    form.querySelectorAll('.star-row label').forEach((l, i) => l.classList.toggle('on', i < n));
    $('star-word').textContent = words[n];
  });
  form.elements.body.addEventListener('input', (e) => { $('count').textContent = `${e.target.value.length} of 700`; });

  /* Shrink the photo to a small square here, so phone photos of any size work. */
  $('photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    photo = '';
    $('preview').textContent = '+';
    $('error').hidden = true;
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 320;
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 320, 320);
      /* wide or tall logos are fitted whole; ordinary photos fill the circle */
      const ratio = img.naturalWidth / img.naturalHeight;
      const fit = ratio > 1.9 || ratio < 0.5 ? Math.min : Math.max;
      const k = fit(320 / img.naturalWidth, 320 / img.naturalHeight) * (fit === Math.min ? 0.8 : 1);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      x.drawImage(img, (320 - w) / 2, (320 - h) / 2, w, h);
      photo = c.toDataURL('image/jpeg', 0.86);
      const show = new Image();
      show.src = photo;
      show.alt = '';
      $('preview').replaceChildren(show);
    } catch {
      e.target.value = '';
      fail('We could not open that picture. Please try a JPG or PNG, or leave it out.');
    } finally { URL.revokeObjectURL(url); }
  });

  function fail(text, field) {
    $('error').textContent = text;
    $('error').hidden = false;
    if (field) field.focus();
  }
  const errors = {
    rating: 'Please choose a star rating.', body: 'Please write at least one full sentence.', name: 'Please add your name.',
    website: 'That website address does not look right. Please check it or leave it empty.',
    consent: 'Please tick the box so we may show your review.', photo: 'We could not use that picture. Please try another or leave it out.',
    rate_limited: 'Too many tries. Please wait a few minutes and send it again.',
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('error').hidden = true;
    const f = form.elements;
    const rating = Number((form.querySelector('[name=rating]:checked') || {}).value || 0);
    if (!rating) return fail(errors.rating, $('r5'));
    if (f.body.value.trim().length < 20) return fail(errors.body, f.body);
    if (!f.name.value.trim()) return fail(errors.name, f.name);
    if (!f.consent.checked) return fail(errors.consent, f.consent);
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      const r = await fetch('/api/reviews', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, rating, body: f.body.value, name: f.name.value, role: f.role.value,
          business: f.business.value, website: f.website.value, work: f.work.value, leave_blank: f.leave_blank.value, consent: true, photo }),
      });
      const d = await r.json();
      if (d.ok || d.error === 'used') return thanks();
      fail(errors[d.error] || 'Your review was not sent. Please try again in a moment.', f[d.error] instanceof Element ? f[d.error] : null);
    } catch {
      fail('Your review was not sent. Please check your internet connection and try again.');
    } finally {
      button.disabled = false;
      button.textContent = 'Send my review';
    }
  });
})();
