/* Project Request Form (websites, AI chat agents, AI receptionists, automation): submit via Web3Forms (email delivery) */
(function () {
  'use strict';

  var ACCESS_KEY = 'a85ff556-2a00-4660-87fd-89e12fb5d3b4';
  var form = document.getElementById('wr-form');
  if (!form) return;

  var submitBtn = document.getElementById('wr-submit');
  var errorMsg = document.getElementById('wr-error');
  var successBox = document.getElementById('wr-success');
  var resetBtn = document.getElementById('wr-reset');

  var RED = '#ef4444';
  var NORMAL = 'rgba(255,255,255,0.1)';

  function val(id) {
    var el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  function radioVal(name) {
    var el = form.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }

  var NEEDS = { website: 'Website or app', agent: 'AI chat agent', receptionist: 'AI receptionist', automation: 'AI business automation' };
  var needBoxes = [].slice.call(form.querySelectorAll('input[name="need"]'));

  function checkedVals(name) {
    return [].slice.call(form.querySelectorAll('input[name="' + name + '"]:checked')).map(function (el) { return el.value; });
  }

  function needs(key) { return checkedVals('need').indexOf(key) !== -1; }

  // Show only the questions that fit what was chosen in step 1
  function showGroups() {
    form.querySelectorAll('.wr-group').forEach(function (g) { g.hidden = !needs(g.getAttribute('data-for')); });
    var pick = document.getElementById('wr-pick');
    if (pick) pick.hidden = checkedVals('need').length > 0;
  }

  // Tick the likely service: ?need=website,agent in the link, else the page they came from
  function preselect() {
    var want = (new URLSearchParams(location.search).get('need') || '').split(',');
    if (!want[0] && document.referrer) {
      var from = new URL(document.referrer);
      if (from.host === location.host) {
        if (/receptionist/.test(from.pathname)) want = ['receptionist'];
        else if (/ai-chat|chatbot/.test(from.pathname)) want = ['agent'];
        else if (/ai-solutions|processes-to-automate/.test(from.pathname)) want = ['automation'];
        else if (/website-design|website-losing/.test(from.pathname)) want = ['website'];
      }
    }
    // The agent pages' waitlist link for channels that are not live yet
    if (want.indexOf('whatsapp-social-agent') !== -1) {
      want.push('agent');
      form.querySelector('input[name="agentWhere"][value^="WhatsApp"]').checked = true;
    }
    needBoxes.forEach(function (b) { if (want.indexOf(b.value) !== -1) b.checked = true; });
  }

  needBoxes.forEach(function (b) { b.addEventListener('change', showGroups); });
  preselect();
  showGroups();
  // Back button: the browser may restore ticks after this script has run
  window.addEventListener('pageshow', showGroups);

  // The attached project document goes to our own mailer; Web3Forms carries the answers
  var fileInput = document.getElementById('wr-file');
  var fileError = document.getElementById('wr-file-error');
  var MAX_FILE = 4 * 1024 * 1024;
  var sentFile = null;

  function chosenFile() { return (fileInput && fileInput.files && fileInput.files[0]) || null; }

  function checkFile() {
    var f = chosenFile();
    var msg = '';
    if (f && !/\.(pdf|docx?|xlsx?|pptx?|txt|png|jpe?g)$/i.test(f.name)) msg = 'That file type is not accepted. Please attach a PDF, Word, Excel, PowerPoint, text or image file.';
    else if (f && f.size > MAX_FILE) msg = 'That file is larger than 4 MB. Attach a smaller one, or paste a link to it in the box below.';
    else if (f && !f.size) msg = 'That file is empty. Please choose another one.';
    if (fileInput) markInvalid(fileInput, !!msg);
    if (fileError) { fileError.textContent = msg; fileError.hidden = !msg; }
    return !msg;
  }
  if (fileInput) fileInput.addEventListener('change', checkFile);

  // Resolves to true or false; a failed upload must never lose the request itself
  function sendFile(services) {
    var f = chosenFile();
    if (!f || sentFile === f) return Promise.resolve(true);
    var body = new FormData();
    body.append('file', f);
    body.append('name', val('wr-fullName'));
    body.append('email', val('wr-email'));
    body.append('whatsapp', val('wr-phone'));
    body.append('company', val('wr-company'));
    body.append('services', services);
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, 90000);
    return fetch('/api/project-file', { method: 'POST', body: body, signal: stop.signal })
      .then(function (res) { if (res.ok) sentFile = f; return res.ok; })
      .catch(function () { return false; })
      .then(function (ok) { clearTimeout(timer); return ok; });
  }

  function markInvalid(el, bad) {
    if (!el) return;
    el.style.borderColor = bad ? RED : NORMAL;
  }

  function markPanel(name, bad) {
    var el = form.querySelector('input[name="' + name + '"]');
    var panel = el ? el.closest('.wr-yn') : null;
    if (panel) panel.style.borderColor = bad ? RED : NORMAL;
  }

  function validate() {
    var ok = true;

    // Required text/select/textarea fields
    var fields = ['wr-fullName', 'wr-email', 'wr-phone', 'wr-businessDescription'];
    var radios = [];
    if (needs('website')) {
      fields.push('wr-websiteType', 'wr-projectDescription', 'wr-projectGoals');
      radios.push('hasDomain', 'hasHosting', 'hasLogo', 'hasContent');
    }
    if (needs('agent')) {
      fields.push('wr-agentQuestions');
      radios.push('agentWhere');
    }
    if (needs('receptionist')) {
      fields.push('wr-callVolume', 'wr-openHours');
      radios.push('wantsBooking');
    }
    if (needs('automation')) fields.push('wr-autoTasks', 'wr-autoHours');
    radios.push('need');
    fields.forEach(function (id) {
        var el = document.getElementById(id);
        var bad = !el || !el.value.trim();
        markInvalid(el, bad);
        if (bad) ok = false;
      });

    // Basic email sanity check
    var email = document.getElementById('wr-email');
    if (email && email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
      markInvalid(email, true);
      ok = false;
    }

    // Required choices
    radios.forEach(function (name) {
      var bad = !radioVal(name);
      markPanel(name, bad);
      if (bad) ok = false;
    });

    if (!checkFile()) ok = false;

    // Disclaimer agreement
    var agree = document.getElementById('wr-agreement');
    if (!agree || !agree.checked) ok = false;

    return ok;
  }

  function showSuccess() {
    form.style.display = 'none';
    if (successBox) successBox.style.display = 'block';
    // Hand off to the thank-you page, which carries the next steps.
    window.location.href = 'thank-you';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();

    // Honeypot: if filled, silently drop the bot but show the success screen
    if (val('wr-website')) {
      showSuccess();
      return;
    }

    if (errorMsg) errorMsg.style.display = 'none';

    if (!validate()) {
      if (errorMsg) errorMsg.style.display = 'block';
      var firstBad = [].slice.call(form.querySelectorAll('.form-input, .form-select, .form-textarea, .wr-yn')).filter(function (el) {
        return el.offsetParent && /239, 68, 68/.test(el.style.borderColor);
      })[0];
      (firstBad || document.getElementById('wr-agreement')).scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }

    var originalHTML = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
      submitBtn.innerHTML = chosenFile() ? 'Sending your file and request…' : 'Submitting Request…';
      submitBtn.disabled = true;
    }

    var name = val('wr-fullName');
    var services = checkedVals('need').map(function (k) { return NEEDS[k]; }).join(' + ');

    var data = new FormData();
    data.append('access_key', ACCESS_KEY);
    data.append('from_name', 'Conversing AI — Project Request');
    data.append('subject', 'Project Request: ' + name + ' — ' + services);
    data.append('Services Needed', services);
    data.append('Full Name', name);
    data.append('email', val('wr-email'));
    data.append('WhatsApp', val('wr-phone'));
    data.append('Company Name', val('wr-company') || '—');
    data.append('Location', val('wr-location') || '—');
    data.append('Business Description', val('wr-businessDescription'));
    if (needs('website')) {
      data.append('Website Type', val('wr-websiteType'));
      data.append('Project Description', val('wr-projectDescription'));
      data.append('Project Goals', val('wr-projectGoals'));
      data.append('Brand Colors', val('wr-brandColors') || '—');
      data.append('Has Domain', radioVal('hasDomain'));
      data.append('Has Hosting', radioVal('hasHosting'));
      data.append('Has Logo / Brand', radioVal('hasLogo'));
      data.append('Has Content Ready', radioVal('hasContent'));
    }
    if (needs('agent')) {
      data.append('Agent: Where It Chats', checkedVals('agentWhere').join(', '));
      data.append('Agent: Common Questions', val('wr-agentQuestions'));
      data.append('Agent: Current Website', val('wr-currentSite') || '—');
    }
    if (needs('receptionist')) {
      data.append('Receptionist: Calls Per Month', val('wr-callVolume'));
      data.append('Receptionist: Opening Hours', val('wr-openHours'));
      data.append('Receptionist: Books Appointments', radioVal('wantsBooking'));
    }
    if (needs('automation')) {
      data.append('Automation: Tasks', val('wr-autoTasks'));
      data.append('Automation: Hours Per Week', val('wr-autoHours'));
      data.append('Automation: Current Tools', val('wr-autoTools') || '—');
    }
    data.append('Company Profile Link', val('wr-fileLinks') || '—');
    data.append('Company Profile (pasted)', val('wr-companyProfile') || '—');
    data.append('Additional Info', val('wr-additionalInfo') || '—');
    data.append('Disclaimer Agreed', 'Yes');

    var file = chosenFile();
    var fileOk = true;
    sendFile(services)
      .then(function (ok) {
        fileOk = ok;
        if (file) {
          data.append('Project Document', ok
            ? file.name + ' (in a separate email: "Project file: ' + name + '")'
            : 'UPLOAD FAILED: ' + file.name + '. The client was asked to email it to you.');
        }
        return fetch('https://api.web3forms.com/submit', { method: 'POST', body: data });
      })
      .then(function (res) { return res.json(); })
      .then(function (result) {
        if (!result.success) throw new Error(result.message || 'Submission failed');
        if (!fileOk) alert('Your request was sent, but your file did not go through. Please email it to info@conversingai.com.');
        showSuccess();
      })
      .catch(function () {
        alert('Something went wrong submitting your request. Please try again, or email info@conversingai.com directly.');
        if (submitBtn) {
          submitBtn.innerHTML = originalHTML;
          submitBtn.disabled = false;
        }
      });
  });

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      form.reset();
      checkFile();
      showGroups();
      form.querySelectorAll('.form-input, .form-select, .form-textarea').forEach(function (el) {
        el.style.borderColor = NORMAL;
      });
      form.querySelectorAll('.wr-yn').forEach(function (p) { p.style.borderColor = NORMAL; });
      if (successBox) successBox.style.display = 'none';
      if (errorMsg) errorMsg.style.display = 'none';
      form.style.display = 'block';
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = 'Request My Proposal ' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-left:0.25rem;"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
      }
      window.scrollTo({ top: 200, behavior: 'smooth' });
    });
  }
})();
