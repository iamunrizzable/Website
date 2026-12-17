// Deploy/CI check: node scripts/verify-us-residency.mjs [--enable-tiktok]
// Fails (exit 1) if US-only residency prerequisites are not met.
import fs from 'node:fs';
const fail = []; const ok = [];
const check = (c, m) => (c ? ok : fail).push(m);

const vj = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
check(Array.isArray(vj.regions) && vj.regions.length > 0 && vj.regions.every((r) => ['iad1', 'cle1', 'sfo1', 'pdx1'].includes(r)), 'vercel.json pins US-only function regions');

const ev = JSON.parse(fs.readFileSync('docs/us-residency-evidence.json', 'utf8'));
const hosts = (process.env.US_ONLY_VERIFIED_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean);
for (const h of hosts) {
  const e = ev.verified_hosts?.[h];
  check(e?.status === 'verified' && Array.isArray(e.evidence) && e.evidence.length > 0, `host ${h} has recorded evidence`);
}

// Source must not hardcode non-approved PII-bearing LLM endpoints outside the gated module.
const src = fs.readFileSync('lib/hallie-llm.js', 'utf8');
check(/assertPiiEgressAllowed\(url\)/.test(src), 'LLM calls pass the US egress guard');
check(!/api\.x\.ai|openrouter\.ai|api\.groq\.com|XAI_API_KEY|OPENROUTER_API_KEY|GROQ_API_KEY/.test(src), 'no non-approved provider endpoints or keys in LLM module');

if (process.argv.includes('--enable-tiktok')) {
  for (const k of ['redis', 'blob_backups', 'logs_drains', 'email', 'relay_vm']) {
    check(ev.services[k]?.status === 'verified', `service ${k} verified`);
  }
  check(ev.ai_provider.status === 'verified' && ev.ai_provider.evidence.length >= 4, 'AI provider verified with all required documents');
  check(process.env.HALLIE_USDS_LLM_US_ONLY_VERIFIED === 'true', 'HALLIE_USDS_LLM_US_ONLY_VERIFIED set');
}
ok.forEach((m) => console.log('PASS', m)); fail.forEach((m) => console.log('FAIL', m));
process.exit(fail.length ? 1 : 0);
