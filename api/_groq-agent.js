/**
 * Lexis, on Groq.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * This is the fallback, not the main path. api/chat.js tries Anthropic first
 * and comes here when that fails in a way retrying will not fix — which in
 * practice means the account is out of credit.
 *
 * Three differences from the Anthropic path, all forced by what Groq offers:
 *
 *   1. Reading the visitor's site. Anthropic's web_fetch runs on their
 *      servers; Groq's built-in browser_search cannot visit a given URL. So
 *      the fetching is ours, via _fetch-site.js, and so is the SSRF problem
 *      that comes with it.
 *   2. The tool loop. There is no tool runner here, so the request ->
 *      execute -> resend cycle is written out.
 *   3. Tool call arguments arrive as streamed JSON fragments that have to be
 *      reassembled before they parse.
 *
 * What is deliberately identical is the event stream: delta, status, form,
 * error, done. js/chat-widget.js cannot tell which provider answered, and
 * does not need to.
 *
 * Text is held back until an iteration makes no tool calls, and only that
 * final text is sent. Claude stays quiet before a tool call; gpt-oss-120b
 * does not, and when every iteration streamed (2026-11-14) the visitor saw
 * four questions run together in one reply, then repeated. Fixed 2026-12-22.
 * ──────────────────────────────────────────────────────────────────────────
 */
import Groq from 'groq-sdk';
import { SYSTEM_PROMPT } from './_agent-prompt.js';
import { sendTeamNotification } from './_lead-email.js';

/* openai/gpt-oss-120b is Groq's current Production model for this job.
 *
 * It replaced llama-3.3-70b-versatile, which Groq stopped serving to free and
 * developer tiers on 2026-08-16 - the live API answered a request for it with
 * 404 model_not_found. The other listed replacement, qwen/qwen3.6-27b, is
 * still marked Preview, so it is not something to put under a customer demo.
 *
 * Llama was originally chosen because the gpt-oss models do not do parallel
 * tool calls. That turned out not to matter: the loop below runs tool calls
 * sequentially regardless, and the demo issues them one at a time.
 *
 * GROQ_MODEL overrides this without a deploy, which is the lever to pull when
 * this one is retired too. */
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const MAX_OUTPUT_TOKENS = 700;
const MAX_ITERATIONS = 12;

/* OpenAI-shaped tool definitions. Same names, descriptions and fields as the
 * Anthropic ones in chat.js, so the prompt needs no variant: it refers to
 * these tools by name and the names have not moved. */
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'show_contact_form',
      description:
        'Display the contact request form inside the chat so the visitor can send their details to the team. ' +
        'Use it when the visitor wants a quote, wants the team to contact them, or the conversation is ending. ' +
        'Say one short sentence pointing at the form.',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: ['string', 'null'], description: 'quote, contact, or closing.' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_conversation_to_team',
      description:
        'Hand this conversation to the Conversing AI team by email, with a short summary, a lead temperature ' +
        'and a WhatsApp button for the team. Call it when the visitor asks to talk to a person, when they share ' +
        'contact details, when they show real buying intent, or when the conversation reaches a natural end. ' +
        'Normally once per conversation; call again only if the visitor later asks for a person. It goes to the ' +
        'team only, never to the visitor, so do not tell the visitor you have emailed them.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: ['string', 'null'], description: "The visitor's name, if given." },
          whatsapp: { type: ['string', 'null'], description: 'Their WhatsApp number exactly as given. The team taps a button that opens WhatsApp with this number.' },
          phone: { type: ['string', 'null'], description: 'Their phone number, if given.' },
          email: { type: ['string', 'null'], description: 'Their email, if given.' },
          website: { type: ['string', 'null'], description: 'Their business name or website, if mentioned.' },
          topic: { type: ['string', 'null'], description: 'One short line on what they want, e.g. "website and chat agent for a dental clinic".' },
          summary: { type: 'string', description: '2 to 4 plain sentences for the team: who they are, what they need, what you recommended, and anything they asked for. No transcript.' },
          lead_temperature: { type: 'string', enum: ['hot', 'warm', 'cold'], description: 'hot, warm or cold, judged as your instructions describe.' },
          wants_human: { type: 'boolean', description: 'true if the visitor asked to talk to a person, a human or the team.' },
        },
        required: ['summary', 'lead_temperature', 'wants_human'],
      },
    },
  },
];

const STATUS_LABEL = {
  send_conversation_to_team: 'Passing this to the team…',
};

/** Run one tool. Never throws: the model gets a sentence either way. */
async function runTool(name, args, ctx) {
  switch (name) {
    case 'show_contact_form':
      ctx.send('form', { reason: args.reason || 'agent' });
      return 'The contact form is now displayed in the chat. Tell the visitor it is there, in one short sentence.';
    case 'send_conversation_to_team': {
      // drop empty values the model sends for things the visitor never gave
      const clean = Object.fromEntries(Object.entries(args || {})
        .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '' && !/^(null|none|n\/a|-)$/i.test(String(v).trim())));
      const r = await sendTeamNotification(clean);
      if (r.ok) ctx.acted = true;
      return r.ok ? `SENT TO TEAM. ${r.detail}` : `NOT SENT. ${r.detail}`;
    }
    default:
      return `Unknown tool: ${name}`;
  }
}

