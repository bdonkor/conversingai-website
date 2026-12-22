/* Conversing AI — Lexis chat widget.
 *
 * Opens from the floating "Chat with Lexis" launcher, or from any page
 * element carrying data-opens-demo (the attribute name predates Lexis).
 *
 * Talks to /api/chat, which holds the API key server-side and streams the
 * reply over Server-Sent Events.
 *
 * The agent speaks first. Per the prompt it opens with "Would you like to see
 * a quick demo?"
 * the moment it opens, so opening posts a hidden opener turn and renders only
 * the agent's reply.
 */
(function () {
  'use strict';

  var ENDPOINT = '/api/chat';
  var STORAGE_KEY = 'cai_demo_v1';
  var MAX_STORED = 30;
  var OPENER = '[The visitor has just opened the chat with Lexis.]';

  var state = { open: false, busy: false, built: false, messages: [] };
  var el = {};

  /* ------------------------------------------------------------- helpers */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function format(text) {
    var out = esc(text);
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|\s)(\/[a-z0-9\-\/]+)/g, '$1<a href="$2">$2</a>');
    out = out.replace(/\b((?:https?:\/\/|www\.)[^\s<]+)/g, function (m) {
      var href = m.indexOf('http') === 0 ? m : 'https://' + m;
      return '<a href="' + href + '" target="_blank" rel="noopener">' + esc(m) + '</a>';
    });
    return out.replace(/\n/g, '<br>');
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.messages.slice(-MAX_STORED)));
    } catch (e) {}
  }

  function restore() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      state.messages = raw ? (JSON.parse(raw) || []) : [];
    } catch (e) { state.messages = []; }
  }

  function scrollDown() { if (el.log) el.log.scrollTop = el.log.scrollHeight; }

  function track(name, params) {
    if (typeof window.caiTrack === 'function') window.caiTrack(name, params || {});
  }

  /** What actually goes to the API: role + content only. */
  function wireFormat() {
    return state.messages.map(function (m) {
      return { role: m.role, content: m.content };
    });
  }


  /* ------------------------------------------------- inline contact form
   * Rendered when the agent calls show_contact_form. Posts to the same
   * Web3Forms endpoint the site's other forms use, so enquiries land in the
   * same inbox rather than a new place nobody checks. */
  var FORM_KEY = 'a85ff556-2a00-4660-87fd-89e12fb5d3b4';
  var formShown = false;

  function showContactForm() {
    if (formShown) return;
    formShown = true;

    var wrap = document.createElement('div');
    wrap.className = 'cw-form-card';
    wrap.innerHTML =
      '<p class="cw-form-title">Send your details to the team</p>' +
      '<p class="cw-form-sub">A person replies, usually within one working day.</p>' +
      '<form class="cw-cf">' +
        '<input class="cw-cf-in" name="name" placeholder="Your name" autocomplete="name" required>' +
        '<input class="cw-cf-in" name="email" type="email" placeholder="Email" autocomplete="email" required>' +
        '<input class="cw-cf-in" name="phone" placeholder="WhatsApp number" autocomplete="tel">' +
        '<textarea class="cw-cf-in" name="message" rows="2" placeholder="What do you need?"></textarea>' +
        '<button type="submit" class="cw-cf-send">Send to the team</button>' +
        '<p class="cw-cf-note" hidden></p>' +
      '</form>';

    el.log.appendChild(wrap);
    syncQuote();
    scrollDown();

    var f = wrap.querySelector('.cw-cf');
    var note = wrap.querySelector('.cw-cf-note');
    var btn = wrap.querySelector('.cw-cf-send');

    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = f.name.value.trim();
      var email = f.email.value.trim();
      if (!name || !email) { return; }

      btn.disabled = true;
      btn.textContent = 'Sending…';

      var data = new FormData();
      data.append('access_key', FORM_KEY);
      data.append('from_name', 'Conversing AI — Lexis chat enquiry');
      data.append('subject', 'Lexis chat enquiry: ' + name);
      data.append('Name', name);
      data.append('email', email);
      data.append('WhatsApp', f.phone.value.trim() || '—');
      data.append('Message', f.message.value.trim() || '—');
      data.append('Source', 'Lexis chat');
      // the conversation gives the team context on what was discussed
      data.append('Conversation', state.messages.filter(function (m) { return !m.hidden; })
        .map(function (m) { return (m.role === 'user' ? 'Visitor: ' : 'Agent: ') + m.content; })
        .join(String.fromCharCode(10, 10)).slice(0, 4000));

      // Our own endpoint first: it sends the branded team email with a
      // WhatsApp button. Web3Forms is the backup if that fails.
      var visitorSaid = state.messages.filter(function (m) { return !m.hidden && m.role === 'user'; })
        .map(function (m) { return m.content; });
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ form: {
          name: name, email: email,
          whatsapp: f.phone.value.trim(),
          message: f.message.value.trim(),
          visitor_said: visitorSaid
        } })
      })
        .then(function (r) { return r.json(); })
        .then(function (res) { if (!res.ok) throw new Error('team email failed'); return { success: true }; })
        .catch(function () {
          return fetch('https://api.web3forms.com/submit', { method: 'POST', body: data })
            .then(function (r) { return r.json(); });
        })
        .then(function (res) {
          if (!res.success) throw new Error(res.message || 'failed');
          f.innerHTML = '<p class="cw-cf-ok">Thank you. Your details are with the team.</p>';
          track('quote_form_submit', { form_id: 'demo-agent-chat' });
          scrollDown();
        })
        .catch(function () {
          btn.disabled = false;
          btn.textContent = 'Send to the team';
          note.hidden = false;
          note.textContent = 'That did not send. Email info@conversingai.com instead.';
        });
    });
  }

  /* --------------------------------------------------------------- render */

  /* Something to read in the empty panel before the visitor has said
     anything. It heads the panel, and the opener is pushed to the foot of
     the space below it, so the eye lands on the quote first and finishes on
     the question that starts the chat. Taken away for good the moment they
     reply. */
  var QUOTE_HTML =
    '<figure class="cw-quote">' +
      '<span class="cw-quote-mark" aria-hidden="true">&ldquo;</span>' +
      '<blockquote class="cw-quote-text">A website without an AI Chat Agent is like ' +
        'an office without a front desk executive.</blockquote>' +
      '<span class="cw-quote-rule" aria-hidden="true"></span>' +
      '<figcaption class="cw-quote-ask">Get your AI Chat agent today</figcaption>' +
    '</figure>';

  function syncQuote() {
    if (!el.log) return;
    var q = el.log.querySelector('.cw-quote');
    if (el.log.querySelector('.cw-msg--user')) {
      if (q) q.remove();                          // they have started talking
    } else if (q) {
      el.log.insertBefore(q, el.log.firstChild);  // keep it above what arrived
    } else {
      el.log.insertAdjacentHTML('afterbegin', QUOTE_HTML);
    }
  }

  function bubble(role, html, isError) {
    var wrap = document.createElement('div');
    wrap.className = 'cw-msg cw-msg--' + role + (isError ? ' cw-msg--error' : '');
    wrap.innerHTML = '<div class="cw-bubble">' + html + '</div>';
    el.log.appendChild(wrap);
    syncQuote();
    scrollDown();
    return wrap.querySelector('.cw-bubble');
  }

  function renderHistory() {
    el.log.innerHTML = '';
    state.messages.forEach(function (m) {
      if (m.hidden) return;                       // the synthetic opener
      bubble(m.role === 'user' ? 'user' : 'agent', format(m.content));
    });
    syncQuote();
  }

  /* ------------------------------------------------------------ streaming */
  async function send(userText, opts) {
    opts = opts || {};
    if (state.busy) return;

    state.busy = true;
    if (el.send) el.send.disabled = true;

    if (userText) {
      state.messages.push({ role: 'user', content: userText, hidden: !!opts.hidden });
      if (!opts.hidden) bubble('user', format(userText));
      save();
    }

    var typing = bubble('agent', '<span class="cw-dots"><i></i><i></i><i></i></span>');
    var answer = '';
    var started = false;

    function fail(msg) {
      typing.parentElement.classList.add('cw-msg--error');
      typing.innerHTML = format(msg);
      started = true;
    }

    try {
      var res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: wireFormat().slice(-MAX_STORED) }),
      });

      if (!res.ok || !res.body) {
        var info = {};
        try { info = await res.json(); } catch (e) {}
        fail(info.error || 'Lexis is unavailable right now. Email info@conversingai.com or WhatsApp +233 26 715 5271 and a person will reply.');
        return;
      }

      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';

      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });

        var parts = buffer.split('\n\n');
        buffer = parts.pop();

        for (var i = 0; i < parts.length; i++) {
          var evt = 'message', data = '';
          parts[i].split('\n').forEach(function (l) {
            if (l.indexOf('event: ') === 0) evt = l.slice(7).trim();
            else if (l.indexOf('data: ') === 0) data += l.slice(6);
          });
          if (!data) continue;

          var payload;
          try { payload = JSON.parse(data); } catch (e) { continue; }

          if (evt === 'status' && !started) {
            // tool is running; keep the visitor informed rather than idle
            typing.innerHTML = '<span class="cw-status">' + esc(payload.text) +
              '</span><span class="cw-dots"><i></i><i></i><i></i></span>';
            scrollDown();
          } else if (evt === 'delta' && payload.text) {
            if (!started) { typing.innerHTML = ''; started = true; }
            answer += payload.text;
            typing.innerHTML = format(answer);
            scrollDown();
          } else if (evt === 'form') {
            showContactForm();
          } else if (evt === 'refusal' || evt === 'error') {
            if (!started) typing.innerHTML = '';
            typing.parentElement.classList.add('cw-msg--error');
            typing.innerHTML = format((answer ? answer + '\n\n' : '') + payload.text);
            started = true;
          }
        }
      }

      if (!started) {
        fail('No reply came back. Try again, or email info@conversingai.com.');
      } else if (answer) {
        state.messages.push({ role: 'assistant', content: answer });
        save();
        if (/\b[\w.+-]+@[\w-]+\.[\w.]+\b/.test(userText || '')) track('chat_lead_captured');
      }
    } catch (err) {
      fail('Connection lost. Check your network and try again.');
    } finally {
      state.busy = false;
      if (el.send) el.send.disabled = false;
      if (el.input) el.input.focus();
      scrollDown();
    }
  }

  function submit(text) {
    text = (text || '').trim();
    if (!text || state.busy) return;
    el.input.value = '';
    el.input.style.height = '';
    send(text);
  }

  /* ------------------------------------------------------------ open/close */
  function open() {
    if (!state.built) build();
    if (state.open) return;
    state.open = true;
    el.panel.hidden = false;
    if (el.launcher) {
      el.launcher.setAttribute('aria-expanded', 'true');
      el.launcher.hidden = true;        // the panel replaces it while open
    }
    document.body.classList.add('cw-open');
    syncKeyboardInset();
    setTimeout(function () { el.input.focus(); }, 60);
    track('chat_widget_open', { agent: 'demo' });

    // The agent speaks first. Hidden opener turn, so its reply is the
    // opening question the prompt requires.
    if (!state.messages.length) send(OPENER, { hidden: true });
  }

  function close() {
    state.open = false;
    if (el.panel) el.panel.hidden = true;
    if (el.launcher) {
      el.launcher.setAttribute('aria-expanded', 'false');
      el.launcher.hidden = false;
      el.launcher.focus();
    }
    document.body.classList.remove('cw-open');
  }

  function reset() {
    state.messages = [];
    formShown = false;
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    renderHistory();
    send(OPENER, { hidden: true });
  }

  /* ------------------------------------------------------------------ build */
  function build() {
    if (state.built) return;
    state.built = true;

    var root = document.createElement('div');
    root.className = 'cw-root';
    root.innerHTML =
      '<button type="button" class="cw-launcher" aria-expanded="false" aria-controls="cw-panel">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
          '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z"/>' +
        '</svg>' +
        '<span class="cw-launcher-label">Chat with Lexis</span>' +
      '</button>' +
      '<section class="cw-panel" id="cw-panel" hidden aria-label="Chat with Lexis, Conversing AI\'s online consultant">' +
        '<header class="cw-head">' +
          '<div>' +
            '<p class="cw-title">Lexis</p>' +
            '<p class="cw-sub"><span class="cw-dot"></span>Customer service &amp; online consultant</p>' +
          '</div>' +
          '<div class="cw-head-actions">' +
            '<button type="button" class="cw-restart" aria-label="Start a new chat" title="Start a new chat">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>' +
            '</button>' +
            '<button type="button" class="cw-close" aria-label="Close the chat">&times;</button>' +
          '</div>' +
        '</header>' +
        '<div class="cw-log" role="log" aria-live="polite"></div>' +
        '<form class="cw-form">' +
          '<div class="cw-inputwrap">' +
          '<textarea class="cw-input" rows="1" maxlength="2000" placeholder="Type your message…" aria-label="Your message"></textarea>' +
          '<button type="submit" class="cw-send" aria-label="Send">' +
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg>' +
          '</button>' +
          '</div>' +
        '</form>' +
        '<p class="cw-foot">Powered by <a href="https://conversingai.com/website-design" target="_blank" rel="noopener">Conversingai.com</a></p>' +
      '</section>';

    document.body.appendChild(root);

    el.launcher = root.querySelector('.cw-launcher');
    el.panel = root.querySelector('.cw-panel');
    el.log = root.querySelector('.cw-log');
    syncQuote();
    el.input = root.querySelector('.cw-input');
    el.send = root.querySelector('.cw-send');

    el.launcher.addEventListener('click', function () { state.open ? close() : open(); });
    root.querySelector('.cw-close').addEventListener('click', close);
    root.querySelector('.cw-restart').addEventListener('click', function () {
      if (!state.busy) reset();
    });

    root.querySelector('.cw-form').addEventListener('submit', function (e) {
      e.preventDefault();
      submit(el.input.value);
    });

    el.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(el.input.value); }
    });

    el.input.addEventListener('input', function () {
      el.input.style.height = 'auto';
      el.input.style.height = Math.min(el.input.scrollHeight, 110) + 'px';
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.open) close();
    });

    restore();
    renderHistory();
  }

  /* ------------------------------------------------------- soft keyboard */
  /* A phone keyboard shrinks the visual viewport but not the layout one, so a
   * panel pinned to the bottom ends up behind it, taking the text box and the
   * send button with it. visualViewport is the only thing that reports this
   * on both iOS and Android, so measure the overlap here and let the
   * stylesheet lift the panel by it. Resolves to 0 everywhere else. */
  function syncKeyboardInset() {
    var vv = window.visualViewport;
    if (!vv) return;
    // how much of the layout viewport is hidden at the bottom right now
    var hidden = window.innerHeight - vv.height - vv.offsetTop;
    var inset = hidden > 24 ? Math.round(hidden) : 0;   // ignore toolbar noise
    document.documentElement.style.setProperty('--cw-kb', inset + 'px');
    if (inset && state.open) scrollDown();
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncKeyboardInset);
    window.visualViewport.addEventListener('scroll', syncKeyboardInset);
  }

  /* --------------------------------------------------------------- start up */
  /* The launcher lives on every page, bottom right. The demo button still
   * opens the same widget, so there are two ways in and one agent. */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-opens-demo]');
    if (!t) return;
    e.preventDefault();
    open();
  });

  // showForm is exposed so a page button can also surface the form, and so
  // the behaviour can be exercised directly in a test.
  window.CAIDemoAgent = { open: open, close: close, reset: reset, showForm: showContactForm };
})();
