/* /client-reviews/guide?c=<client>#<website type>: one tab at a time, with the client's own code */
(function () {
  'use strict';
  const tabs = [...document.querySelectorAll('.tabs a')], ways = [...document.querySelectorAll('.way')];
  const client = new URLSearchParams(location.search).get('c') || '', own = /^[a-z0-9-]{1,80}$/.test(client);

  function open(id) {
    if (!ways.some((w) => w.id === id)) id = ways[0].id;
    ways.forEach((w) => { w.hidden = w.id !== id; });
    tabs.forEach((t) => { if (t.hash === '#' + id) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current'); });
  }
  tabs.forEach((t) => { t.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();                          // no jump down the page
    history.pushState(null, '', t.hash);
    open(t.hash.slice(1));
  }; });
  addEventListener('popstate', () => open(location.hash.slice(1)));
  open(location.hash.slice(1));

  if (!own) return;                              // the example code stays, without copy buttons
  document.getElementById('sample').hidden = true;
  const toast = document.getElementById('toast');
  let t;
  document.querySelectorAll('.code').forEach((box) => {
    box.textContent = box.textContent.replaceAll('https://conversingai.com', location.origin).replaceAll('YOUR-LINK', client);
    const b = box.nextElementSibling;
    b.hidden = false;
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(box.textContent); toast.textContent = 'Copied. Now paste it on your website.'; } catch {
        getSelection().selectAllChildren(box);
        toast.textContent = 'The code is selected. Copy it now.';
      }
      toast.classList.add('show');
      clearTimeout(t);
      t = setTimeout(() => toast.classList.remove('show'), 3500);
    };
  });
})();
