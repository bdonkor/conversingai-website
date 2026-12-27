/* Approved reviews, newest first: the homepage shows the latest four as
   cards, /review shows them all as a plain list.
   The section stays hidden while there is nothing approved in /admin. */
(function () {
  'use strict';
  const section = document.getElementById('reviews');
  if (!section) return;
  const plain = section.dataset.show === 'all';
  const first = plain ? Infinity : 4;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';

  function starsOf(r) {
    const stars = el('div', 'rv-stars');
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', `${r.rating} out of 5 stars`);
    stars.innerHTML = star.repeat(5);
    [...stars.children].forEach((s, i) => { if (i >= r.rating) s.classList.add('off'); });
    return stars;
  }

  function row(r) {
    const c = el('article', 'rv-row');
    const by = el('p', 'rv-by');
    by.append(el('strong', '', r.name), [r.role, r.business].filter(Boolean).map((x) => ', ' + x).join(''));
    if (r.submitted_at) by.append(' · ' + new Date(r.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
    c.append(starsOf(r), el('p', 'rv-said', r.body), by);
    return c;
  }

  function card(r) {
    const c = el('article', 'rv-card');
    const who = el('div', 'rv-who');
    if (r.photo) {
      const img = el('img', 'rv-face');
      img.alt = '';
      img.loading = 'lazy';
      img.width = img.height = 38;
      img.src = '/api/reviews?photo=' + r.id;
      who.append(img);
    }
    const id = el('div');
    id.append(el('strong', '', r.name));
    const line = [r.role, r.business].filter(Boolean).join(', ');
    if (line) id.append(el('small', '', line));
    who.append(id);
    c.append(starsOf(r), el('p', 'rv-text short', `“${r.body}”`), who);

    const foot = el('div', 'rv-foot');
    if (r.work) foot.append(el('span', 'rv-tag', r.work));
    if (r.kind === 'user') foot.append(el('span', 'rv-tag', 'App user'));
    if (/^https?:\/\//.test(r.website)) {
      const a = el('a', '', 'Visit website →');
      a.href = r.website;
      a.target = '_blank';
      a.rel = 'noopener nofollow';
      foot.append(a);
    }
    if (foot.children.length) c.append(foot);
    return c;
  }

  /* Long reviews are cut to five lines, with a button to open them. */
  function trim(cards) {
    cards.forEach((c) => {
      const p = c.querySelector('.rv-text.short');
      if (!p || !p.clientHeight || c.querySelector('.rv-read') || p.scrollHeight <= p.clientHeight + 2) return;
      const b = el('button', 'rv-read', 'Read more');
      b.type = 'button';
      b.setAttribute('aria-expanded', 'false');
      b.onclick = () => {
        const short = p.classList.toggle('short');
        b.textContent = short ? 'Read more' : 'Read less';
        b.setAttribute('aria-expanded', String(!short));
      };
      p.after(b);
    });
  }

  fetch('/api/reviews').then((r) => r.json()).then((d) => {
    if (!d.ok || !d.reviews.length) return;
    const cards = d.reviews.map(plain ? row : card);
    const grid = section.querySelector('.rv-grid, .rv-list');
    grid.dataset.count = cards.length;
    grid.append(...cards.slice(0, first));
    const more = section.querySelector('.rv-more');
    if (more) more.hidden = cards.length <= first;      // links to the full list on /review
    /* our own app's users are not clients, so do not call them that */
    if (d.reviews.some((r) => r.kind === 'user')) section.querySelector('.highlight').textContent = 'Customers Say';
    section.hidden = false;
    const jump = document.getElementById('see-reviews');
    if (jump) jump.hidden = false;
    /* the list was hidden when the page opened, so go to it now */
    if (plain && location.hash === '#reviews') section.scrollIntoView();
    trim(cards);
    if (document.fonts) document.fonts.ready.then(() => trim(cards));
  }).catch(() => {});
})();
