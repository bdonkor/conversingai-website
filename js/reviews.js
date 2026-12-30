/* Approved reviews, newest first: the homepage glides through the latest
   ones as cards (four in view, paused while someone reads), /review shows them all as a plain list.
   The section stays hidden while there is nothing approved in /admin. */
(function () {
  'use strict';
  const section = document.getElementById('reviews');
  if (!section) return;
  const plain = section.dataset.show === 'all';
  const first = plain ? Infinity : 10;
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

  /* The row moves right to left. A second copy follows the first, so the loop has no gap.
     The mouse or keyboard focus pauses it (css); on a touch screen, a tap pauses it to read. */
  function glide(grid, cards, copies) {
    const track = el('div', 'rv-track');
    copies.forEach((c) => {
      c.querySelectorAll('a').forEach((a) => { a.tabIndex = -1; });
      c.classList.add('rv-copy'); c.setAttribute('aria-hidden', 'true'); });
    track.append(...cards, ...copies);
    track.style.setProperty('--time', cards.length * 7 + 's');
    grid.classList.add('rv-glide');
    grid.append(track);
    let t;
    grid.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      clearTimeout(t);
      grid.classList.add('rv-hold');
      t = setTimeout(() => grid.classList.remove('rv-hold'), 6000);
    });
    grid.addEventListener('focusout', () => { grid.scrollLeft = 0; });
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
      if (c.classList.contains('rv-copy')) b.tabIndex = -1;
      p.after(b);
    });
  }

  /* The score in the homepage hero. Rounded down, so it never looks better than it is. */
  const score = document.getElementById('hero-score');
  function showScore(d) {
    if (!score) return;
    if (!d.average) { score.hidden = true; return; }
    const n = (Math.floor(d.average * 10 + 1e-6) / 10).toFixed(1);
    score.querySelector('.score-num').textContent = n;
    score.querySelector('.score-stars').setAttribute('aria-label', `${n} out of 5 stars`);
    score.querySelector('.score-on').style.width = n * 20 + '%';
    score.querySelector('.score-from').textContent = `from ${d.total} review${d.total === 1 ? '' : 's'}.`;
    score.classList.add('ready');
  }

  fetch('/api/reviews').then((r) => r.json()).then((d) => {
    showScore(d);
    if (!d.ok || !d.reviews.length) return;
    const cards = d.reviews.map(plain ? row : card);
    const grid = section.querySelector('.rv-grid, .rv-list');
    grid.dataset.count = cards.length;
    const shown = cards.slice(0, first);
    if (!plain && shown.length > 3) glide(grid, shown, d.reviews.slice(0, first).map(card));
    else grid.append(...shown);
    const more = section.querySelector('.rv-more');
    if (more) more.hidden = cards.length <= 4;      // links to the full list on /review
    /* our own app's users are not clients, so do not call them that */
    if (d.reviews.some((r) => r.kind === 'user')) section.querySelector('.highlight').textContent = 'Customers Say';
    section.hidden = false;
    const jump = document.getElementById('see-reviews');
    if (jump) jump.hidden = false;
    /* the list was hidden when the page opened, so go to it now */
    if (plain && location.hash === '#reviews') section.scrollIntoView();
    const all = [...grid.querySelectorAll('.rv-card')];
    trim(all);
    if (document.fonts) document.fonts.ready.then(() => trim(all));
  }).catch(() => { if (score && !score.classList.contains('ready')) score.hidden = true; });
})();
