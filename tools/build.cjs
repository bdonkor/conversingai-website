#!/usr/bin/env node
/* Conversing AI static builder.
 *
 * Renders content from data/*.json and config/site.json into the HTML
 * pages, between marker comments. Output is plain static HTML, so the
 * portfolio and channel badges are visible to search engines and do not
 * depend on JavaScript.
 *
 * Usage:  node tools/build.cjs
 *
 * Markers in a page look like:
 *   <!-- BUILD:portfolio -->   ... generated ...   <!-- /BUILD:portfolio -->
 * Anything between them is replaced. Edit the data file, re-run, commit.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readJSON = p => JSON.parse(read(p));

const portfolio = readJSON('data/portfolio.json');
const site = readJSON('config/site.json');

const esc = s => String(s == null ? '' : s)
  .replace(/&(?!(amp|lt|gt|quot|#\d+|rsquo|mdash|rarr|ldquo|rdquo);)/g, '&amp;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CHECK = '<svg class="pf-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>';

/* ------------------------------------------------------------------ cards */
function card(item, opts) {
  opts = opts || {};
  const agentBadge = item.hasAiAgent
    ? '\n              <span class="pf-badge pf-badge--agent">&#128172; AI agent on site</span>'
    : '';
  const clientBadge = item.label === 'client'
    ? '\n              <span class="pf-badge pf-badge--client">Client work</span>'
    : '';
  const agentHint = item.hasAiAgent && item.agentPrompt
    ? '\n              <p class="pf-try"><strong>Try its AI agent.</strong> ' + esc(item.agentPrompt) + '</p>'
    : '';
  const bullets = (item.highlights || []).map(
    h => '\n                <li>' + CHECK + '<span>' + esc(h) + '</span></li>'
  ).join('');

  return `          <article class="pf-card fade-up" data-category="${esc(item.category)}" data-agent="${item.hasAiAgent ? 'yes' : 'no'}">
            <div class="pf-shot">
              <img src="./${esc(item.screenshot)}" alt="Screenshot of the ${esc(item.name)} website we designed and built"
                   width="800" height="500" loading="lazy" decoding="async">
              <div class="pf-badges">
                <span class="pf-badge pf-badge--live"><span class="pf-pulse"></span>Live</span>${agentBadge}${clientBadge}
              </div>
            </div>
            <div class="pf-body">
              <div class="pf-head">
                <h3>${esc(item.name)}</h3>
                <span class="pf-niche">${esc(item.niche)}</span>
              </div>
              <p class="pf-desc">${esc(item.summary)}</p>
              <ul class="pf-list">${bullets}
              </ul>${agentHint}
              <div class="pf-foot">
                <span class="pf-url">${esc(item.displayUrl)}</span>
                <a class="pf-link" href="${esc(item.url)}" target="_blank" rel="noopener">Visit site <span aria-hidden="true">&rarr;</span></a>
              </div>
            </div>
          </article>`;
}

/* -------------------------------------------------------- full portfolio */
function renderPortfolio(items) {
  const agents = items.filter(i => i.hasAiAgent).length;
  const websites = items.filter(i => i.category === 'website').length;
  const apps = items.filter(i => i.category === 'web-app').length;

  return `
        <div class="pf-filters" role="tablist" aria-label="Filter the portfolio">
          <button class="pf-filter is-active" data-filter="all" role="tab" aria-selected="true">All <span>${items.length}</span></button>
          <button class="pf-filter" data-filter="website" role="tab" aria-selected="false">Websites <span>${websites}</span></button>
          <button class="pf-filter" data-filter="web-app" role="tab" aria-selected="false">Web apps <span>${apps}</span></button>
          <button class="pf-filter" data-filter="agent" role="tab" aria-selected="false">With an AI agent <span>${agents}</span></button>
        </div>

        <div class="pf-grid" id="pf-grid">
${items.map(i => card(i)).join('\n')}
        </div>

        <p class="pf-note fade-up">Some of this is client work. The rest we built for ourselves and still run every
          day, which means we live with the consequences of our own design decisions. That is a very different
          discipline from handing a site over and walking away.</p>
`;
}

