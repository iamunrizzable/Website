// Hallie's brain: ONE approved inference endpoint, no fallbacks.
//
// US-only PII policy (USDS / CFIUS review): chat content is personal
// information, so every call goes to a single OpenAI-compatible endpoint
// (a US-hosted Llama deployment) that has been verified as US-only
// processing. There is deliberately NO fallback to any other provider: a
// failed call fails the chat rather than sending content somewhere
// unverified.
//
// Required env (all three, no defaults):
//   HALLIE_LLM_URL    full chat-completions URL of the approved endpoint
//   HALLIE_LLM_KEY    bearer key for that endpoint
//   HALLIE_LLM_MODEL  model id the endpoint serves (a Llama model)
// The endpoint host must also be listed in US_ONLY_VERIFIED_HOSTS, and the
// function must run in a US region (see lib/us-residency.js).
// TikTok Business Messaging additionally requires
// HALLIE_USDS_LLM_US_ONLY_VERIFIED=true (set only once the evidence register
// shows the endpoint verified: `npm run verify:us -- --enable-tiktok`).

import { assertPiiEgressAllowed } from '@/lib/us-residency';

const PER_CALL_TIMEOUT_MS = 25_000;
const MAX_RATE_LIMIT_WAIT_S = 8;

const cfg = () => ({
  url: process.env.HALLIE_LLM_URL,
  key: process.env.HALLIE_LLM_KEY,
  model: process.env.HALLIE_LLM_MODEL,
});

export function hallieLLMConfigured() {
  const { url, key, model } = cfg();
  return Boolean(url && key && model);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function observe(outcome) {
  try {
    const { recordLLMOutcome } = await import('@/lib/tokens');
    await recordLLMOutcome(outcome);
  } catch {
    /* logging is best-effort */
  }
}

async function requestCompletion(body, { usable = () => true } = {}) {
  if (!hallieLLMConfigured()) {
    throw new Error('No approved LLM endpoint configured (HALLIE_LLM_URL / HALLIE_LLM_KEY / HALLIE_LLM_MODEL)');
  }
  const { url, key, model } = cfg();
  // Fails closed: non-US runtime or unverified host -> throws before any request.
  assertPiiEgressAllowed(url);

  const started = Date.now();
  let failure = 'unknown';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, ...body }),
        signal: AbortSignal.timeout(PER_CALL_TIMEOUT_MS),
      });
      const data = await res.json().catch(() => null);
      const message = data?.choices?.[0]?.message;
      if (res.ok && message && usable(message)) {
        await observe({
          ok: true, provider: 'llama-endpoint', ms: Date.now() - started, tried: attempt + 1,
          tokensIn: data.usage?.prompt_tokens, tokensOut: data.usage?.completion_tokens,
        });
        return data;
      }
      // Never include response bodies in errors/logs: they may echo user content.
      failure = res.ok ? 'empty or unusable reply' : `HTTP ${res.status}`;
      if (res.status === 429 && attempt === 0) {
        const wait = Number(res.headers.get('retry-after'));
        if (wait > 0 && wait <= MAX_RATE_LIMIT_WAIT_S) { await sleep(wait * 1000); continue; }
      }
      break;
    } catch (err) {
      failure = err?.name === 'TimeoutError' ? 'timed out' : 'network error';
      break;
    }
  }
  await observe({ ok: false, ms: Date.now() - started, tried: 1 });
  throw new Error(`Approved LLM endpoint failed: ${failure}`);
}

// `prefer` is accepted for call-site compatibility and ignored: there is only one endpoint.
export async function callHallieLLM(messages, { maxTokens = 400 } = {}) {
  const data = await requestCompletion(
    { max_tokens: maxTokens, messages },
    { usable: (m) => typeof m.content === 'string' && m.content.trim() },
  );
  return data.choices[0].message.content.trim();
}

export async function callHallieLLMWithTools(messages, tools, { maxTokens = 800 } = {}) {
  const data = await requestCompletion(
    { max_tokens: maxTokens, messages, tools, tool_choice: 'auto' },
    { usable: (m) => (typeof m.content === 'string' && m.content.trim()) || (Array.isArray(m.tool_calls) && m.tool_calls.length) },
  );
  const message = data.choices[0].message;
  return {
    content: typeof message.content === 'string' ? message.content.trim() : '',
    tool_calls: Array.isArray(message.tool_calls) ? message.tool_calls : [],
  };
}

// TikTok Business Messaging: same single endpoint, plus an explicit switch that
// may only be turned on after the US-only evidence has been recorded.
export function hallieTikTokLLMConfigured() {
  return process.env.HALLIE_USDS_LLM_US_ONLY_VERIFIED === 'true' && hallieLLMConfigured();
}

export async function callHallieTikTokLLM(messages, { maxTokens = 400 } = {}) {
  if (!hallieTikTokLLMConfigured()) {
    throw new Error('TikTok AI processing is disabled pending US-only provider verification');
  }
  return callHallieLLM(messages, { maxTokens });
}
