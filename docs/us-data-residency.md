# Hallie US-only PII: gap analysis and evidence register

**Document status:** Draft — engineering assessment, not a compliance attestation or legal opinion.  
**Assessment date:** 2026-12-17  
**Repository:** `iamunrizzable/Website`  
**Branch assessed:** `security/us-only-pii-controls` (based on `security/hallie-usds-boundary`)  
**Production status:** TikTok Business Messaging webhook remains paused on the boundary branch. No PR has been opened and no changes have been merged to `main`.  
**Evidence standard:** “Verified” means supported by an inspectable artifact identified below. A code guard, configured region, vendor marketing statement, or owner recollection alone does not prove the full US-only requirement.

## 0. Target architecture status (owner-defined 2026-12-17)

| Layer | Requirement | Status |
|---|---|---|
| 1. Runtime | Vercel functions pinned to a verified US region; non-US deployments and access paths blocked | Pinned `iad1` (observed in deployment); `assertUsRuntime()` rejects non-US regions. TODO owner: dashboard region setting, failover off, confirm no non-US preview/edge paths |
| 2. Data services | Redis, backups, files, logs, queues, email, relay: documented US processing and storage | All unverified; tracked in `docs/us-residency-evidence.json` |
| 3. AI | One approved provider and endpoint; written US processing, support-access and subprocessor commitments; no fallbacks | Provider not selected. Fallback chain still exists for general Hallie chat (gated by `US_ONLY_VERIFIED_HOSTS`); collapse to one endpoint after selection |
| 4. Egress | Deny by default; allowlist alone is not proof of residency | `US_ONLY_VERIFIED_HOSTS` deny-by-default; `npm run verify:us` rejects any host without an evidence entry. TODO: single guarded fetch wrapper for TikTok API, OAuth, email; platform-level egress control if plan allows |
| 5. Access | Owner + Hallie scoped machine access; coding assistants synthetic data and source only | Assistant sessions used source only (no production data or env values read). TODO: formal access list, revoke broad tokens, add rule to AGENTS.md |
| 6. Evidence | Docs, region settings, access controls, inventory, tests, deploy checks before enabling TikTok messaging | `npm run verify:us`, `npm run test:us` (synthetic data); `npm run verify:us -- --enable-tiktok` fails until every service and the AI provider are verified |

## 1. Executive assessment

**Result: NOT READY to attest to US-only handling or submit a completed USDS VAQ.**

The branch introduces useful fail-closed controls, but they are not equivalent to proof that all US user PII remains within the United States or is accessible only by authorized US-based personnel. Several data processors and access paths remain unverified. In particular, Redis, Blob backups, vendor support/admin access, email, relay VM, Cloudflare, Vercel operational access/logging, and the inference providers need documentary evidence.

The current Vercel deployment metadata reports region `iad1` (Washington, D.C. / US East). The branch's `vercel.json` pins `iad1`. This is evidence of a configured function region for that deployment, **not** evidence that all Vercel control-plane, build, log, support, backup, analytics, CDN, or subprocessor activity is US-only. The Vercel project is on the Hobby plan; contract terms, data residency commitments, support geography, and access restrictions have not been established in this assessment.

TikTok message processing must remain paused until the complete end-to-end path has been verified and approved. Do not set any “verified” environment variable merely to restore functionality.

## 2. Decision and rating definitions

| Rating | Meaning |
|---|---|
| **Verified (limited)** | A specific technical fact is confirmed by code or a dated platform artifact. It does not automatically establish vendor-wide compliance. |
| **Partially controlled** | A code/configuration guard exists, but the underlying provider, access path, or operational control is not evidenced. |
| **Unverified** | Required vendor, console, contract, personnel, region, or subprocessor evidence has not been supplied or inspected. |
| **Gap / blocked** | A known path can disclose PII to a party or location not yet approved, or a required control is absent. |
| **Out of scope for this repository review** | Not inspected here; it must still be assessed before claiming organization-wide US-only handling. |

## 3. Data-flow and control gap register

