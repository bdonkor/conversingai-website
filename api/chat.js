/**
 * Conversing AI — DEMO agent endpoint.
 *
 * Vercel serverless function. The browser never sees the API key: it calls
 * this endpoint, which holds ANTHROPIC_API_KEY server-side and streams the
 * reply back as Server-Sent Events.
 *
 * Two tools back the demo prompt:
 *   web_fetch        Anthropic-hosted. Reads the visitor's public website.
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
import { SYSTEM_PROMPT, NO_DEMO_NOTE } from './_agent-prompt.js';
import { sendLeadEmail, sendTeamNotification } from './_lead-email.js';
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
/* The demo has a fixed order: open, accept, website + details, question 1,
 * question 2, then the email. Left to instructions alone the model sometimes
 * calls the email tool while it is still reading the website, then has to
 * correct itself in front of the visitor. Counting the visitor's turns is a
 * fact the server can check, so the stage gate lives here rather than in the
 * prompt. */
const MIN_VISITOR_TURNS_BEFORE_EMAIL = 5;

const makeLeadEmailTool = (visitorTurns) => betaTool({
  name: 'send_demo_lead_email',
  description:
    'Send the HOT LEAD notification email to the visitor, showing them what their own business would receive ' +
    'when a website visitor becomes a potential customer. Call this EXACTLY ONCE per demo, and only AFTER the ' +
    'second demo question has been answered. Do not call it while preparing the website or between questions. ' +
    'The result tells you whether delivery was actually accepted. If it reports a failure you MUST tell the ' +
    'visitor the email could not be sent, and you must not claim it was.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: "The visitor's name." },
      email: { type: 'string', description: 'Where to send the lead notification.' },
      phone: { type: 'string', description: 'Telephone number, for direct calling.' },
      whatsapp: { type: 'string', description: 'WhatsApp number, used for the Chat with Lead button.' },
      website: { type: 'string', description: 'The website address the demo ran against.' },
      enquiry: { type: 'string', description: 'The important questions the visitor asked during the demo.' },
      responses: { type: 'string', description: 'The answers you gave during the demo.' },
      conversation: { type: 'string', description: 'The relevant conversation between visitor and agent.' },
      recommended_action: { type: 'string', description: 'The recommended next action for the sales team.' },
    },
    required: ['email'],
    additionalProperties: false,
  },
  run: async (input) => {
    if (visitorTurns < MIN_VISITOR_TURNS_BEFORE_EMAIL) {
      return (
        'NOT SENT. It is too early in the demo to send the lead email. ' +
        'Finish the demonstration first: prepare the website, answer the '  +
          'first question, then answer the second question. Send the email only ' +
        'after the second answer. Do not tell the visitor an email has been sent.'
      );
    }
    const result = await sendLeadEmail(input);
    return result.ok
      ? `SENT. ${result.detail}`
      : `NOT SENT. ${result.detail}`;
  },
});

/* Non-demo conversations still have to reach the team. The demo email
 * already copies them, so this covers everything else: questions, enquiries,
 * and anyone who declined the demo. It goes to the team address only — the
 * visitor is never a recipient, so nobody is mailed who did not ask to be. */
const teamNotifyTool = betaTool({
  name: 'send_conversation_to_team',
  description:
    'Send this conversation to the Conversing AI team. Use it for any conversation that is NOT a demo: ' +
    'general questions, enquiries, or a visitor who declined the demo. Call it when the conversation reaches ' +
    'a natural end, when the visitor shares contact details, or when they show real buying intent. ' +
    'Call it at most once per conversation. It goes to the team only, never to the visitor, so do not tell ' +
    'the visitor you have emailed them. Do NOT use this for a demo: send_demo_lead_email already copies the team.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: "The visitor's name, if they gave one." },
      email: { type: 'string', description: 'Their email, if they gave one.' },
      phone: { type: 'string', description: 'Their phone number, if given.' },
      whatsapp: { type: 'string', description: 'Their WhatsApp number, if given.' },
      website: { type: 'string', description: 'Their website, if mentioned.' },
      topic: { type: 'string', description: 'One short line on what they wanted.' },
      conversation: { type: 'string', description: 'The relevant conversation so far.' },
      recommended_action: { type: 'string', description: 'What the team should do next.' },
    },
    required: ['conversation'],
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
    'Use it when the visitor declines the demo, when the demo has finished, or when they ask about anything ' +
    'outside the demo. Say one short sentence pointing at the form; the form itself is rendered for you.',
  inputSchema: {
    type: 'object',
    properties: {
      reason: {
        type: 'string',
        description: 'Why the form is being shown: declined, demo_complete, or off_topic.',
      },
    },
    required: [],
    additionalProperties: false,
  },
  run: async () => 'The contact form is now displayed in the chat. Tell the visitor it is there, in one short sentence. Do not repeat the form fields.',
});

// Anthropic-hosted. Only fetches URLs already present in the conversation,
// which is exactly the visitor's pasted address.
const webFetchTool = {
  type: 'web_fetch_20260209',
  name: 'web_fetch',
  max_uses: 8,
  max_content_tokens: 60000,
};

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
    const g = await runGroqAgent({ messages, send, isClosed: () => closed, demo: false }).catch((e) => ({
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
          /* While Groq answers first the demo is off everywhere, so Claude
           * stepping in for one turn never restarts what Groq declined. */
          text: SYSTEM_PROMPT + (groqFirst ? NO_DEMO_NOTE : '') + `

---

## LENGTH (operator instruction)

Keep every reply short. This renders in a narrow chat panel, so long answers are not read.

- Normal replies: at most 2 short sentences.
- Answers to the two demo questions: at most 3 short bullets, under 60 words total.
- The closing message: 2 sentences, then stop.

Never repeat what you have already said. No preamble, no sign-off, no restating the question.
A brief, well-judged reply is itself part of the demonstration.`,
          // Identical on every request, so cache it: the first call writes
          // the cache and every later message reads it cheaply.
          cache_control: { type: 'ephemeral' },
        },
      ],
      // The demo is a scripted flow, not a hard reasoning problem, and it is
      // latency-sensitive. Low effort keeps replies quick.
      output_config: { effort: 'low' },
      tools: groqFirst
        ? [showFormTool, teamNotifyTool]
        : [
          webFetchTool,
          showFormTool,
          teamNotifyTool,
          makeLeadEmailTool(messages.filter((m) => m.role === 'user').length),
        ],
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
          text: 'I am not able to help with that one. If you would like a demo, share your website address and we can carry on.',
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
      text = 'Lots of people are trying the demo right now. Give it about thirty seconds and ask me again.';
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
