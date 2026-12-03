/* Micro-drama application funnel.
 * One question per screen, scored as the visitor answers. The score and a
 * tier (HOT / WARM / NOT READY) go to the team in the email subject so the
 * best leads are seen first. Submits to Web3Forms like the site's other forms.
 */
(function () {
  'use strict';
  var form = document.getElementById('apply');
  if (!form) return;

  var steps = Array.prototype.slice.call(form.querySelectorAll('.qstep'));
  var byName = {};
  steps.forEach(function (s, i) { byName[s.getAttribute('data-step')] = i; });
  var QUESTIONS = ['business', 'goal', 'audience', 'invest', 'budget', 'start', 'decision', 'contact'];

  var cur = 0;
  var history = [];
  var bar = document.getElementById('bar');
  var count = document.getElementById('count');
  var back = document.getElementById('back');
  var next = document.getElementById('next');
  var actions = document.getElementById('actions');
  var err = document.getElementById('err');
  var hint = document.getElementById('hint');
  var sending = false;

  // Keep where they came from, for the team.
  function hidden(name, value) {
    if (!value) return;
    var i = document.createElement('input');
    i.type = 'hidden'; i.name = name; i.value = value;
    form.appendChild(i);
  }
  // UTMs from the first landing are attached by js/analytics.js.
  hidden('referrer', document.referrer);
  // The plan chosen on the landing page (?plan=monthly-series), for the team and the next step.
  var PLANS = { 'story-spot': 'Story Spot (GHS 1,500)', 'signature-film': 'Signature Film (GHS 2,700)', 'monthly-series': 'Monthly Series (GHS 5,500 / month)', 'studio-partner': 'Studio Partner (GHS 9,000 / month)' };
  var planKey = (new URLSearchParams(window.location.search).get('plan') || '').toLowerCase();
  var plan = PLANS[planKey] || '';
  hidden('plan', plan || 'Not chosen');

  function stepName(i) { return steps[i].getAttribute('data-step'); }

  function skipBudget() {
    var v = form.querySelector('input[name="willing_to_invest"]:checked');
    return v && v.value === 'Not right now';
  }

  function render(dir) {
    steps.forEach(function (s, i) {
      s.classList.toggle('on', i === cur);
      s.classList.toggle('back', i === cur && dir < 0);
    });
    var name = stepName(cur);
    var qi = QUESTIONS.indexOf(name);
    var total = skipBudget() ? QUESTIONS.length - 1 : QUESTIONS.length;
    var pos = qi;
    if (skipBudget() && qi > QUESTIONS.indexOf('budget')) pos -= 1;
    if (name === 'intro') { bar.style.width = '0%'; count.textContent = ''; }
    else if (name === 'done') { bar.style.width = '100%'; count.textContent = 'Done'; }
    else { bar.style.width = ((pos) / total * 100) + '%'; count.textContent = 'Step ' + (pos + 1) + ' of ' + total; }

    back.disabled = cur === 0 || name === 'done';
    actions.hidden = name === 'intro' || name === 'done';
    next.textContent = name === 'contact' ? 'Send application' : 'Continue';
    var isChoice = !!steps[cur].querySelector('.opts');
    hint.textContent = isChoice ? 'Choose an answer to continue' : 'Press Enter ↵';
    next.style.display = isChoice ? 'none' : '';
    err.textContent = '';

    var first = steps[cur].querySelector('input:not([type=hidden]):not([type=radio]), select, textarea, input[type=radio]:checked, input[type=radio]');
    if (first && name !== 'intro') setTimeout(function () { first.focus({ preventScroll: true }); }, 60);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function validate() {
    var s = steps[cur];
    var radios = s.querySelectorAll('input[type=radio]');
    if (radios.length) {
      if (!s.querySelector('input[type=radio]:checked')) { err.textContent = 'Please choose an answer.'; return false; }
      return true;
    }
    var bad = null;
    s.querySelectorAll('input[required], select[required], textarea[required]').forEach(function (el) {
      if (bad) return;
      var v = (el.value || '').trim();
      if (!v) bad = el;
      else if (el.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad = el;
      else if (el.type === 'tel' && v.replace(/[^\d]/g, '').length < 7) bad = el;
    });
    if (bad) {
      var label = s.querySelector('label[for="' + bad.id + '"]');
      err.textContent = 'Please add ' + (label ? label.textContent.replace(/\(optional\)/, '').trim().toLowerCase() : 'this') + (bad.type === 'email' ? ' (a valid address)' : '') + '.';
      bad.focus();
      return false;
    }
    return true;
  }

  function go(to, dir) {
    history.push(cur);
    cur = to;
    render(dir || 1);
  }

  function advance() {
    if (sending) return;
    var name = stepName(cur);
    if (name !== 'intro' && !validate()) return;
    if (name === 'contact') { submit(); return; }
    var to = cur + 1;
    if (stepName(to) === 'budget' && skipBudget()) to += 1;
    if (window.gtag && name === 'intro') window.gtag('event', 'begin_application', { form: 'micro_drama' });
    go(to, 1);
  }

  function score() {
    var total = 0;
    form.querySelectorAll('input[type=radio]:checked[data-score]').forEach(function (r) {
      if (r.name === 'budget' && skipBudget()) return;
      total += +r.getAttribute('data-score');
    });
    var invest = (form.querySelector('input[name="willing_to_invest"]:checked') || {}).value;
    var start = (form.querySelector('input[name="start_when"]:checked') || {}).value;
    var notReady = invest === 'Not right now' || start === 'Just exploring';
    var tier = notReady ? 'NOT READY' : total >= 9 ? 'HOT' : total >= 6 ? 'WARM' : 'COOL';
    return { total: total, tier: tier, notReady: notReady };
  }

  function submit() {
    var sc = score();
    var biz = form.querySelector('[name=business]').value.trim();
    form.querySelector('[name=subject]').value = '[' + sc.tier + ' ' + sc.total + '/12] Micro-drama application: ' + biz + (plan ? ' · ' + plan : '');
    var fd = new FormData(form);
    if (skipBudget()) fd.set('budget', 'No budget set');
    fd.append('lead_score', sc.total + ' / 12');
    fd.append('lead_tier', sc.tier);
    fd.append('source_page', 'marketing-video-production');

    sending = true;
    next.disabled = true; next.textContent = 'Sending…';
    fetch('https://api.web3forms.com/submit', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.success) throw new Error(d.message || 'failed');
        if (window.gtag) window.gtag('event', 'generate_lead', { form: 'micro_drama', lead_tier: sc.tier, value: sc.total });
        finish(sc);
      })
      .catch(function () {
        err.innerHTML = 'Something went wrong sending your application. Please try again, or email <a href="mailto:info@conversingai.com" style="color:var(--blue)">info@conversingai.com</a>.';
      })
      .then(function () { sending = false; next.disabled = false; if (stepName(cur) === 'contact') next.textContent = 'Send application'; });
  }

  function finish(sc) {
    var first = (form.querySelector('[name=name]').value.trim().split(/\s+/)[0]) || '';
    var t = document.getElementById('done-title');
    var sub = document.getElementById('done-sub');
    var list = document.getElementById('done-steps');
    if (sc.notReady) {
      t.textContent = 'Thank you' + (first ? ', ' + first : '') + '.';
      sub.textContent = 'It sounds like the timing is not quite right yet, and that is completely fine. We have saved your details. When you are ready to invest in your audience, come back and we will pick up from here.';
      list.hidden = true;
    } else {
      t.textContent = 'You’re through' + (first ? ', ' + first : '') + '.';
      sub.textContent = 'We review every application personally. If we’re a fit, we’ll message you on WhatsApp or email to book a short call.';
    }
    history = [];
    cur = byName.done;
    render(1);
  }

  form.addEventListener('click', function (e) {
    if (e.target.closest('[data-next]')) { e.preventDefault(); advance(); }
  });
  next.addEventListener('click', advance);
  back.addEventListener('click', function () {
    if (!history.length) return;
    cur = history.pop();
    render(-1);
  });
  // Choosing an answer moves on by itself, after a short beat.
  var pointerPick = false;
  form.addEventListener('pointerdown', function (e) { pointerPick = !!e.target.closest('.opt'); });
  form.addEventListener('change', function (e) {
    if (e.target.type !== 'radio') return;
    if (!pointerPick) { next.style.display = ''; return; } // keyboard users press Continue
    pointerPick = false;
    err.textContent = '';
    var at = cur;
    setTimeout(function () { if (cur === at) advance(); }, 380);
  });
  form.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      advance();
    }
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); advance(); });

  render(1);
})();