| ID | Data / operation | System and flow | Current evidence | Rating | Required closure evidence / action |
|---|---|---|---|---|---|
| G-01 | Request payloads, visitor IP/UA, geolocation, account and admin requests | Next.js/Vercel Functions | Deployment metadata reported `iad1`; `vercel.json` pins `iad1` | **Verified (limited)** | Obtain Vercel contractual residency/security commitments and project settings evidence. Verify every production function, cron, edge middleware, preview deployment and failover setting. Confirm no non-US runtime fallback. |
| G-02 | IPs, approximate location, device identifiers, accounts, chats, memory, bans, tokens, audit state | Redis Cloud and/or Upstash via token/storage layer | `lib/redisTcpClient.js` documents Redis Cloud TCP and REST alternatives; exact active environment binding and database location not evidenced | **Unverified — critical** | Identify the exact production Redis endpoint/product and project/database; export console evidence showing primary region, replicas, backups, snapshots, persistence, failover, support/admin access and subprocessors. Disable or constrain non-US replicas and backup destinations. Do not send credentials. |
| G-03 | Redis data export / migration backup | Private Vercel Blob via `app/api/admin/backup-download/route.js` | Code confirms private Blob object and signed 10-minute download URL; storage region and lifecycle not evidenced | **Unverified — critical** | Identify Blob store and region, replication/backup behavior, access logs, support access, retention and deletion. Confirm the archive's contents and whether it includes PII, secrets, tokens or production records. Restrict access and rotate any secrets found in the archive. |
| G-04 | Hallie chat prompts and completions | `lib/hallie-llm.js` → xAI, Groq, or configured custom host | Branch filters candidates through `US_ONLY_VERIFIED_HOSTS`, rejects OpenRouter candidates, and checks US runtime. No vendor-specific US-only contract or processing-location evidence supplied. | **Partially controlled / blocked** | For every exact endpoint and model, obtain signed terms or written vendor confirmation covering inference, abuse monitoring, retention, training, backups, support access, subprocessors, and incident response. Verify actual routing and redirect behavior. Keep hosts absent from allowlist until approved. Prefer self-hosted inference in a verified US environment. |
| G-05 | TikTok DM text, sender Open ID, conversation ID, message ID, generated replies | TikTok webhook → Vercel → Redis → LLM | Boundary branch pauses message processing with HTTP 503; challenge endpoint remains. Dedicated LLM gate exists on the child branch. | **Blocked intentionally** | Keep paused. Re-enable only after G-01 through G-04 and G-07 through G-12 are closed, outbound API flow is reviewed, and a synthetic-data end-to-end test passes. |
| G-06 | Provider diagnostics, prompt/reply errors, token metrics | LLM error handling and `recordLLMOutcome` / Redis | LLM code records provider outcomes; error construction may include provider-returned error text. No complete log-sink inventory or redaction test supplied. | **Gap / partially controlled** | Ensure provider response bodies and exception messages cannot echo prompts, PII, authorization headers or tokens into logs. Define log fields, retention, region, access and export destinations. Test with synthetic canary PII. |
| G-07 | App logs, webhook logs, runtime logs, build logs, audit events | Vercel platform and any configured drains | Boundary webhook redacts message identifiers/content. Vercel deployment/build activity observed in US East. Log drain configuration and log access geography not verified. | **Unverified** | Inspect project/team log drains, integrations, retention, exports, alerting and support access. Supply current configuration export/screenshots and vendor commitments. Search logs for PII and secrets using approved, non-production test data. |
| G-08 | Email addresses, verification codes, IP-based security alerts | `lib/email/*` → iCloud SMTP or custom SMTP | Existing inventory identifies `smtp.mail.me.com`; no provider residency or support-access evidence | **Unverified / likely gap** | Inventory every SMTP path and message template. Remove IPs and unnecessary identifiers from alerts. Select a provider with documented US-only processing/access terms; verify delivery, bounce, abuse, backup and support paths. |
| G-09 | Hallie relay requests and responses | `HALLIE_RELAY_URL` / `hallie.tjbmanagementinc.com` → relay VM; Cloudflare Tunnel in front | VM host, region, OS, backups, operator geography and Cloudflare configuration not verified | **Unverified — critical** | Identify cloud/vendor, VM region, disks/snapshots, logs, tunnel routing, Cloudflare account/plan, support/subprocessors and all operator access. Verify the tunnel does not proxy PII through an unapproved location. |
| G-10 | Visitor coordinates rendered on admin map | Admin browser → OpenStreetMap tile CDN | `lib/staticMap.js` returns coordinates as text by default; tile fetches require `NEXT_PUBLIC_ALLOW_THIRD_PARTY_MAP_TILES=true` | **Partially controlled** | Keep flag unset. Add a deployment policy preventing accidental enablement until a US-approved map processor is documented. Browser egress and any other map/geocoding SDKs must be included in review. |
| G-11 | Visitor analytics and performance telemetry | Vercel Analytics / Speed Insights | `app/ConsentAnalytics.js` returns null unless `NEXT_PUBLIC_ALLOW_VENDOR_ANALYTICS=true` and consent exists | **Partially controlled** | Keep flag unset. Verify there are no other analytics scripts, pixels, telemetry SDKs or server-side event exports. Consent is not a substitute for residency approval. |
| G-12 | Sign-in identities and OAuth tokens | Apple, Google, X, TikTok; tokens stored in Redis | OAuth providers necessarily process identity data; storage location inherits G-02. Exact scopes, token fields, retention and provider terms not fully inventoried. | **Unverified / shared responsibility** | Document each login provider, data fields, token scopes, retention, revocation and whether protected TikTok data is sent to that provider. Minimize claims and stored profile data. |
| G-13 | Client-side AI model downloads | Browser downloads from Hugging Face or other model CDN; inference runs in browser | Inventory states no visitor PII is sent to model CDN; code paths and network behavior not independently tested here | **Partially verified** | Confirm requests contain only model assets, not prompts, identifiers or telemetry. Test browser network traffic with synthetic data. Self-host assets if CDN metadata is within the required boundary. |
| G-14 | Build source, dependencies, CI artifacts, source scanning | GitHub, Vercel build, Aikido and connected integrations | Source is in GitHub; build ran in Vercel US East in observed preview. Account personnel, artifact retention, caches, scanning upload, support and subprocessor locations not verified. | **Unverified** | Inventory GitHub Actions, Vercel build cache/artifacts, Aikido uploads, package registries, CI logs, dependency scanning, secrets and support access. Ensure production PII is never included in source, fixtures, issues or build artifacts. |
| G-15 | Human production access and vendor support | Owner/admin accounts and vendor personnel | No complete access roster, geography evidence, MFA/export or support-access commitments supplied | **Unverified — critical** | Establish named authorized user(s), US location requirement, MFA, least privilege, break-glass controls, session/audit logs, periodic review and vendor support restrictions. Verify employee, contractor and subprocessor access geography. |
| G-16 | Data deletion, retention and incident response | Redis, Blob, Vercel logs, LLM vendors, email, relay and backups | Retention/deletion behavior is not established end-to-end | **Unverified** | Produce retention schedule and deletion procedure covering primary data, caches, replicas, backups, logs, provider abuse logs, exports and legal holds. Test deletion and document evidence. |

