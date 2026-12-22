/**
 * Conversing AI — Lexis chat endpoint.
 *
 * Vercel serverless function. The browser never sees the API key: it calls
 * this endpoint, which holds ANTHROPIC_API_KEY server-side and streams the
 * reply back as Server-Sent Events.
 *
 * The live demo was removed on 2026-12-22; Lexis only chats. Two tools:
 *   show_contact_form  Renders the contact form inside the chat.
 *                    Running it server-side at Anthropic means OUR server
 *                    never fetches a visitor-supplied URL, which removes the
 *                    request-forgery risk a homemade crawler would carry.
 *   send_lead_email  Ours (api/_lead-email.js), over your own cPanel SMTP.
 *                    Returns an honest ok/failed result, because the prompt
 *                    forbids claiming delivery that did not happen.
 *
 * Provider order: Groq answers first (api/_groq-agent.js); Claude takes the
 * turn only when Groq fails or returns nothing. AGENT_PRIMARY=anthropic
 * reverses that.
 *
 * Environment variables:
 *   GROQ_API_KEY        Groq, the first provider
 *   AGENT_PRIMARY       "anthropic" to put Claude first; anything else = Groq
 *   ANTHROPIC_API_KEY   Claude, the fallback
 *   SMTP_HOST/USER/PASS required for the lead email (your cPanel mailbox)
 *   LEAD_EMAIL_FROM     optional, defaults to SMTP_USER
 *   LEAD_EMAIL_BCC      optional, copies each demo lead to your own inbox
 *   AGENT_MODEL         defaults to claude-opus-5-5
 *   AGENT_RATE_PER_MIN  defaults to 10 requests per IP per minute
 */

import Anthropic from '@anthropic-ai/sdk';
import { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { SYSTEM_PROMPT } from './_agent-prompt.js';
import { sendTeamNotification } from './_lead-email.js';
import { runGroqAgent } from './_groq-agent.js';

const MODEL = process.env.AGENT_MODEL || 'claude-opus-5-5';
const RATE_PER_MIN = Number(process.env.AGENT_RATE_PER_MIN || 10);

const MAX_TURNS = 40;
const MAX_CHARS_PER_MESSAGE = 2000;
const MAX_OUTPUT_TOKENS = 700;   // replies are meant to be short
const MAX_ITERATIONS = 12;

/* ------------------------------------------------------------------ limits */
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const list = (hits.get(ip) || []).filter((t) => t > windowStart);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) {
      if (!v.length || v[v.length - 1] < windowStart) hits.delete(k);
    }
  }
  return list.length > RATE_PER_MIN;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

/* --------------------------------------------------------------- validation */
function sanitise(messages) {
  if (!Array.isArray(messages)) return null;
  const out = [];
  for (const m of messages.slice(-MAX_TURNS)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return null;
    if (typeof m.content !== 'string') return null;
    const content = m.content.trim().slice(0, MAX_CHARS_PER_MESSAGE);
    if (!content) continue;
    if (out.length && out[out.length - 1].role === m.role) {
      out[out.length - 1].content += '\n\n' + content;
    } else {
      out.push({ role: m.role, content });
    }
  }
  if (!out.length || out[0].role !== 'user' || out[out.length - 1].role !== 'user') return null;
  return out;
}

/* -------------------------------------------------------------------- tools */
/* Non-demo conversations still have to reach the team. The demo email
 * already copies them, so this covers everything else: questions, enquiries,
 * and anyone who declined the demo. It goes to the team address only — the
 * visitor is never a recipient, so nobody is mailed who did not ask to be. */
