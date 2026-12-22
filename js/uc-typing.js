/* Homepage use-case chats, played like a real conversation.
 *
 * The visitor's message pops in, a typing indicator shows, then the agent's
 * reply types out character by character, then the visitor answers. It plays
 * when the section first scrolls into view and again whenever a tab makes a
 * different panel active. The tab switching itself stays in home.js: this
 * only watches for the panel that carries .is-active.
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
