/* Corporate AI Training page: topic reveal, FAQ accordion, package -> form
   prefill, and the enquiry form (sent to the site's existing Web3Forms
   endpoint; success is only shown when the endpoint confirms it). */
(function () {
  'use strict';

  // "Explore topics" buttons and FAQ questions: plain disclosure toggles
  function bindToggles(selector) {
    document.querySelectorAll(selector).forEach(function (btn) {
      var panel = document.getElementById(btn.getAttribute('aria-controls'));
      if (!panel) return;
      btn.addEventListener('click', function () {
        var open = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!open));
        panel.hidden = open;
        var label = btn.querySelector('[data-label]');
        if (label) label.textContent = open ? 'Explore topics' : 'Hide topics';
      });
    });
  }
  bindToggles('.cat-toggle');
  bindToggles('.cat-faq-q');

  var form = document.getElementById('cat-form');
  if (!form) return;
  var programme = form.querySelector('#cat-programme');

  // "Request a quote" on a package card pre-selects that programme
  document.querySelectorAll('[data-programme]').forEach(function (link) {
    link.addEventListener('click', function () {
      var value = link.getAttribute('data-programme');
      if (programme && value) programme.value = value;
    });
  });

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var statusBox = document.getElementById('cat-status');
  var submitBtn = form.querySelector('.cat-submit');
  var submitHtml = submitBtn.innerHTML;

  function setError(field, message) {
    var wrap = field.closest('.cat-field');
    if (!wrap) return;
    var err = wrap.querySelector('.cat-error');
    wrap.classList.toggle('is-invalid', !!message);
    if (err) err.textContent = message || '';
    if (field.setAttribute) field.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function validate() {
    var firstBad = null;
    form.querySelectorAll('[required]').forEach(function (field) {
      var msg = '';
      if (field.type === 'checkbox') {
        if (!field.checked) msg = 'Please tick this box so we can contact you.';
      } else if (field.type === 'radio') {
        var group = form.querySelectorAll('input[name="' + field.name + '"]');
        var any = Array.prototype.some.call(group, function (r) { return r.checked; });
        if (!any) msg = 'Please choose a training format.';
        if (field !== group[0]) return; // report once per group
      } else if (!field.value.trim()) {
        msg = 'This field is required.';
      } else if (field.type === 'email' && !EMAIL_RE.test(field.value.trim())) {
        msg = 'Please enter a valid email address.';
      }
      setError(field, msg);
      if (msg && !firstBad) firstBad = field;
    });
    return firstBad;
  }

  form.addEventListener('input', function (e) {
    var wrap = e.target.closest('.cat-field');
    if (wrap && wrap.classList.contains('is-invalid')) setError(e.target, '');
  });
  form.addEventListener('change', function (e) {
    var wrap = e.target.closest('.cat-field');
    if (wrap && wrap.classList.contains('is-invalid')) {
      var first = wrap.querySelector('input, select, textarea');
      setError(first, '');
    }
  });

  function showStatus(ok, text) {
    statusBox.hidden = false;
    statusBox.className = 'cat-status ' + (ok ? 'cat-status--ok' : 'cat-status--err');
    statusBox.textContent = text;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    statusBox.hidden = true;

    var bad = validate();
    if (bad) {
      bad.focus();
      showStatus(false, 'Please fix the highlighted fields and try again.');
      return;
    }

    var data = {};
    new FormData(form).forEach(function (value, key) { data[key] = value; });
    if (data.botcheck) return; // honeypot filled: a bot, drop silently

    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="cat-spinner" aria-hidden="true"></span> Sending...';

    fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data)
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) {
          return { ok: res.ok && json.success === true, json: json };
        });
      })
      .then(function (result) {
        if (result.ok) {
          form.reset();
          showStatus(true, 'Thank you. Your enquiry has been sent. Our team will be in touch shortly to discuss your training needs.');
        } else {
          showStatus(false, 'Sorry, your enquiry could not be sent. Please try again, or email us at info@conversingai.com.');
        }
      })
      .catch(function () {
        showStatus(false, 'Sorry, your enquiry could not be sent. Please check your connection and try again, or email us at info@conversingai.com.');
      })
      .then(function () {
        submitBtn.disabled = false;
        submitBtn.innerHTML = submitHtml;
        statusBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
  });
})();