const teamNotifyTool = betaTool({
  name: 'send_conversation_to_team',
  description: "Hand this conversation to the Conversing AI team by email, with a short summary, a lead temperature and a WhatsApp button for the team. Call it when the visitor asks to talk to a person, when they share contact details, when they show real buying intent, or when the conversation reaches a natural end. Normally once per conversation; call again only if the visitor later asks for a person. It goes to the team only, never to the visitor, so do not tell the visitor you have emailed them.",
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: "The visitor's name, if given." },
      whatsapp: { type: 'string', description: 'Their WhatsApp number exactly as given. The team taps a button that opens WhatsApp with this number.' },
      phone: { type: 'string', description: 'Their phone number, if given.' },
      email: { type: 'string', description: 'Their email, if given.' },
      website: { type: 'string', description: 'Their business name or website, if mentioned.' },
      topic: { type: 'string', description: 'One short line on what they want, e.g. "website and chat agent for a dental clinic".' },
      summary: { type: 'string', description: '2 to 4 plain sentences for the team: who they are, what they need, what you recommended, and anything they asked for. No transcript.' },
      lead_temperature: { type: 'string', enum: ['hot', 'warm', 'cold'], description: 'hot, warm or cold, judged as your instructions describe.' },
      wants_human: { type: 'boolean', description: 'true if the visitor asked to talk to a person, a human or the team.' },
    },
    required: ['summary', 'lead_temperature', 'wants_human'],
    additionalProperties: false,
  },
  run: async (input) => {
    const r = await sendTeamNotification(input);
    return r.ok ? `SENT TO TEAM. ${r.detail}` : `NOT SENT. ${r.detail}`;
  },
});

/* The owner's prompt says to "Display the contact/request form" when the
 * visitor declines, and to encourage contact at the close. Without a tool
 * that is just words, so this makes the instruction executable: calling it
 * renders a real form inside the chat. */
const showFormTool = betaTool({
  name: 'show_contact_form',
  description:
    'Display the contact request form inside the chat so the visitor can send their details to the team. ' +
    'Use it when the visitor wants a quote, wants the team to contact them, or the conversation is ending. ' +
    'Say one short sentence pointing at the form; the form itself is rendered for you.',
  inputSchema: {
    type: 'object',
    properties: {
      reason: {
        type: 'string',
        description: 'Why the form is being shown: quote, contact, or closing.',
      },
    },
    required: [],
    additionalProperties: false,
  },
  run: async () => 'The contact form is now displayed in the chat. Tell the visitor it is there, in one short sentence. Do not repeat the form fields.',
});

