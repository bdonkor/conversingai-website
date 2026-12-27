/* Homepage reviews. The section stays hidden unless there is one approved in /admin. */
(function () {
  'use strict';
  const section = document.getElementById('reviews');
  if (!section) return;
  const FIRST = 6;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';

  function card(r) {
    const c = el('article', 'rv-card');
    const stars = el('div', 'rv-stars');
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', `${r.rating} out of 5 stars`);
    stars.innerHTML = star.repeat(5);
    [...stars.children].forEach((s, i) => { if (i >= r.rating) s.classList.add('off'); });

    const who = el('div', 'rv-who');
    const face = el('span', 'rv-face', r.name.charAt(0).toUpperCase());
    face.setAttribute('aria-hidden', 'true');
    if (r.photo) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.width = img.height = 52;
      img.src = '/api/reviews?photo=' + r.id;
      face.replaceChildren(img);
    }
    const id = el('div');
    id.append(el('strong', '', r.name));
    const line = [r.role, r.business].filter(Boolean).join(', ');
    if (line) id.append(el('small', '', line));
    who.append(face, id);
    c.append(stars, el('p', 'rv-text', `“${r.body}”`), who);

    const foot = el('div', 'rv-foot');
    if (r.work) foot.append(el('span', 'rv-tag', r.work));
    if (r.kind === 'user') foot.append(el('span', 'rv-tag', 'App user'));
    if (/^https?:\/\//.test(r.website)) {
      const a = el('a', '', 'Visit their website →');
      a.href = r.website;
      a.target = '_blank';
      a.rel = 'noopener nofollow';
      foot.append(a);
    }
    if (foot.children.length) c.append(foot);
    return c;
  }

  fetch('/api/reviews').then((r) => r.json()).then((d) => {
    if (!d.ok || !d.reviews.length) return;
    const cards = d.reviews.map(card);
    const grid = section.querySelector('.rv-grid');
    grid.dataset.count = cards.length > 2 ? 'many' : cards.length;
    cards.slice(FIRST).forEach((c) => { c.hidden = true; });
    grid.append(...cards);
    const more = section.querySelector('.rv-more');
    more.hidden = cards.length <= FIRST;
    more.onclick = () => { cards.forEach((c) => { c.hidden = false; }); more.hidden = true; };
    /* our own app's users are not clients, so do not call them that */
    if (d.reviews.some((r) => r.kind === 'user')) section.querySelector('.highlight').textContent = 'Customers Say';
    section.hidden = false;
  }).catch(() => {});
})();