/* ------------------------------------------------- "see it working" strip */
/* a live site with no public agent: what it does, and a plain link */
function visitCard(i, host) {
  return `            <a class="ag-card fade-up" href="${esc(i.url)}" target="_blank" rel="noopener">
              <span class="ag-bar" aria-hidden="true"><i></i><i></i><i></i><span class="ag-url">${esc(host(i.url))}</span></span>
              <span class="ag-live"><span class="pf-pulse"></span>Site live</span>
              <span class="ag-name">${esc(i.name)}</span>
              <span class="ag-niche">${esc(i.niche)}</span>
              <span class="ag-chat ag-points">
${i.stripPoints.map(t => `                <span class="ag-point">${esc(t)}</span>`).join('\n')}
              </span>
              <span class="ag-go">Visit ${esc(i.name)} <span class="ag-arrow" aria-hidden="true">&rarr;</span></span>
            </a>`;
}

function renderAgentStrip(items) {
  /* Sites with stripPoints are shown beside the agents, without any chat claims. */
  const shown = items.filter(i => i.hasAiAgent || i.stripPoints);
  const names = shown.filter(i => i.hasAiAgent && i.agentName).map(i => i.agentName);
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const initials = n => n.replace(/\./g, '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const cards = shown.map(i => {
    if (!i.hasAiAgent) return visitCard(i, host);
    const agent = i.agentName || '';
    return `            <a class="ag-card fade-up" href="${esc(i.agentUrl || i.url)}" target="_blank" rel="noopener">
              <span class="ag-bar" aria-hidden="true"><i></i><i></i><i></i><span class="ag-url">${esc(host(i.url))}</span></span>
              <span class="ag-live"><span class="pf-pulse"></span>Agent live</span>
              <span class="ag-name">${esc(i.name)}</span>
              <span class="ag-niche">${esc(i.niche)}</span>
              <span class="ag-chat">
                <span class="ag-prompt">${esc(i.agentPrompt || 'Ask it a question.')}</span>
                <span class="ag-reply" aria-hidden="true"><span class="ag-avatar">${esc(initials(agent || i.name))}</span><span class="ag-typing"><i></i><i></i><i></i></span></span>
                ${agent ? `<span class="ag-who">${esc(agent)} is online</span>` : ''}
              </span>
              <span class="ag-go">${agent ? 'Try asking ' + esc(agent) : 'Try asking a question'} <span class="ag-arrow" aria-hidden="true">&rarr;</span></span>
            </a>`;
  }).join('\n');

  return `
          <div class="ag-grid" id="agent-cards">
${cards}
          </div>
          <p class="ag-caption fade-up">${esc(names.join(', ').replace(/, ([^,]*)$/, ' and $1'))} are AI chat agents, each trained on that business. Visit one
            and ask it a question. <a href="website-design#our-work">See all ${portfolio.items.length} websites and web apps we have built &rarr;</a></p>
`;
}

/* ------------------------------------------------------- channel badges */
function renderChannels() {
  const ch = site.channels || {};
  const labels = site.channelLabels || {};
  const rows = Object.keys(ch).map(k => {
    const live = ch[k] === 'live';
    return `            <li class="ch-item" data-channel="${k}" data-channel-state="${ch[k]}">
              <span class="ch-dot"></span>
              <span data-channel-name>${esc(labels[k] || k)}</span>
              <span class="ch-state" data-channel-state-label>${live ? 'Live' : 'Coming soon'}</span>
            </li>`;
  }).join('\n');

  const soon = Object.keys(ch).filter(k => ch[k] !== 'live').map(k => labels[k] || k);
  const waitlist = soon.length
    ? `\n          <p class="ch-waitlist">Want one of these the moment it launches?
            <a href="website-development-request?need=whatsapp-social-agent">Join the waitlist &rarr;</a></p>`
    : '';

  return `
          <ul class="ch-list">
${rows}
          </ul>${waitlist}
`;
}

/* ------------------------------------------------------------- stats bar */
function renderStats() {
  return '\n' + (site.stats || []).map(s => `          <a class="stat-card fade-up" href="${esc(s.href)}">
            <div class="stat-number">${s.value}</div>
            <div class="stat-label">${s.label}</div>
          </a>`).join('\n') + '\n        ';
}