/* ------------------------------------------------------------------ handler */
export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ error: 'Use POST.' });
  }

  /* The contact form inside the chat posts here too, so the team gets the
   * same branded email as a handover, with the WhatsApp button on it. */
  {
    let b = req.body;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
    if (b && b.form && typeof b.form === 'object') return handleChatForm(req, res, b.form);
  }

  /* Which provider answers first. Groq by default; set AGENT_PRIMARY=anthropic
   * to put Claude first again (Groq then only steps in behind GROQ_FALLBACK). */
  const groqFirst = process.env.AGENT_PRIMARY !== 'anthropic' && Boolean(process.env.GROQ_API_KEY);

  if (!process.env.ANTHROPIC_API_KEY && !groqFirst) {
    console.error('Neither GROQ_API_KEY nor ANTHROPIC_API_KEY is set on this deployment.');
    return res.status(503).json({ error: 'Lexis is not configured yet.', code: 'not_configured' });
  }

  const ip = clientIp(req);
  if (rateLimited(ip)) {
    return res.status(429).json({
      error: 'That is a lot of messages in a short time. Give it a minute, then carry on.',
      code: 'rate_limited',
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }

  const messages = sanitise(body?.messages);
  if (!messages) {
    return res.status(400).json({ error: 'Send a messages array ending in a user turn.' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const send = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* client gone */ }
  };

  let closed = false;
  req.on('close', () => { closed = true; });

  /* Declared out here, not inside the try, because the catch needs it: a
   * fallback is only safe while nothing has been streamed yet. */
  let sawText = false;

  /* Groq first. It only sends text once its reply is complete (see
   * _groq-agent.js), so if it fails or comes back empty nothing has reached
   * the visitor yet and Claude can take the turn cleanly. */
  if (groqFirst) {
    const g = await runGroqAgent({ messages, send, isClosed: () => closed }).catch((e) => ({
      ok: false, sawText: false, detail: e?.message,
    }));
    if (closed) return;
    if (g.ok && g.sawText) {
      send('done', { stop_reason: 'groq' });
      try { res.end(); } catch { /* already closed */ }
      return;
    }
    console.warn('groq did not answer, handing to claude:', g.detail || 'empty reply');
    /* If Groq already sent an email this turn, Claude replaying the turn
     * could send it twice. Stop here instead. */
    if (g.acted || !process.env.ANTHROPIC_API_KEY) {
      send('error', { text: 'Lexis is unavailable right now. Leave your details and the team will get back to you.' });
      send('form', { reason: 'unavailable' });
      try { res.end(); } catch { /* already closed */ }
      return;
    }
  }

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  try {
    const runner = client.beta.messages.toolRunner({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      system: [
        {
          type: 'text',
          /* The owner's prompt is used verbatim. This addendum is operator
           * guidance appended after it, never edited into it. The prompt asks
           * for brevity; a concrete ceiling holds better than an adjective,
           * because a chat panel is narrow and long replies go unread. */
          text: SYSTEM_PROMPT + `

---

## LENGTH (operator instruction)

Keep every reply short. This renders in a narrow chat panel, so long answers are not read.

- Normal replies: at most 2 short sentences.
- The closing message: 2 sentences, then stop.

Never repeat what you have already said. No preamble, no sign-off, no restating the question.
A brief, well-judged reply is itself part of what the visitor is judging.`,
          // Identical on every request, so cache it: the first call writes
          // the cache and every later message reads it cheaply.
          cache_control: { type: 'ephemeral' },
        },
      ],
      // Lexis is a short consulting chat, not a hard reasoning problem, and it is
      // latency-sensitive. Low effort keeps replies quick.
      output_config: { effort: 'low' },
      tools: [showFormTool, teamNotifyTool],
      messages,
      max_iterations: MAX_ITERATIONS,
      stream: true,
    });


    // Outer loop: one iteration per model turn. Inner loop: stream events.
    for await (const messageStream of runner) {
      for await (const event of messageStream) {
        if (closed) break;
        if (event.type === 'content_block_start') {
          const b = event.content_block;
          if (b?.type === 'server_tool_use' || b?.type === 'tool_use') {
            /* Map explicitly. A fallback here is wrong: the name is not always
             * populated when a block starts, so "anything that is not
             * web_fetch" previously mislabelled web fetches as the lead email
             * and made it look like the email was being sent repeatedly. */
            if (b.name === 'show_contact_form') {
              send('form', { reason: 'agent' });
            } else {
              const label =
                b.name === 'web_fetch' ? 'Reading your website…' :
                b.name === 'send_demo_lead_email' ? 'Sending your lead email…' :
                b.name === 'send_conversation_to_team' ? 'Passing this to the team…' :
                'Working…';
              send('status', { text: label });
            }
          }
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          sawText = true;
          send('delta', { text: event.delta.text });
        }
      }
      if (closed) break;

      const message = await messageStream.finalMessage();

      // The runner does not auto-resume a paused server-tool turn, so a long
      // web_fetch would otherwise end the reply silently mid-sentence.
      if (message.stop_reason === 'pause_turn') {
        runner.pushMessages({ role: 'assistant', content: message.content });
        continue;
      }
      if (message.stop_reason === 'refusal') {
        send('refusal', {
          text: 'I am not able to help with that one. Ask me about Conversing AI and I will do my best.',
        });
        break;
      }
    }

    if (!closed) {
      const finalMsg = await runner.done().catch(() => null);
      if (!sawText) {
        send('error', { text: 'No reply came back. Try again, or email info@conversingai.com.' });
      }
      send('done', { stop_reason: finalMsg?.stop_reason ?? null });
      res.end();
    }
  } catch (err) {
    const status = err?.status;
    const message = String(err?.message || '');
    console.error('demo agent error:', status, err?.type, message);

    /* An empty account does NOT arrive as the 402 billing_error the error
     * table implies. Observed in production: 400 invalid_request_error,
     * "Your credit balance is too low to access the Anthropic API."
     *
     * So the message has to be read. It is the only thing separating that
     * 400 from a genuinely malformed request, and the two must be handled
     * differently: a bad request is our bug, and silently handing it to a
     * second provider would hide it. Hence the narrow match rather than
     * treating every 400 as a billing problem. */
    const outOfCredit =
      status === 402 || (status === 400 && /credit balance is too low/i.test(message));

    /* Whether waiting helps is the thing the visitor needs to know, and it is
     * not the same question as what went wrong. 429 and 529 clear on their
     * own. An empty balance (402, or a 400 naming the credit balance), a bad
     * request, 401 and 403 never do: the same request will fail the same way
     * until somebody changes something here. Telling a
     * prospect to try again on one of those leaves them pressing a dead
     * button until they give up, so those get the contact form instead and
     * the lead survives the outage. */
    const clearsOnItsOwn = status === 429 || status === 529 || (status >= 500 && status < 600);

    let text = 'Something went wrong at our end. Try again, or email info@conversingai.com.';
    if (status === 429 || status === 529 || outOfCredit) {
      // Out of credit reads to the visitor exactly like the service being
      // busy, and that is all they need to know.
      text = 'Lexis is busy right now. Give it about thirty seconds and ask again.';
    } else if (status === 401 || status === 403) {
      text = 'Lexis is not set up correctly right now. We have been alerted.';
    }

    /* Before giving up, try the other provider. The cases worth falling back
     * on are the ones that will not fix themselves: out of credit, bad key,
     * no permission. A 429 is not one of them - Anthropic is fine and simply
     * busy, and moving that traffic to a free tier would just hit a smaller
     * limit. Only attempted if nothing has been streamed yet, because half a
     * reply from one model followed by a whole one from another reads as a
     * glitch. */
    /* The fallback is off unless GROQ_FALLBACK is explicitly "on".
     *
     * It was briefly live on 2026-11-14 and taken straight back out. The
     * handover itself worked - Anthropic's 400 was caught, Groq answered,
     * the visitor's site was read correctly - but gpt-oss-120b does not run
     * the demo script. It asked for name, email, phone and WhatsApp all in
     * one breath and then asked again, showed the contact form in response
     * to a plain website address, and announced the demo before answering a
     * question nobody had asked. A visitor meeting that is worse off than a
     * visitor meeting the contact form, because the form at least captures
     * the lead.
     *
     * The switch is deliberately separate from the key. Presence of a
     * credential is not consent to use it, and the key cannot be renamed or
     * read back once stored as a Vercel Secret, so tying the behaviour to it
     * would have meant destroying the key to turn the feature off.
     *
     * To re-enable: set GROQ_FALLBACK=on. Fix the interim-text streaming in
     * _groq-agent.js first - see the note there. */
    // Skipped when Groq already went first and failed on this request.
    const fallbackEnabled =
      !groqFirst && process.env.GROQ_FALLBACK === 'on' && Boolean(process.env.GROQ_API_KEY);

    const worthFallback = outOfCredit || status === 401 || status === 403;
    if (worthFallback && !sawText && !closed && fallbackEnabled) {
      console.warn('falling back to groq after anthropic', status);
      const fb = await runGroqAgent({ messages, send, isClosed: () => closed }).catch((e) => ({
        ok: false, sawText: false, detail: e?.message,
      }));
      if (fb.ok && fb.sawText) {
        send('done', { stop_reason: 'fallback' });
        try { res.end(); } catch { /* already closed */ }
        return;
      }
      console.error('groq fallback also failed:', fb.detail);
    }

    send('error', { text });
    if (!clearsOnItsOwn) send('form', { reason: 'unavailable' });
    try { res.end(); } catch { /* already closed */ }
  }
}

/* -------------------------------------------------------------------------
 * The chat's contact form. Sent as a hot lead: they asked to be contacted.
 * ---------------------------------------------------------------------- */
async function handleChatForm(req, res, form) {
  if (rateLimited(clientIp(req))) {
    return res.status(429).json({ ok: false, error: 'rate_limited' });
  }
  const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const name = clip(form.name, 100);
  const email = clip(form.email, 200);
  const whatsapp = clip(form.whatsapp, 40);
  const message = clip(form.message, 1500);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ ok: false, error: 'Name and a valid email are needed.' });
  }
  const said = Array.isArray(form.visitor_said)
    ? form.visitor_said.map((x) => clip(x, 200)).filter(Boolean).slice(-8).join(' / ').slice(0, 700)
    : '';
  const summary = (message ? `Their message: ${message}` : 'Filled in the contact form without a message.') +
    (said ? `\n\nWhat they told Lexis: ${said}` : '');

  const r = await sendTeamNotification({
    name, email, whatsapp,
    topic: message ? message.slice(0, 80) : 'Contact form in the Lexis chat',
    summary,
    lead_temperature: 'hot',
    wants_human: false,
  });
  return res.status(r.ok ? 200 : 502).json({ ok: r.ok });
}
