// Hallie's brain — one place that talks to whatever LLMs power her.
//
// Speaks the OpenAI chat-completions format. Providers are tried in order
// and each model is its own candidate, so a rate limit, an exhausted free
// quota, a model that doesn't do tools, or a timeout just moves on to the
// next one instead of failing the chat:
//   1. xAI Grok                 (needs XAI_API_KEY)
//   2. OpenRouter free models   (needs OPENROUTER_API_KEY)
//   3. Groq models              (HALLIE_LLM_KEY or GROQ_API_KEY)
//
// Overrides (all optional): HALLIE_XAI_MODELS / HALLIE_OPENROUTER_MODELS /
// HALLIE_GROQ_MODELS (comma-separated, best first). Setting HALLIE_LLM_URL
// swaps everything for ONE custom OpenAI-compatible endpoint.
//
// The default Groq model is openai/gpt-oss-120b, not Llama 3.3 70B — Llama's
// chat-tuning kept softening blunt drafts even after the prompt explicitly
// told it not to; that's a model-level bias prompting alone couldn't fully
// override.

import { assertUsRuntime, assertPiiEgressAllowed, isVerifiedUsHost } from '@/lib/us-residency';

const XAI_URL = process.env.HALLIE_XAI_URL ?? 'https://api.x.ai/v1/chat/completions';
const OPENROUTER_URL = process.env.HALLIE_OPENROUTER_URL ?? 'https://openrouter.ai/api/v1/chat/completions';
const GROQ_URL = process.env.HALLIE_GROQ_URL ?? 'https://api.groq.com/openai/v1/chat/completions';

const list = (value, fallback) => (value ? value.split(',') : fallback).map((s) => s.trim()).filter(Boolean);