/* ------------------------------------------------------------------ apply */
/* ---------------------------------------------------------------- counts
 * Numbers written into sentences go stale the moment the portfolio changes,
 * and spelled as words they do not even show up in a search for a digit.
 * These keep them derived from data/portfolio.json while still shipping as
 * real text, so a crawler sees the number and not a placeholder.
 *
 *   <!--n:agents-->Four<!--/n-->         capitalised word
 *   <!--n:total,lower-->eight<!--/n-->   lowercase word
 *
 * Keys: agents, total, websites, apps. An unknown key is left untouched
 * rather than silently blanked.
 */
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven',
  'eight', 'nine', 'ten', 'eleven', 'twelve'];

function counts(i = portfolio.items) {
  return {
    agents: i.filter(x => x.hasAiAgent).length,
    total: i.length,
    websites: i.filter(x => x.category === 'website').length,
    apps: i.filter(x => x.category === 'web-app').length,
  };
}

function numberWord(n, lower) {
  // past twelve a digit reads better than a word, and never gets capitalised
  if (n >= WORDS.length) return String(n);
  const w = WORDS[n];
  return lower ? w : w[0].toUpperCase() + w.slice(1);
}

function applyCounts(html, tally, items) {
  const c = counts(items);
  return html.replace(/<!--n:(\w+)(,lower)?-->[\s\S]*?<!--\/n-->/g, (m, key, lower) => {
    if (!(key in c)) return m;
    tally[key] = (tally[key] || 0) + 1;
    return '<!--n:' + key + (lower || '') + '-->' +
      numberWord(c[key], !!lower) + '<!--/n-->';
  });
}

/* The AI Receptionist plan cards live in ai-receptionist-plans.html; the
 * service page shows the same ones, so a price is only ever edited once. */
function receptionistPlans() {
  const m = /<!-- PLANS:start[^>]*-->([\s\S]*?)<!-- PLANS:end -->/.exec(read('ai-receptionist-plans.html'));
  if (!m) throw new Error('PLANS markers are missing from ai-receptionist-plans.html');
  return m[1].trimEnd() + '\n';
}

const BLOCKS = {
  'receptionist-plans': () => receptionistPlans(),
  portfolio: renderPortfolio,
  'agent-strip': renderAgentStrip,
  channels: renderChannels,
  stats: renderStats,
};

function build() {
  const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
  let touched = 0;
  const summary = {};
  const countTally = {};

  for (const f of files) {
    const p = path.join(ROOT, f);
    let html = fs.readFileSync(p, 'utf8');
    const before = html;
    // an item can be left off particular pages with "hideOn": ["index.html"]
    const items = portfolio.items.filter(i => !(i.hideOn || []).includes(f));

    for (const [name, fn] of Object.entries(BLOCKS)) {
      const re = new RegExp(
        '(<!--\\s*BUILD:' + name + '\\s*-->)[\\s\\S]*?(<!--\\s*/BUILD:' + name + '\\s*-->)', 'g');
      if (re.test(html)) {
        html = html.replace(re, (m, open, close) => open + fn(items) + '        ' + close);
        summary[name] = (summary[name] || 0) + 1;
      }
    }

    html = applyCounts(html, countTally, items);

    if (html !== before) {
      fs.writeFileSync(p, html);
      touched++;
    }
  }

  console.log('build complete');
  console.log('  pages rewritten : ' + touched);
  for (const [k, v] of Object.entries(summary)) {
    console.log('  ' + k.padEnd(16) + ' rendered into ' + v + ' page(s)');
  }
  const c = counts();
  const spans = Object.values(countTally).reduce((a, b) => a + b, 0);
  console.log('  counts in prose : ' + spans + ' span(s) refreshed ' +
    JSON.stringify(countTally));
  console.log('  portfolio       : ' + c.total + ' items, ' + c.agents +
    ' with a live AI agent (' + c.websites + ' websites, ' + c.apps + ' apps)');
}

build();
