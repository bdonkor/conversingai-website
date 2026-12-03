/* Marketing Video Production landing page.
 * - Panoramic reel wall: cards line the inside of a cylinder and turn slowly
 *   around the viewer. Drag or swipe to spin it.
 * - Pilot film opens from its card into a lightbox (FLIP animation).
 * - Scroll reveals, scroll-lit statement and the trust curve.
 * No dependencies.
 */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------ header shadow */
  var nav = document.querySelector('.mv-nav');
  function onScrollNav() { if (nav) nav.classList.toggle('scrolled', window.scrollY > 8); }
  window.addEventListener('scroll', onScrollNav, { passive: true });
  onScrollNav();

  /* ------------------------------------------------ reveals */
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    });
  }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 }) : null;
  document.querySelectorAll('.rv, .rv-scale, .curve').forEach(function (el) {
    if (io && !reduce) io.observe(el); else el.classList.add('in');
  });

  /* ------------------------------------------------ scroll-lit statement */
  var stmt = document.querySelector('.statement');
  if (stmt) {
    // wrap words, keeping any <b> emphasis
    var html = '';
    stmt.childNodes.forEach(function (n) {
      var isB = n.nodeName === 'B';
      var text = n.textContent;
      text.split(/(\s+)/).forEach(function (t) {
        if (!t) return;
        if (/^\s+$/.test(t)) { html += ' '; return; }
        html += '<span class="w' + (isB ? ' b' : '') + '">' + t + '</span>';
      });
    });
    stmt.innerHTML = html;
    var words = stmt.querySelectorAll('.w');
    var lightWords = function () {
      var r = stmt.getBoundingClientRect();
      var vh = window.innerHeight;
      var p = (vh * 0.85 - r.top) / (r.height + vh * 0.35);
      p = Math.max(0, Math.min(1, p));
      var n = Math.round(p * words.length);
      words.forEach(function (w, i) { w.classList.toggle('lit', i < n); });
    };
    if (reduce) words.forEach(function (w) { w.classList.add('lit'); });
    else { window.addEventListener('scroll', lightWords, { passive: true }); lightWords(); }
  }

  /* ------------------------------------------------ reel wall */
  var wall = document.querySelector('.wall');
  if (wall) {
    var ring = wall.querySelector('.wall-ring');
    var cards = Array.prototype.slice.call(ring.querySelectorAll('.reel'));
    var N = cards.length;
    var step = 360 / N;
    var rot = 0, vel = 0, dragging = false, lastX = 0, lastT = 0, visible = true;
    var autoSpeed = reduce ? 0 : 3.2; // degrees per second
    var P, R, maxA, fadeA;

    var heroPilot = wall.querySelector('.pilot');
    function measure() {
      var w = window.innerWidth;
      var H = wall.clientHeight;
      var mobile = w <= 720;
      var cardH = Math.max(210, Math.min(mobile ? 266 : 412, H * (mobile ? 0.6 : 0.64)));
      var pilotH = Math.min(H * (mobile ? 0.8 : 0.86), mobile ? 360 : 540);
      wall.style.setProperty('--card-h', cardH.toFixed(0) + 'px');
      wall.style.setProperty('--card-w', (cardH * 0.5625).toFixed(0) + 'px');
      wall.style.setProperty('--s', (cardH * 0.5625 / 360).toFixed(4));
      if (heroPilot) heroPilot.style.setProperty('--pw', (pilotH * 0.5625).toFixed(0) + 'px');
      var k = cardH / (mobile ? 266 : 412);
      if (mobile) { P = 560; R = 640 * k; maxA = 58; fadeA = 34; }
      else { P = 900; R = 1080 * k; maxA = 56; fadeA = 34; }
      wall.style.perspective = P + 'px';
    }
    measure();
    window.addEventListener('resize', measure);

    function layout() {
      for (var i = 0; i < N; i++) {
        var a = i * step + rot;
        a = ((a + 180) % 360 + 360) % 360 - 180;
        var abs = Math.abs(a);
        var c = cards[i];
        if (abs > maxA) {
          if (c.style.visibility !== 'hidden') c.style.visibility = 'hidden';
          continue;
        }
        c.style.visibility = 'visible';
        c.style.transform = 'translateZ(' + P + 'px) rotateY(' + a.toFixed(3) + 'deg) translateZ(' + (-R) + 'px)';
        c.style.opacity = abs < fadeA ? 1 : Math.max(0, 1 - (abs - fadeA) / (maxA - fadeA));
        c._a = a;
      }
    }

    var prev = performance.now();
    function frame(now) {
      var dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      if (visible) {
        if (!dragging) {
          vel *= Math.pow(0.04, dt);           // inertia decay
          rot += (autoSpeed + vel) * dt;
        }
        layout();
      }
      requestAnimationFrame(frame);
    }
    layout();
    requestAnimationFrame(frame);

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }, { threshold: 0 }).observe(wall);
    }
    document.addEventListener('visibilitychange', function () { prev = performance.now(); });

    wall.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.pilot')) return;
      dragging = true; lastX = e.clientX; lastT = performance.now(); vel = 0;
      wall.classList.add('dragging');
      wall.setPointerCapture && wall.setPointerCapture(e.pointerId);
    });
    wall.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var now = performance.now();
      var dx = e.clientX - lastX;
      var deg = dx * (window.innerWidth <= 720 ? 0.16 : 0.09);
      rot += deg;
      vel = deg / Math.max(0.008, (now - lastT) / 1000) * 0.6;
      lastX = e.clientX; lastT = now;
    });
    function endDrag() { dragging = false; wall.classList.remove('dragging'); vel = Math.max(-160, Math.min(160, vel)); }
    wall.addEventListener('pointerup', endDrag);
    wall.addEventListener('pointercancel', endDrag);
    wall.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { vel -= 60; } else if (e.key === 'ArrowRight') { vel += 60; }
    });

    // Likes: now and then a reel near the front gets double-tapped
    function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.0', '') + 'K' : String(n); }
    if (!reduce) {
      setInterval(function () {
        if (!visible) return;
        var pool = cards.filter(function (c) { return c.style.visibility !== 'hidden' && c._a !== undefined && Math.abs(c._a) > 12 && Math.abs(c._a) < 30; });
        if (!pool.length) return;
        var c = pool[Math.floor(Math.random() * pool.length)];
        c.classList.remove('burst'); void c.offsetWidth; c.classList.add('burst', 'liked');
        var cnt = c.querySelector('.heart span');
        if (cnt) { var v = +cnt.getAttribute('data-n') + 1; cnt.setAttribute('data-n', v); cnt.textContent = fmt(v); }
      }, 1900);
    }
  }

  /* ------------------------------------------------ pilot lightbox */
  var pv = document.querySelector('.pv');
  if (pv) {
    var frameEl = pv.querySelector('.pv-frame');
    var video = pv.querySelector('video');
    var bg = pv.querySelector('.pv-bg');
    var origin = null, busy = false;
    var EASE = 'cubic-bezier(.22,.8,.2,1)';

    function delta(from) {
      var r = from.getBoundingClientRect();
      var f = frameEl.getBoundingClientRect();
      return {
        t: 'translate(' + (r.left - f.left) + 'px,' + (r.top - f.top) + 'px) scale(' + (r.width / f.width) + ',' + (r.height / f.height) + ')'
      };
    }
    function open(from) {
      if (busy) return;
      origin = from; busy = true;
      pv.hidden = false;
      document.documentElement.style.overflow = 'hidden';
      var d = delta(from);
      from.style.visibility = 'hidden';
      var dur = reduce ? 1 : 760;
      frameEl.animate([{ transform: d.t, borderRadius: '60px' }, { transform: 'none', borderRadius: '30px' }], { duration: dur, easing: EASE });
      bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * 0.7, easing: 'ease-out' });
      pv.classList.add('open');
      try { video.currentTime = 0; } catch (e) {}
      var p = video.play(); if (p && p.catch) p.catch(function () {});
      setTimeout(function () { busy = false; pv.querySelector('.pv-close').focus(); }, dur);
      if (window.gtag) window.gtag('event', 'video_start', { video_title: 'Conversing AI pilot micro-drama' });
    }
    function close() {
      if (busy || pv.hidden) return;
      busy = true;
      video.pause();
      pv.classList.remove('open');
      var dur = reduce ? 1 : 620;
      var target = origin && document.body.contains(origin) ? origin : null;
      if (target) target.style.visibility = '';
      var anim = target
        ? frameEl.animate([{ transform: 'none', borderRadius: '30px' }, { transform: delta(target).t, borderRadius: '60px' }], { duration: dur, easing: EASE })
        : frameEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur });
      if (target) target.style.visibility = 'hidden';
      bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: 'ease-in' });
      anim.onfinish = function () {
        pv.hidden = true; busy = false;
        if (target) { target.style.visibility = ''; target.focus({ preventScroll: true }); }
        document.documentElement.style.overflow = '';
      };
    }
    document.querySelectorAll('[data-play-pilot]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        var src = b.matches('.pilot') ? b : document.querySelector('.hero .pilot');
        open(src);
      });
    });
    pv.querySelector('.pv-close').addEventListener('click', close);
    bg.addEventListener('click', close);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    video.addEventListener('ended', function () { pv.classList.add('ended'); });
  }
})();