/**
 * Stream a reply from Groq, running tools until it is done talking.
 *
 * @param {object}   opts
 * @param {Array}    opts.messages  conversation so far, already sanitised
 * @param {Function} opts.send      (event, data) => void — the SSE writer
 * @param {Function} opts.isClosed  () => boolean — has the visitor left
 * @returns {Promise<{ok: boolean, sawText: boolean, acted?: boolean, detail?: string}>}
 */
export async function runGroqAgent({ messages, send, isClosed }) {
  if (!process.env.GROQ_API_KEY) {
    return { ok: false, sawText: false, detail: 'GROQ_API_KEY is not set' };
  }

  // GROQ_BASE_URL is honoured so a regional or proxied endpoint can be used
  // without a code change; unset, the SDK uses Groq's default.
  const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY,
    ...(process.env.GROQ_BASE_URL ? { baseURL: process.env.GROQ_BASE_URL } : {}),
  });

  const ctx = {
    send,
    acted: false,   // an email went out; the caller must not replay this turn elsewhere
    visitorTurns: messages.filter((m) => m.role === 'user').length,
  };

  /* The owner's prompt verbatim, plus the same length instruction the
   * Anthropic path appends, plus one line this path needs: there is no
   * hosted fetcher here, so the model has to be told which tool reads a site. */
  const system =
    SYSTEM_PROMPT +
    `

---

## LENGTH (operator instruction)

Keep every reply short. This renders in a narrow chat panel, so long answers are not read.

- Normal replies: at most 2 short sentences.
- The closing message: 2 sentences, then stop.

Never repeat what you have already said. No preamble, no sign-off, no restating the question.`;

  const convo = [
    { role: 'system', content: system },
    ...messages.map((m) => ({
      role: m.role,
      content: typeof m.content === 'string'
        ? m.content
        : (m.content || []).map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim(),
    })),
  ];

  let sawText = false;
  let toolRetries = 1;

  for (let turn = 0; turn < MAX_ITERATIONS; turn++) {
    if (isClosed()) break;

    let stream;
    try {
      stream = await groq.chat.completions.create({
        model: GROQ_MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.6,
        messages: convo,
        tools: TOOLS,
        tool_choice: 'auto',
        stream: true,
      });
    } catch (err) {
      console.error('groq error:', err?.status, err?.message);
      return { ok: false, sawText, acted: ctx.acted, detail: `groq ${err?.status ?? ''} ${err?.message ?? ''}`.trim() };
    }

    let text = '';
    /* Tool calls stream in fragments: the name arrives once, the arguments in
     * pieces, keyed by index. Collect them before trying to parse anything. */
    const pending = new Map();
    const announced = new Set();

    try {
    for await (const chunk of stream) {
      if (isClosed()) break;
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) continue;

      // Held back, not streamed: only a reply that makes no tool call is
      // meant for the visitor (see the note at the top of this file).
      if (delta.content) text += delta.content;

      for (const call of delta.tool_calls || []) {
        const i = call.index ?? 0;
        if (!pending.has(i)) pending.set(i, { id: '', name: '', args: '' });
        const slot = pending.get(i);
        if (call.id) slot.id = call.id;
        if (call.function?.name) slot.name += call.function.name;
        if (call.function?.arguments) slot.args += call.function.arguments;

        // tell the visitor what is happening, once per call
        if (slot.name && !announced.has(i)) {
          announced.add(i);
          if (slot.name !== 'show_contact_form' && STATUS_LABEL[slot.name]) {
            send('status', { text: STATUS_LABEL[slot.name] });
          }
        }
      }
    }
    } catch (err) {
      /* Groq checks tool arguments itself and fails the whole stream when
       * the model gets them wrong. That is usually a one-off: try once more. */
      const msg = String(err?.message || '');
      if (toolRetries > 0 && /tool call validation|parse tool call|tool_use_failed/i.test(msg)) {
        toolRetries--;
        console.warn('groq tool call rejected, retrying:', msg.slice(0, 300));
        turn--;
        continue;
      }
      throw err;
    }
    if (isClosed()) break;

    const calls = [...pending.values()].filter((c) => c.name);
    if (!calls.length) {
      // the model finished talking: this is the reply the visitor sees
      if (text.trim()) {
        sawText = true;
        send('delta', { text });
      }
      return { ok: true, sawText, acted: ctx.acted };
    }

    // record the assistant turn exactly as the API expects it back
    convo.push({
      role: 'assistant',
      content: text || null,
      tool_calls: calls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.args || '{}' },
      })),
    });

    for (const call of calls) {
      let args = {};
      try {
        args = JSON.parse(call.args || '{}');
      } catch {
        // a truncated or malformed argument blob is the model's problem to
        // recover from, so hand it back rather than guessing what was meant
        convo.push({
          role: 'tool',
          tool_call_id: call.id,
          content: 'Your tool arguments were not valid JSON. Try the call again with valid JSON.',
        });
        continue;
      }
      const result = await runTool(call.name, args, ctx);
      convo.push({ role: 'tool', tool_call_id: call.id, content: String(result) });
    }
  }

  return { ok: true, sawText, acted: ctx.acted };
}