## 4. Controls present in the assessed branch

The following are code/configuration facts, not independent proof of vendor compliance:

1. `vercel.json` explicitly sets `regions: ["iad1"]`.
2. `lib/us-residency.js` rejects non-US `VERCEL_REGION` values in production and checks exact destination hostnames against `US_ONLY_VERIFIED_HOSTS`.
3. `lib/hallie-llm.js` filters model candidates through the host allowlist, excludes OpenRouter candidates, and checks the runtime before requests.
4. The TikTok webhook on the parent boundary branch rejects unsigned requests when the client secret is absent and pauses message processing with HTTP 503.
5. Vercel Analytics / Speed Insights require explicit opt-in and consent.
6. Third-party OSM map tiles require explicit opt-in; default behavior displays coordinates as text.
7. The private Blob backup download endpoint requires an admin session and issues a short-lived signed URL. This protects access; it does not establish Blob residency.

### Important limitations of the current code controls

- A hostname allowlist is an administrative assertion, not proof of the vendor's processing location, data retention, support access, or subprocessors.
- Exact hostname matching does not by itself prove that DNS, redirects, CDN routing, telemetry, or provider-side internal routing stay in the US. Redirect behavior should be disabled or validated for PII egress.
- The runtime region check only sees `VERCEL_REGION`; local development is allowed when `NODE_ENV !== 'production'`. It is not a universal network egress or vendor access control.
- A region pin does not govern every Vercel service or its personnel.
- Consent does not establish a US-only boundary.
- Pausing the webhook protects new TikTok message events from the current unverified pipeline; it does not retroactively relocate or delete data already held by Redis, Blob, logs, vendors or backups.
- The general Hallie chat path and TikTok Business Messaging path are separate. Both need to satisfy the policy if they can receive US PII.

## 5. Required owner evidence

Do not paste API keys, passwords, connection strings, tokens, private URLs containing credentials, or production message content into chat, GitHub issues, or this document.

| Evidence ID | Owner-provided item | Minimum acceptable evidence | Status |
|---|---|---|---|
| E-01 | Active Redis provider and region | Redacted console screenshot/export showing product, database identifier, primary region, replicas and backup settings | **Pending** |
| E-02 | Redis access and support geography | Current contract/DPA/security addendum and support-access statement; list of authorized admins | **Pending** |
| E-03 | Vercel Blob region and backup scope | Redacted Blob store details showing region, replication/backup and retention; backup contents inventory | **Pending** |
| E-04 | LLM provider(s) | Signed terms or written vendor response for exact API endpoint/model covering processing, retention, training, support, subprocessors and US-only access | **Pending** |
| E-05 | Email provider decision | Selected provider, US region, signed data-processing/residency terms and support/subprocessor evidence | **Pending** |
| E-06 | Relay VM and Cloudflare | Provider, account/project, VM region, backup/log settings, tunnel configuration, support and admin-access evidence | **Pending** |
| E-07 | Vercel platform controls | Project/team settings, function regions/failover, log drains, integrations, analytics, retention, support and contractual evidence | **Pending** |
| E-08 | Personnel/access roster | Named roles, country of access, MFA, least-privilege grants, break-glass process and review date | **Pending** |
| E-09 | Counsel interpretation | Written scope decision covering storage, transit, processing, support/admin access, employees/contractors, subprocessors, logs, backups, build systems and incident response | **Pending** |
| E-10 | Retention/deletion | Approved schedule and evidence of deletion across primary data, replicas, backups, logs and processors | **Pending** |

