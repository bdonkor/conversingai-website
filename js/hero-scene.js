/* Homepage hero illustration: five short steps, played in a loop.
 *
 * The HTML already shows the finished picture, so it is complete without
 * JavaScript or with reduced motion turned on. This only rewinds it and
 * plays it: each step adds a class (s1 to s5) and hero-scene.css does the
 * moving. It holds while the hero is off screen or the tab is hidden. */
(function () {
  'use strict';

  var scene = document.getElementById('hero-scene');
  if (!scene) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var title = document.getElementById('hs-title');
  var text = document.getElementById('hs-text');
  var pause = document.getElementById('hs-pause');

  var steps = [
    [4200, 'We build your website.', 'Designed around your business, one piece at a time.'],
    [4400, 'We train your AI agent.', 'It learns your prices, services and common questions.'],
    [3000, 'A customer asks at 11:47 PM.', 'You are asleep. Your website is not.'],
    [3800, 'Your agent answers at once.', 'In your words, from what you taught it.'],
    [5200, 'The order is saved for you.', 'You wake up to a customer, not a missed message.']
  ];
  var step = -1;      // the step showing now
  var left = 0;       // milliseconds until the next one
  var paused = false;
  var onScreen = true;

  function show(i) {
    step = i;
    left = steps[i][0];
    for (var n = 1; n <= steps.length; n++) scene.classList.toggle('s' + n, n <= i + 1);
    title.textContent = steps[i][1];
    text.textContent = steps[i][2];
  }

  function restart() {
    for (var n = 1; n <= steps.length; n++) scene.classList.remove('s' + n);
    step = -1;
    left = 500;       // let the old picture clear first
  }

  function setPaused(on) {
    paused = on;
    scene.classList.toggle('is-paused', on);
    pause.setAttribute('aria-label', on ? 'Play the animation' : 'Pause the animation');
  }

  var TICK = 100;
  setInterval(function () {
    if (paused || !onScreen || document.hidden) return;
    left -= TICK;
    if (left > 0) return;
    if (step === steps.length - 1) restart(); else show(step + 1);
  }, TICK);

  pause.addEventListener('click', function () { setPaused(!paused); });
  document.getElementById('hs-replay').addEventListener('click', function () {
    setPaused(false);
    restart();
  });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      onScreen = entries[entries.length - 1].isIntersecting;
      scene.classList.toggle('is-away', !onScreen);
    }, { threshold: 0.15 }).observe(scene);
  }

  scene.querySelector('.hs-controls').hidden = false;
  scene.classList.add('is-live');
  restart();
})();
