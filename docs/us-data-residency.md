# US-only PII: data-flow inventory and remediation plan

Status: DRAFT for USDS VAQ / CFIUS review. Not legal advice. Counsel must confirm what "US-only" must cover (storage, processing, support/admin access, subprocessors, backups, logs).
Verified = confirmed from code or Vercel API in this repo/account. Unverified = needs owner evidence (vendor console, contract, DPA).

## Data-flow table

| # | PII | System | Vendor / location | US-only status | Action |
|---|-----|--------|-------------------|----------------|--------|
| 1 | All request handling, API logic | Vercel Functions | Vercel, `iad1` (Washington DC) - verified from deployment `regions` | Verified US. Now pinned in `vercel.json` (`regions: ["iad1"]`) | Merge; also set Project > Settings > Functions > Region = Washington DC and disable "Function failover" to non-US regions |
| 2 | Visitor IP, UA, geo (city/lat/lon/postal), device fingerprint, ban records, accounts, chats, memory, audit | Redis | Redis Cloud (`*.db.redis.io` per `lib/redisTcpClient.js`) and/or Upstash REST - region UNVERIFIED | **Unverified** | Owner: confirm DB cloud region (e.g. AWS us-east-1) in Redis Cloud/Upstash console; disable cross-region replicas; save screenshot as evidence |
| 3 | Admin backups (may contain all of #2) | Vercel Blob (`app/api/admin/backup-download`) | Vercel Blob store region UNVERIFIED | **Unverified** | Owner: confirm store region is a US region; if not, recreate in iad1 and migrate |
| 4 | Hallie chat text (user content, possibly PII) | LLM chain `lib/hallie-llm.js` | xAI, Groq, OpenRouter (routes to many providers) | **Gap.** OpenRouter removed by this PR; xAI/Groq inference location unverified | Fail-closed in this PR: only hosts in `US_ONLY_VERIFIED_HOSTS` are used. Owner: obtain written US-only processing terms per vendor before listing it. Longer term: US-hosted model on infrastructure we control |
| 5 | TikTok DM content, open_id, conversation_id | `/api/tiktok/business-messaging/webhook` | Vercel + Redis + LLM | Paused (503) on `security/hallie-usds-boundary`; separate single-provider gate `HALLIE_USDS_LLM_*` | Keep paused until #2 and the LLM host are verified; then enable via `HALLIE_USDS_LLM_US_ONLY_VERIFIED=true` |
| 6 | Visitor analytics, performance data | Vercel Analytics / Speed Insights (`app/ConsentAnalytics.js`) | Vercel; processing location not contractually US-only | **Gap** | Disabled by default in this PR (`NEXT_PUBLIC_ALLOW_VENDOR_ANALYTICS`). Replace with first-party, Redis-backed counters if analytics are needed |
| 7 | Visitor approx. coordinates | Admin map tiles (`lib/staticMap.js`) -> tile.openstreetmap.org | OSM Foundation / CDN, non-US | **Gap** | Disabled by default in this PR; coordinates shown as text |
| 8 | Emails, verification codes, security alerts (includes IPs) | `lib/email/*` -> smtp.mail.me.com (iCloud) or custom SMTP | Apple iCloud Mail; location not verifiable | **Unverified / likely gap** | Move to a US-region transactional provider with a US-only DPA; strip IPs from alert bodies |
| 9 | Hallie chat relay | `HALLIE_RELAY_URL` / `hallie.tjbmanagementinc.com` (VM behind Cloudflare tunnel, `app/api/status`) | VM host and Cloudflare tunnel; location UNVERIFIED | **Unverified** | Owner: state where the VM runs and who has access; Cloudflare proxies traffic globally - consider removing tunnel for PII paths |
| 10 | OAuth identities (Apple, Google, X, TikTok tokens) | Login flows | Provider-side; tokens stored in #2 | Provider processes identity by design; our storage = #2 | Document as user-initiated sign-in; minimize stored claims |
| 11 | Visitor IP sent to lookups | `lib/reputation/ipLists.js` (downloads Tor/iCloud Relay lists) | Inbound only: no visitor data sent | OK | None |
| 12 | Client-side models | `@mlc-ai/web-llm`, `@wllama/wllama` (downloads from huggingface.co) | Runs in the visitor's browser; no PII sent to HF | OK | Self-host model files if reviewers object to CDN requests |
| 13 | Source, logs, build | GitHub, Vercel logs/log drains, Aikido | Vendors, location UNVERIFIED | **Unverified** | Confirm no PII in logs (webhook logging already redacted on boundary branch); confirm no drains to non-US sinks |
| 14 | Support/admin access | Staff and vendor personnel access | Not a code matter | **Unverified** | USDS reviews often cover personnel access location; counsel to define |

## Controls added in this PR
- `vercel.json`: explicit `regions: ["iad1"]`.
- `lib/us-residency.js`: `assertUsRuntime()` (rejects non-US `VERCEL_REGION`), host allowlist via `US_ONLY_VERIFIED_HOSTS`, `assertPiiEgressAllowed()`.
- `lib/hallie-llm.js`: general chat path now fails closed (US runtime + verified host only; OpenRouter removed); TikTok path also checks egress.
- Analytics and third-party map tiles off by default.

## Required owner inputs before submitting the VAQ
1. Region evidence for Redis (#2) and Blob (#3).
2. Written US-only processing terms for each LLM vendor, then set `US_ONLY_VERIFIED_HOSTS` (e.g. `api.x.ai`) and `HALLIE_USDS_LLM_*`.
3. Email provider decision (#8) and relay VM location (#9).
4. Counsel's definition of the requirement (data at rest, in transit, in use, personnel access).

## Out of repo scope (same rule applies)
`ios/` app, Coasta-City, Hallie relay VM, TJBSAGE (no user PII seen, not reviewed), other Vercel projects.
