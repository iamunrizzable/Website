// Central US-only PII guard (USDS / CFIUS review).
//
// Rules enforced in code:
//  1. PII-handling server work must run in a US Vercel region.
//  2. PII may only be sent to hosts on an explicit, reviewed allowlist.
// Anything not verified fails closed. Add a host here only after it is
// documented as US-only in docs/us-data-residency.md.

const US_REGIONS = new Set(['iad1', 'cle1', 'sfo1', 'pdx1', 'dev1']); // dev1 = local `vercel dev`

export function runtimeIsUs() {
  const r = process.env.VERCEL_REGION;
  if (!r) return process.env.NODE_ENV !== 'production'; // local dev only
  return US_REGIONS.has(r);
}

export function assertUsRuntime() {
  if (!runtimeIsUs()) {
    throw new Error('US-only PII policy: refusing to process in non-US region');
  }
}

// Hosts verified (in docs/us-data-residency.md) as US-only for PII traffic.
const VERIFIED_PII_HOSTS = new Set(
  (process.env.US_ONLY_VERIFIED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
);

export function isVerifiedUsHost(url) {
  try { return VERIFIED_PII_HOSTS.has(new URL(url).hostname.toLowerCase()); } catch { return false; }
}

export function assertPiiEgressAllowed(url) {
  assertUsRuntime();
  if (!isVerifiedUsHost(url)) {
    throw new Error('US-only PII policy: destination host is not verified US-only');
  }
}
