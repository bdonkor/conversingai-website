/* Plays the shop-at-night scene in "Two Things We Do".
   One clock drives everything, so pausing, leaving the viewport and jumping
   to the end are all the same operation: stop, hold or finish the clock. */
(function () {
  'use strict';
  var root = document.getElementById('duo');
  if (!root || !window.IntersectionObserver) return;
  var stage = root.querySelector('.duo-stage');
  var $ = function (s) { return root.querySelector(s); };
  var tabs = [].slice.call(root.querySelectorAll('.duo-tab'));
  var ctl = $('.duo-ctl'), clock = $('.duo-clock'), line = $('.duo-line'), url = $('.duo-url span');
  var phoneTime = $('.duo-screen time'), phoneSay = $('.duo-screen small'), phone = $('.duo-phone');
  var field = $('.duo-field'), send = $('.duo-send'), cursor = $('.duo-cursor');
  var path = $('.duo-wire path'), packet = $('.duo-wire circle');
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var STATES = ['is-day', 'is-search', 'is-built', 'has-agent', 'is-chat', 'is-form', 'is-sent', 'is-lit'];
  var ORDER = ['web', 'agent', 'both'];
  var Q = 'My AC stopped cooling. Can someone come tomorrow?';

  function on() { [].forEach.call(arguments, function (c) { stage.classList.add(c); }); }
  function off(c) { stage.classList.remove(c); }
  function say(t, s) { clock.textContent = t; line.textContent = s; if (/PM/.test(t)) phoneTime.textContent = t.replace(' PM', ''); }
  function msg(k, v) { root.querySelector('[data-m="' + k + '"]').hidden = !v; }
  function lit(k) { var li = root.querySelector('[data-b="' + k + '"]'); if (li) li.classList.add('lit'); }
  function type(el, text) { return function (p) { el.textContent = text.slice(0, Math.round(text.length * p)); }; }
  /* screen pixels per scene pixel: below 1 where the CSS zooms the scene down */
  function unit(s) { return s.width / parseFloat(getComputedStyle(stage).width) || 1; }
  function point(sel, dx, dy) {
    var s = stage.getBoundingClientRect(), r = $(sel).getBoundingClientRect(), k = unit(s);
    cursor.style.transform = 'translate(' + (r.left - s.left + r.width * dx) / k + 'px,' + (r.top - s.top + r.height * dy) / k + 'px)';
  }
  function wire() {
    var s = stage.getBoundingClientRect(), b = $('.duo-browser').getBoundingClientRect(), p = phone.getBoundingClientRect(), k = unit(s), x1, y1, x2, y2;
    if (p.top > b.bottom - 5) {
      x1 = b.left - s.left + b.width * 0.32; y1 = b.bottom - s.top; x2 = x1; y2 = p.top - s.top;
      x1 /= k; y1 /= k; x2 /= k; y2 /= k;
      path.setAttribute('d', 'M' + x1 + ' ' + y1 + 'L' + x2 + ' ' + y2);
    } else {
      x1 = b.right - s.left; y1 = b.top - s.top + b.height * 0.72; x2 = p.left - s.left; y2 = p.top - s.top + p.height * 0.42;
      x1 /= k; y1 /= k; x2 /= k; y2 /= k;
      var m = (x1 + x2) / 2;
      path.setAttribute('d', 'M' + x1 + ' ' + y1 + 'C' + m + ' ' + y1 + ' ' + m + ' ' + y2 + ' ' + x2 + ' ' + y2);
    }
  }
  function fly(p) {
    var at = path.getPointAtLength(path.getTotalLength() * p);
    packet.setAttribute('cx', at.x); packet.setAttribute('cy', at.y);
    packet.style.opacity = p > 0 && p < 1 ? 1 : 0;
  }
  function night(p) { /* 11:49 PM to 7:00 AM on both clocks */
    var m = Math.round(1429 + 431 * p) % 1440, h = Math.floor(m / 60), h12 = h % 12 || 12, mm = ('0' + m % 60).slice(-2);
    clock.textContent = h12 + ':' + mm + (h >= 12 ? ' PM' : ' AM');
    phoneTime.textContent = h12 + ':' + mm;
  }
  function buzz() { on('is-lit'); phone.classList.remove('is-buzz'); void phone.offsetWidth; phone.classList.add('is-buzz'); }

  /* [start, fn] fires once; [start, end, fn] receives progress 0..1 */
  function arrive(t, site) {
    return [
      [t, function () { on('is-search'); say('11:47 PM', 'You are closed. Someone nearby has an AC that just stopped.'); }],
      [t + 500, t + 2300, type(url, 'ac repair near me')],
      [t + 3000, function () { off('is-search'); on('is-built'); url.textContent = 'Adom Cooling'; lit('w3'); say('11:47 PM', site); }],
      [t + 4300, function () { lit('w2'); }]
    ];
  }
  function chat(t) {
    return [
      [t, function () { on('has-agent'); cursor.classList.remove('is-gone'); point('.duo-launch', 0.45, 0.4); }],
      [t + 1200, function () { on('is-chat'); }],
      [t + 1700, function () { say('11:48 PM', 'They ask. Your agent answers straight away, with your prices.'); point('.duo-chat', 0.05, 0.93); msg('c1', 1); }],
      [t + 2500, function () { msg('dots', 1); }],
      [t + 3700, function () { msg('dots', 0); msg('a1', 1); lit('a1'); }],
      [t + 5900, function () { msg('c2', 1); }],
      [t + 6600, function () { msg('dots', 1); }],
      [t + 7600, function () { msg('dots', 0); msg('a2', 1); lit('w1'); lit('a3'); }],
      [t + 9000, function () { cursor.classList.add('is-gone'); say('11:49 PM', 'The enquiry goes to your phone. You are still asleep.'); }],
      [t + 9000, t + 10200, fly],
      [t + 10200, function () { buzz(); lit('a2'); }]
    ];
  }
  function morning(t, text, answered) {
    return [
      [t, function () { on('is-day'); }],
      [t, t + 1900, night],
      [t + 1900, function () { say('7:00 AM', text); phoneSay.textContent = 'Good morning, Efua'; lit('w4'); lit('a4'); if (answered) msg('o1', 1); }],
      [t + 5200, function () {}]
    ];
  }
  var PLAY = {
    web: [].concat(arrive(0, 'Your new site comes up, and it loads fast.'), [
      [5200, function () { cursor.classList.remove('is-gone'); point('.pg-hero span', 0.5, 0.5); }],
      [6500, function () { on('is-form'); say('11:48 PM', 'They like it, and they have a question.'); }],
      [7100, function () { point('.duo-field', 0.6, 0.55); }],
      [7400, 9400, type(field, Q)],
      [9700, function () { point('.duo-send', 0.5, 0.4); }],
      [10900, function () { on('is-sent'); send.textContent = 'Sent'; lit('w1'); say('11:49 PM', 'The question reaches you. Nobody is awake to answer it.'); }],
      [11000, 12200, fly],
      [12200, function () { buzz(); cursor.classList.add('is-gone'); }]
    ], morning(14400, 'You open to a real enquiry. They waited all night for a reply.')),
    agent: [].concat([
      [0, function () { on('is-built'); url.textContent = 'Adom Cooling'; say('11:47 PM', 'You are closed. A customer lands on the site you already have.'); }]
    ], chat(2200), morning(14200, 'They were answered hours ago. You open, and just confirm.', true)),
    both: [].concat(arrive(0, 'Your new site comes up fast, with your agent on it.'), chat(5000),
      morning(17000, 'Found, answered and waiting for your yes. That is both, working together.', true))
  };

  var mode = 'both', now = 0, last = 0, fired = [], playing = false, visible = false, held = false, touring = true, raf = 0;

  function button(s) {
    ctl.dataset.s = s;
    ctl.setAttribute('aria-label', { pause: 'Pause the animation', play: 'Play the animation', replay: 'Play the animation again' }[s]);
  }
  function rewind(m) {
    mode = m; now = 0; fired = [];
    stage.classList.add('is-rewind');
    root.dataset.mode = m;
    STATES.forEach(off);
    ['c1', 'a1', 'c2', 'a2', 'o1', 'dots'].forEach(function (k) { msg(k, 0); });
    [].forEach.call(root.querySelectorAll('.lit'), function (e) { e.classList.remove('lit'); });
    url.textContent = ''; field.textContent = ''; send.textContent = 'Send';
    phoneTime.textContent = '11:47'; phoneSay.textContent = 'Do not disturb';
    phone.classList.remove('is-buzz'); packet.style.opacity = 0;
    cursor.classList.add('is-gone'); cursor.style.transform = 'translate(20px,' + (stage.offsetHeight * 0.6) + 'px)';
    tabs.forEach(function (t) {
      t.setAttribute('aria-pressed', String(t.dataset.go === m));
      t.querySelector('i').style.transform = 'scaleX(0)';
    });
    void stage.offsetWidth;
    stage.classList.remove('is-rewind');
    wire();
  }
  function draw() {
    var end = 0;
    PLAY[mode].forEach(function (k, i) {
      var tween = k.length === 3, to = tween ? k[1] : k[0];
      end = Math.max(end, to);
      if (fired[i] || now < k[0]) return;
      if (tween) k[2](Math.min(1, (now - k[0]) / (k[1] - k[0]))); else k[1]();
      if (now >= to) fired[i] = 1;
    });
    tabs[ORDER.indexOf(mode)].querySelector('i').style.transform = 'scaleX(' + Math.min(1, now / end) + ')';
    return now >= end;
  }
  function tick(ts) {
    raf = 0;
    if (!playing) return;
    now += Math.min(80, ts - (last || ts)); last = ts;
    if (draw()) {
      var next = ORDER[ORDER.indexOf(mode) + 1];
      if (touring && next) rewind(next);
      else { playing = false; button('replay'); return; }
    }
    raf = requestAnimationFrame(tick);
  }
  function sync() {
    var finished = ctl.dataset.s === 'replay';
    playing = visible && !held && !finished && !document.hidden;
    stage.classList.toggle('is-paused', !playing && !finished);
    if (!finished) button(held ? 'play' : 'pause');
    last = 0;
    if (playing && !raf) raf = requestAnimationFrame(tick);
  }
  function start(m) { held = false; button('pause'); rewind(m); sync(); }
  function finish(m) { rewind(m); now = 1e9; draw(); }

  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      touring = false;
      if (still) finish(t.dataset.go); else start(t.dataset.go);
    });
  });
  if (still) { finish('both'); window.addEventListener('resize', wire); return; }

  root.classList.add('is-live');
  ctl.addEventListener('click', function () {
    if (ctl.dataset.s === 'replay') return start(mode);
    held = !held; sync();
  });
  window.addEventListener('resize', wire);
  document.addEventListener('visibilitychange', sync);
  button('pause');
  rewind('web');
  new IntersectionObserver(function (e) { visible = e[e.length - 1].isIntersecting; sync(); }, { threshold: 0.35 }).observe(stage);
})();
