/* /client-reviews/emails: the stop link in the tips. Server: api/client-reviews-emails.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search);
  let off = false;
  $('go').onclick = async () => {
    $('go').disabled = true;
    $('error').hidden = true;
    let d;
    try {
      d = await (await fetch(`/api/client-reviews-emails?${new URLSearchParams({ c: q.get('c') || '', k: q.get('k') || '', ...(off && { on: 1 }) })}`, { method: 'POST' })).json();
    } catch { d = { ok: false }; }
    $('go').disabled = false;
    if (!d.ok) {
      $('error').textContent = d.error === 'not_found' ? 'This link does not work. Open it again from the email.' : 'That did not work. Please try again in a moment.';
      $('error').hidden = false;
      return;
    }
    off = !off;
    $('title').textContent = off ? 'The tips are stopped' : 'The tips are on again';
    $('text').textContent = off ? 'We will not send you any more. Your account works as before.' : 'You will get the next one when it is due.';
    $('go').textContent = off ? 'Turn them back on' : 'Stop the tips';
  };
})();