### Owner inputs still required

- Relay VM provider and region.
- Whether Cloudflare Tunnel is mandatory for the relay; if yes, the applicable Cloudflare contract/product and data-processing terms.
- Selected email provider.
- Redis Cloud versus Upstash: which endpoint is actually active in production, and the region of that exact database.
- Vercel Blob store region and backup configuration.
- Whether the owner is the only human authorized to access production PII; identify any exceptions and vendor support access.
- Counsel's written interpretation of the US-only requirement for personnel, vendor support, logs, backups and build/CI systems.

## 6. Counsel review questions

Counsel should answer these in writing before the VAQ is finalized:

1. Does “US-only” apply to data at rest, in transit, and in use, and to derived data, telemetry, metadata, embeddings, caches and support artifacts?
2. Must every employee, contractor, subcontractor, support engineer and vendor administrator with potential access be physically located in the United States?
3. Are non-US corporate ownership, control, parent entities or affiliates relevant to eligibility, and what ownership threshold applies under the current TikTok USDS requirements?
4. Are US-based regions sufficient if a vendor's global control plane, support staff, abuse monitoring, security operations or subprocessors may access the data elsewhere?
5. Are logs, backups, replicas, disaster-recovery copies, build caches, source scanning, incident tickets and customer support records in scope?
6. What evidence format and recency are acceptable for the VAQ and any required USDS addendum?
7. What is the approved process for breach notification, legal process, data deletion and vendor access requests?

This engineering document intentionally does not decide these legal questions.

## 7. Evidence collection and sign-off workflow

1. Collect E-01 through E-10. Redact secrets and user content; preserve vendor name, region, date, settings and contract identifiers.
2. Match every production data flow to a named processor, region, subprocessor, retention period and access group.
3. Resolve or formally accept each gap with counsel and the security reviewer. A gap is not closed by adding a hostname to an environment variable.
4. Test fail-closed behavior with synthetic data: non-US runtime, unapproved host, missing configuration, provider timeout, redirect, logging and backup access.
5. Verify data deletion and restore procedures using synthetic records.
6. Produce a dated final architecture diagram, subprocessor list, access roster, retention schedule, test results and evidence index.
7. Re-enable TikTok messaging only after approval of the complete flow and a controlled end-to-end test. Do not use real customer PII for initial tests.

## 8. Evidence index and change history

| Artifact | Location / identifier | Date | What it proves | What it does not prove |
|---|---|---|---|---|
| Vercel preview deployment metadata | Commit `402c3b77d8ea14e963760dd9735e68a2e5615259`, deployment `dpl_DCdjSN9LVPjpStS68MJPddGuowpv` (parent boundary branch) | 2026-12-17 | Preview deployment was assigned `iad1` | Production configuration, platform-wide residency, support access, Blob/Redis region |
| Vercel preview build log | Same deployment; build log showed compilation and TypeScript checks passed before page-data collection | 2026-12-17 | Partial build progress only | Successful completed build or runtime tests |
| `vercel.json` | `security/us-only-pii-controls` | 2026-12-17 | Function region configuration set to `iad1` | Actual behavior of every function/service or vendor residency |
| `lib/us-residency.js` | `security/us-only-pii-controls` | 2026-12-17 | Runtime and hostname allowlist guards exist | Vendor contractual or operational guarantees |
| `docs/us-data-residency.md` | This document | 2026-12-17 | Current gap register and evidence requests | Independent certification or completed VAQ |

**Change history**
- 2026-12-17: Reworked the prior data-flow inventory into a gap analysis and evidence register. Statuses are conservative; unprovided vendor and owner evidence remains pending.
- This document is a working artifact. Update its status only when the underlying evidence is attached, dated, reviewed and retained in the approved evidence repository.

## 9. Current disposition

**Do not attest “US-only” yet. Do not enable the TikTok message pipeline yet.** The code controls reduce risk, but the outstanding infrastructure, vendor, personnel, support, logging and backup evidence is material. The evidence register above is the checklist for closing those gaps without putting secrets or live customer PII into Git.
