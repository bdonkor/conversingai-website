/* Customer reviews for any website. Paste:
     <div data-client-reviews="https://HOST/r/CLIENT"></div>
     <script src="https://HOST/client-reviews/widget.js" async></script>
   Drawn inside a shadow root, so the website's theme cannot change it and it cannot change the website.
   Sizes are in px because many themes redefine rem. With no reviews yet it shows one card that invites
   the first. On any error, or when the account is closed, it shows nothing. */
(function () {
  'use strict';
  if (window.clientReviewsLoaded) return;      // the code may be on a page twice
  window.clientReviewsLoaded = true;
  const css = `
:host { all: initial; display: block; font-family: inherit; }
.box { container-type: inline-size; font-family: inherit; font-size: 15px; line-height: 1.5; letter-spacing: normal; word-spacing: normal; text-transform: none; text-align: left; }
.row { overflow: hidden; padding: 6px 0 22px; }
.track { display: flex; justify-content: center; gap: 16px; }
.card { --n: 1; position: relative; box-sizing: border-box; display: flex; flex-direction: column; gap: 9px; flex: 0 0 min(100%, 340px); min-width: 0; padding: 18px;
  border: 1px solid color-mix(in srgb, var(--fg) 22%, var(--bg)); border-radius: 18px; background: var(--bg); color: var(--fg); box-shadow: 0 14px 26px -22px rgba(0,0,0,.6); }
@container (max-width: 519px) { .card { flex-basis: min(82cqw, 290px); } }
@container (min-width: 520px) { .card { flex-basis: calc((100cqw - 16px) / 2); } }
@container (min-width: 760px) { .card { flex-basis: calc((100cqw - 32px) / 3); } }
@container (min-width: 1020px) { .card { flex-basis: calc((100cqw - 48px) / 4); } }
.stars { display: flex; gap: 2px; }
.stars svg { width: 21px; height: 21px; fill: #ffc400; stroke: #b87a00; stroke-width: 1.3; stroke-linejoin: round; }
.stars svg.off { fill: none; stroke: currentColor; opacity: .55; }
p { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
p.short { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; line-clamp: 5; overflow: hidden; }
button { align-self: flex-start; margin: -6px 0; padding: 6px 0; border: 0; background: none; color: inherit; font: inherit; font-size: 14px; font-weight: 700; text-decoration: underline; cursor: pointer; }
.who { display: flex; align-items: center; gap: 10px; margin-top: auto; padding-top: 4px; overflow-wrap: anywhere; line-height: 1.35; }
.who img { flex: none; width: 38px; height: 38px; border-radius: 50%; object-fit: cover; }
.who div { min-width: 0; }
.who strong, .who small { display: block; }
.who small { font-size: 13px; }
a { color: inherit; font-size: 14px; font-weight: 700; }
.all { margin: 0; text-align: center; }
.first { align-items: center; gap: 10px; max-width: 420px; margin: 6px auto 22px; padding: 26px 22px; text-align: center; }
.first .stars svg { width: 28px; height: 28px; fill: none; stroke: var(--star); }
.first strong { font-size: 20px; line-height: 1.25; }
.first a { margin-top: 6px; padding: 11px 20px; border-radius: 10px; background: var(--fg); color: var(--bg); font-size: 15px; text-decoration: none; }
:is(a, button):focus-visible { outline: 3px solid #ffc400; outline-offset: 2px; }
.copy { display: none; }
/* more cards than fit: glide right to left, stop while someone reads */
.glide .track { justify-content: flex-start; width: max-content; animation: go var(--time) linear infinite; }
.glide .copy { display: flex; }
.hold .track, .glide:has(:focus-visible) .track { animation-play-state: paused; }
@media (hover: hover) and (pointer: fine) { .glide:hover .track { animation-play-state: paused; } }
@keyframes go { to { transform: translateX(calc(-50% - 8px)); } }
@media (prefers-reduced-motion: reduce) { .glide .track { animation: none; } .glide .copy { display: none; } .glide.row { overflow-x: auto; } }`;
  const star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  function card(r, origin) {
    const c = el('article', 'card');
    const stars = el('div', 'stars');
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', r.rating + ' out of 5 stars');
    stars.innerHTML = star.repeat(5);
    [...stars.children].forEach((s, i) => { if (i >= r.rating) s.classList.add('off'); });
    const who = el('div', 'who'), id = el('div');
    if (r.photo) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = origin + '/api/client-reviews?photo=' + r.id;
      who.append(img);
    }
    id.append(el('strong', '', r.name));
    const line = [r.role, r.business].filter(Boolean).join(', ');
    if (line) id.append(el('small', '', line));
    who.append(id);
    c.append(stars, el('p', 'short', '\u201c' + r.body + '\u201d'), who);
    return c;
  }

  /* Long reviews are cut to five lines, with a button to open them. */
  function trim(root) {
    root.querySelectorAll('.card').forEach((c) => {
      const p = c.querySelector('p.short');
      if (!p || !p.clientHeight || c.querySelector('button') || p.scrollHeight <= p.clientHeight + 2) return;
      const b = el('button', '', 'Read more');
      b.type = 'button';
      b.setAttribute('aria-expanded', 'false');
      if (c.classList.contains('copy')) b.tabIndex = -1;
      b.onclick = () => {
        const short = p.classList.toggle('short');
        b.textContent = short ? 'Read more' : 'Read less';
        b.setAttribute('aria-expanded', String(!short));
      };
      p.after(b);
    });
  }

  /* No reviews yet: ask for the first one, which also shows the owner that the code works. */
  function invite(url) {
    const c = el('div', 'card first'), stars = el('div', 'stars'), a = el('a', '', 'Write a review');
    stars.setAttribute('aria-hidden', 'true');
    stars.innerHTML = star.repeat(5);
    a.href = url.href;
    a.target = '_blank';
    a.rel = 'noopener';
    c.append(stars, el('strong', '', 'Be the first to review us'), el('p', '', 'Tell others about your experience.'), a);
    return c;
  }

  function draw(host, d, url) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const list = d.reviews.slice(0, 10);
    const box = el('div', 'box'), row = el('div', 'row'), track = el('div', 'track');
    box.style.setProperty('--bg', d.color);
    box.style.setProperty('--fg', d.text);
    // Wix and Google Sites put the code alone in a frame, with no font of its own
    if (window !== window.parent && !document.styleSheets.length) box.style.fontFamily = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    const style = el('style', '', css);
    if (!list.length) {
      box.style.setProperty('--star', d.text === '#ffffff' ? '#ffc400' : d.text);   // yellow would vanish on a light card
      box.append(invite(url));
      return root.replaceChildren(style, box);
    }
    list.forEach((r) => track.append(card(r, url.origin)));
    list.forEach((r) => {
      const c = card(r, url.origin);
      c.classList.add('copy');
      c.setAttribute('aria-hidden', 'true');
      track.append(c);
    });
    track.style.setProperty('--time', list.length * 7 + 's');
    row.append(track);
    box.append(row);
    if (d.reviews.length > list.length) {
      const all = el('p', 'all'), a = el('a', '', 'See all reviews');
      a.href = url.href + '#reviews';
      a.target = '_blank';
      a.rel = 'noopener';
      all.append(a);
      box.append(all);
    }
    root.replaceChildren(style, box);

    let t;
    row.addEventListener('pointerdown', (e) => {            // a tap holds the row so it can be read
      if (e.pointerType === 'mouse') return;
      clearTimeout(t);
      row.classList.add('hold');
      t = setTimeout(() => row.classList.remove('hold'), 6000);
    });
    row.addEventListener('focusout', () => { row.scrollLeft = 0; });
    const fit = () => {
      const w = box.clientWidth;
      if (!w) return;                                       // inside a closed tab or menu for now
      row.classList.toggle('glide', list.length * (track.firstChild.offsetWidth + 16) - 16 > w + 1);
      trim(root);
    };
    new ResizeObserver(fit).observe(box);
    if (document.fonts) document.fonts.ready.then(fit);
  }

  /* Sites made with React or Next.js change pages without reloading, so keep watching for the
     element to appear. Nothing is written on the element itself, which would upset those tools. */
  const drawn = new WeakMap();
  function look() {
    document.querySelectorAll('[data-client-reviews]').forEach((host) => {
      const address = host.dataset.clientReviews;
      if (drawn.get(host) === address) return;
      drawn.set(host, address);
      if (host.shadowRoot) host.shadowRoot.replaceChildren();
      let url;
      try { url = new URL(address); } catch { return; }
      fetch(url.origin + '/api/client-reviews?c=' + encodeURIComponent(url.pathname.split('/').pop()))
        .then((r) => r.json())
        .then((d) => { if (d.ok && drawn.get(host) === address) draw(host, d, url); })
        .catch(() => {});
    });
  }
  let waiting;
  new MutationObserver(() => {
    if (waiting) return;
    waiting = setTimeout(() => { waiting = 0; look(); }, 50);
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-client-reviews'] });
  look();
})();