const XAI_MODELS = list(process.env.HALLIE_XAI_MODELS, [
  'grok-4-0709',
  'grok-3',
]);
const OPENROUTER_MODELS = list(process.env.HALLIE_OPENROUTER_MODELS, [
  'openrouter/free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'minimax/minimax-m3.1-flash:free',
]);
const GROQ_MODELS = [...new Set([
  process.env.HALLIE_LLM_MODEL ?? 'openai/gpt-oss-120b',
  ...list(process.env.HALLIE_GROQ_MODELS, ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b']),
])];

const PER_CALL_TIMEOUT_MS = 25_000;
const TOTAL_BUDGET_MS = 55_000;
const MAX_RATE_LIMIT_WAIT_S = 12;

const groqKey = () => process.env.HALLIE_LLM_KEY ?? process.env.GROQ_API_KEY;
const xaiKey = () => process.env.XAI_API_KEY;

export function hallieLLMConfigured() {
  return Boolean(
    process.env.HALLIE_LLM_URL
      ? groqKey()
      : (xaiKey() || process.env.OPENROUTER_API_KEY || groqKey())
  );
}

const GOOGLE_HOST = /(^|\.)(google|googleapis|googleusercontent|gstatic|gemini)\.[a-z.]+$/i;
function isGoogle({ model, url }) {
  if (/^google\//i.test(model ?? '')) return true;
  try { return GOOGLE_HOST.test(new URL(url).hostname); } catch { return false; }
}

function candidates(prefer) {
  // US-only PII policy: chat content is personal information, so only
  // providers whose host is listed in US_ONLY_VERIFIED_HOSTS are used, and
  // only from a US runtime. OpenRouter is excluded outright because it
  // routes to third-party providers whose location we cannot verify.
  assertUsRuntime();
  return allCandidates(prefer)
    .filter((c) => !isGoogle(c))
    .filter((c) => !c.name.startsWith('openrouter:'))
    .filter((c) => isVerifiedUsHost(c.url));
}

function allCandidates(prefer) {
  if (process.env.HALLIE_LLM_URL) {
    return [{ name: 'custom', url: process.env.HALLIE_LLM_URL, key: groqKey(), model: process.env.HALLIE_LLM_MODEL ?? GROQ_MODELS[0] }];
  }
  const xai = xaiKey()
    ? XAI_MODELS.map((model) => ({
        name: `xai:${model}`, url: XAI_URL, key: xaiKey(), model,
      }))
    : [];
  const or = process.env.OPENROUTER_API_KEY
    ? OPENROUTER_MODELS.map((model) => ({
        name: `openrouter:${model}`, url: OPENROUTER_URL, key: process.env.OPENROUTER_API_KEY, model,
        headers: { 'HTTP-Referer': 'https://tjbmanagementinc.com', 'X-Title': 'Hallie' },
      }))
    : [];
  const groq = groqKey()
    ? GROQ_MODELS.map((model) => ({ name: `groq:${model}`, url: GROQ_URL, key: groqKey(), model }))
    : [];

  if (prefer === 'xai') return [...xai, ...or, ...groq];
  if (prefer === 'groq') return [...groq, ...xai, ...or];
  return [...or, ...xai, ...groq]; // default: openrouter first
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

async function requestCompletion(body, { prefer = 'openrouter', usable = () => true } = {}) {
  const cands = candidates(prefer);
  if (!cands.length) throw new Error('No US-verified LLM provider available — set US_ONLY_VERIFIED_HOSTS (see docs/us-data-residency.md)');
  const started = Date.now();
  const deadline = started + TOTAL_BUDGET_MS;
  const errors = [];

  for (let pass = 0; pass < 2; pass++) {
    let allRateLimited = true;
    let shortestRetry = Infinity;
    for (const c of cands) {
      const left = deadline - Date.now();
      if (left < 2000) break;
      try {
        const res = await fetch(c.url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${c.key}`, 'Content-Type': 'application/json', ...c.headers },
          body: JSON.stringify({ model: c.model, ...body }),
          signal: AbortSignal.timeout(Math.min(PER_CALL_TIMEOUT_MS, left)),
        });
        const data = await res.json().catch(() => null);
        const message = data?.choices?.[0]?.message;
        if (res.ok && message && usable(message)) {
          if (errors.length) console.warn(`[llm] answered by ${c.name} after: ${errors.join(' | ')}`);
          await observe({
            ok: true, provider: c.name, ms: Date.now() - started, tried: errors.length + 1,
            tokensIn: data.usage?.prompt_tokens, tokensOut: data.usage?.completion_tokens,
          });
          return data;
        }
        const why = res.ok ? 'empty or unusable reply' : (data?.error?.message ?? `HTTP ${res.status}`);
        errors.push(`${c.name}: ${res.status} ${String(why).slice(0, 160)}`);
        if (res.status === 429) {
          const wait = Number(res.headers.get('retry-after'));
          if (wait > 0) shortestRetry = Math.min(shortestRetry, wait);
        } else {
          allRateLimited = false;
        }
      } catch (err) {
        allRateLimited = false;
        errors.push(`${c.name}: ${err?.name === 'TimeoutError' ? 'timed out' : err?.message ?? 'network error'}`);
      }
    }
    if (pass === 0 && allRateLimited && shortestRetry <= MAX_RATE_LIMIT_WAIT_S && Date.now() + shortestRetry * 1000 < deadline) {
      await sleep(Math.max(shortestRetry, 1) * 1000);
      continue;
    }
    break;
  }
  await observe({ ok: false, ms: Date.now() - started, tried: errors.length });
  throw new Error(`All LLM providers failed — ${errors.join(' | ')}`);
}

export async function callHallieLLM(messages, { maxTokens = 400, prefer = 'groq' } = {}) {
  const data = await requestCompletion(
    { max_tokens: maxTokens, messages },
    { prefer, usable: (m) => typeof m.content === 'string' && m.content.trim() },
  );
  return data.choices[0].message.content.trim();
}

export async function callHallieLLMWithTools(messages, tools, { maxTokens = 800 } = {}) {
  const data = await requestCompletion(
    { max_tokens: maxTokens, messages, tools, tool_choice: 'auto' },
    { prefer: 'openrouter', usable: (m) => (typeof m.content === 'string' && m.content.trim()) || (Array.isArray(m.tool_calls) && m.tool_calls.length) },
  );
  const message = data.choices[0].message;
  return {
    content: typeof message.content === 'string' ? message.content.trim() : '',
    tool_calls: Array.isArray(message.tool_calls) ? message.tool_calls : [],
  };
}

// TikTok Business Messaging uses a separate, single-provider path. It is
// disabled until the endpoint's US-only processing, storage, support access,
// and subprocessor posture have been independently verified and documented.
// This intentionally has no fallback to xAI, OpenRouter, Groq, or other vendors.
export function hallieTikTokLLMConfigured() {
  return process.env.HALLIE_USDS_LLM_US_ONLY_VERIFIED === 'true'
    && Boolean(process.env.HALLIE_USDS_LLM_URL && process.env.HALLIE_USDS_LLM_API_KEY);
}

export async function callHallieTikTokLLM(messages, { maxTokens = 400 } = {}) {
  if (!hallieTikTokLLMConfigured()) {
    throw new Error('TikTok AI processing is disabled pending US-only provider verification');
  }
  assertPiiEgressAllowed(process.env.HALLIE_USDS_LLM_URL);

  const response = await fetch(process.env.HALLIE_USDS_LLM_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.HALLIE_USDS_LLM_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.HALLIE_USDS_LLM_MODEL,
      max_tokens: maxTokens,
      messages,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!response.ok) {
    // Do not include provider response bodies: they may echo user content.
    throw new Error(`Verified TikTok LLM endpoint returned HTTP ${response.status}`);
  }

  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content;
  if (typeof reply !== 'string' || !reply.trim()) {
    throw new Error('Verified TikTok LLM endpoint returned an empty response');
  }
  return reply.trim();
}
