/* New-year strip on the blog pages, linking to the professional goals guide.
   Loaded as the first thing in <main> so nothing jumps. Stays closed once
   dismissed and stops showing after January 31, 2027. */
(function () {
  'use strict';
  var KEY = 'goalStripClosed';
  if (Date.now() >= new Date(2027, 1, 1).getTime()) return;
  try { if (localStorage.getItem(KEY)) return; } catch (e) { /* storage blocked: just show it */ }

  var css = document.createElement('style');
  css.textContent =
    '.goal-strip{display:flex;align-items:center;justify-content:center;gap:.75rem;padding:.5rem .75rem .5rem 1.25rem;background:#0f1c3f;color:#fff;font-size:.95rem;line-height:1.45}' +
    '.goal-strip p{margin:0;color:#fff}' +
    '.goal-strip a{color:#ffd05c;font-weight:700;text-decoration:underline;text-underline-offset:3px;white-space:nowrap}' +
    '.goal-strip button{flex:none;width:2.75rem;height:2.75rem;border:0;border-radius:.6rem;background:none;color:#fff;font-size:1.5rem;line-height:1;cursor:pointer}' +
    '.goal-strip button:hover{background:rgba(255,255,255,.14)}' +
    '.goal-strip :focus-visible{outline:2px solid #ffd05c;outline-offset:2px}';
  document.head.appendChild(css);

  var strip = document.createElement('aside');
  strip.className = 'goal-strip';
  strip.setAttribute('aria-label', 'New year guide');
  strip.innerHTML = '<p><strong>Setting goals for the new year?</strong> Here\u2019s a simple weekly system to keep them on track. ' +
    '<a href="blog-post-professional-goals-goalsontrack">Read the guide \u2192</a></p>' +
    '<button type="button" aria-label="Close">\u00d7</button>';
  strip.querySelector('button').addEventListener('click', function () {
    strip.remove();
    try { localStorage.setItem(KEY, '1'); } catch (e) { /* closed for this page only */ }
  });
  document.currentScript.parentNode.insertBefore(strip, document.currentScript);
})();
