/* Homepage use-case chats, played like a real conversation.
 *
 * The visitor's message pops in, a typing indicator shows, then the agent's
 * reply types out character by character, then the visitor answers. It plays
 * when the section first scrolls into view and again whenever a tab makes a
 * different panel active. The tab switching itself stays in home.js: this
 * only watches for the panel that carries .is-active.
 *
 * When a chat finishes, the next tab opens by itself and its chat plays, round
 * and round. It holds while the section is off screen, while the browser tab is
 * hidden, or while the pointer rests on the chat, a tab or the link, carries on
 * when the pointer leaves, and stops for good once the visitor picks a tab.
 *
 * The full text stays in the HTML, so search engines and anyone without
 * JavaScript, or with reduced motion turned on, simply see the whole chat. */
(function () {
  'use strict';

  var root = document.getElementById('uc-panels');
  if (!root) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var panels = Array.prototype.slice.call(root.querySelectorAll('.uc-panel'));
  panels.forEach(function (p) {
    p.querySelectorAll('.chat p').forEach(function (b) { b.setAttribute('data-full', b.textContent); });
  });

  var run = 0;          // bumps on every replay, so an old sequence stops itself
  var seen = false;     // nothing plays until the section is on screen

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function typingIndicator() {
    var t = document.createElement('p');
    t.className = 'uc-typing';
    t.setAttribute('aria-hidden', 'true');
    t.innerHTML = '<span></span><span></span><span></span>';
    return t;
  }

  async function play(panel) {
    var id = ++run;
    var chat = panel.querySelector('.chat');
    if (!chat) return;
    var bubbles = Array.prototype.slice.call(chat.querySelectorAll('p[data-full]'));
    chat.querySelectorAll('.uc-typing').forEach(function (t) { t.remove(); });
    chat.classList.add('is-playing');
    bubbles.forEach(function (b) {
      b.classList.remove('uc-show', 'uc-typed');
      b.textContent = b.getAttribute('data-full');
    });

    for (var i = 0; i < bubbles.length; i++) {
      var b = bubbles[i];
      var full = b.getAttribute('data-full');

      if (b.classList.contains('chat-out')) {
        // the agent "thinks", then types its answer
        var dots = typingIndicator();
        chat.insertBefore(dots, b);
        await wait(1000);
        if (id !== run) return;
        dots.remove();

        b.textContent = '';
        b.classList.add('uc-show', 'uc-typed');
        for (var c = 1; c <= full.length; c++) {
          b.textContent = full.slice(0, c);
          var ch = full.charAt(c - 1);
          await wait(/[.,?!]/.test(ch) ? 140 : 18 + Math.random() * 22);
          if (id !== run) return;
        }
        b.classList.remove('uc-typed');
        await wait(500);
      } else {
        // the visitor's message just arrives
        await wait(i === 0 ? 250 : 650);
        if (id !== run) return;
        b.classList.add('uc-show');
        await wait(350);
      }
      if (id !== run) return;
    }
    next(id);
  }

  /* ---------------------------------------------- move on to the next tab */
  var READ_MS = 3500;   // time to read the finished chat before moving on
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.uc-tab'));
  var picked = false;   // the visitor chose a tab, so stay on it
  var moving = false;   // true only while this script does the clicking

  tabs.forEach(function (t) {
    t.addEventListener('click', function () { if (!moving) picked = true; });
  });

  // phones keep "hover" on after a tap, so only a real pointer counts
  var mouse = !!(window.matchMedia && window.matchMedia('(hover: hover)').matches);

  function busy() {
    if (document.hidden) return true;
    var r = root.getBoundingClientRect();
    var shown = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    if (shown < Math.min(r.height, window.innerHeight) * 0.35) return true;
    if (mouse && root.matches(':hover')) return true;   // someone is reading
    return !!document.querySelector('.uc-tab:hover, .uc-tab:focus-visible, .uc-link:hover, .uc-link:focus-visible');
  }

  async function next(id) {
    if (tabs.length < 2) return;
    await wait(READ_MS);
    while (id === run && !picked && busy()) {
      while (id === run && !picked && busy()) await wait(200);
      await wait(1000);   // a short breath after the pointer leaves
    }
    if (id !== run || picked) return;
    var i = tabs.findIndex(function (t) { return t.classList.contains('is-active'); });
    moving = true;
    tabs[(i + 1) % tabs.length].click();
    moving = false;
  }

  /* Give every chat the room its longest version needs, so the card keeps one
   * height and the page below does not jump as tabs change by themselves. */
  function evenHeights() {
    var sizes = panels.map(function (p) {
      var c = p.cloneNode(true);
      var chat = c.querySelector('.chat');
      c.classList.add('is-active');
      c.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;box-sizing:border-box;width:' + root.offsetWidth + 'px';
      chat.classList.remove('is-playing');
      chat.style.minHeight = '';
      chat.querySelectorAll('.uc-typing').forEach(function (t) { t.remove(); });
      chat.querySelectorAll('p[data-full]').forEach(function (b) { b.textContent = b.getAttribute('data-full'); });
      root.appendChild(c);
      var size = { all: c.offsetHeight, chat: chat.offsetHeight };
      c.remove();
      return size;
    });
    var tallest = Math.max.apply(null, sizes.map(function (z) { return z.all; }));
    panels.forEach(function (p, i) {
      p.querySelector('.chat').style.minHeight = (sizes[i].chat + tallest - sizes[i].all) + 'px';
    });
  }
  var width = 0;
  function onSize() {
    if (root.offsetWidth === width) return;
    width = root.offsetWidth;
    evenHeights();
  }
  /* Measuring lays the whole page out, so it waits until the section is
   * getting close instead of slowing down the first view. */
  function startSizing() {
    onSize();
    window.addEventListener('resize', onSize);
    if (document.readyState !== 'complete') window.addEventListener('load', evenHeights);
  }
  if ('IntersectionObserver' in window) {
    var near = new IntersectionObserver(function (entries) {
      if (!entries.some(function (e) { return e.isIntersecting; })) return;
      near.disconnect();
      startSizing();
    }, { rootMargin: '900px 0px' });
    near.observe(root);
  } else {
    startSizing();
  }

  function active() { return root.querySelector('.uc-panel.is-active'); }

  // replay whenever another panel becomes the active one
  var current = active();
  new MutationObserver(function () {
    var a = active();
    if (a && a !== current) {
      current = a;
      if (seen) play(a);
    }
  }).observe(root, { subtree: true, attributes: true, attributeFilter: ['class'] });

  // first play when the section comes into view
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) {
        seen = true;
        io.disconnect();
        if (active()) play(active());
      }
    }, { threshold: 0.35 });
    io.observe(root);
  } else {
    seen = true;
  }
})();
