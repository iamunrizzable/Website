// @upstash/redis 1.41.1+ returns a hash field literally named "__proto__" as a
// normal property, so spreading an hgetall() result ({ ...raw }) could carry it
// along. Every hgetall() reader goes through these helpers, which drop the keys
// that can reach an object's prototype — both in the hash and in each value.
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

// Copy of an hgetall() result without unsafe field names.
export function safeHash(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw ?? {})) if (!UNSAFE.has(k)) out[k] = v;
  return out;
}

// A stored value (JSON string or already-parsed object) without unsafe keys.
export function safeValue(v) {
  if (typeof v === 'string') return JSON.parse(v, (k, val) => (UNSAFE.has(k) ? undefined : val));
  if (v && typeof v === 'object') return JSON.parse(JSON.stringify(v), (k, val) => (UNSAFE.has(k) ? undefined : val));
  return v;
}
