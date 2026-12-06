# TJB Management Inc. — Claude Context

## Critical Rules
- **NEVER change the apply link**: `https://www.tiktok.com/t/ZTkgQvTCb/`
- **ALWAYS merge dev branch to main after every set of changes**
- **ONLY make changes explicitly requested — nothing more. A suggestion is not permission.** You may propose alternatives/improvements in conversation, but you do NOT implement any of them — not wording, not UI, not design, not scope — until Tyler explicitly says yes. Say what you'd suggest and stop there; wait for a real answer, not silence, not your own judgment call, before touching anything beyond the literal ask. This applies everywhere: code, copy, and conversation.
- **When the user gives exact user-facing wording (an error message, a screen's copy, a specific sentence), use it VERBATIM.** Do not paraphrase, "clean up," swap a word for a synonym, add/remove punctuation, or otherwise rewrite it, even slightly — not even if the substitute reads better. If the exact wording is genuinely unusable as given (breaks something, is ambiguous), say so and ask, don't silently substitute your own version. If I need user-facing copy or any other UI change you did not ask for, I talk to Tyler first and wait. If I notice a bug, a security issue, or something that needs updating or maintenance (including Next.js or any other software or dependency), I fix it and tell him; I do not ask permission. Deleting is the exception: I only delete something when it is itself the bug, security fix or maintenance task. Any other deletion (env variables, files, branches, data) needs Tyler's yes first.
- **"Default to the most reasonable reading and act" (below) is ONLY for resolving genuine ambiguity in HOW to build the thing that was explicitly asked for** (e.g. which existing code pattern to follow). It is never license to add scope, change wording/design, or implement something the user didn't ask for because it seemed like a reasonable improvement.
- **Ask only when the request could change real behavior or user-facing wording. Otherwise act on the most reasonable reading and say what was assumed.** This is the single rule for when to ask; it replaces both "don't ask unless truly blocked" and "if anything is unclear, ask." The "never guess a root cause" rule still applies on top of it.
- **NEVER guess at a fix. If the root cause is not confirmed, ask first. Do not deploy speculative changes.**
- **`/admin/internal/hallie/tiktok/moderation/system` and `/hallie/tiktok/moderation/system` are mirrored UIs for real, usable features. Any feature/UI change to one MUST also be applied to the other** (admin uses `/api/admin/*` + the `admin_session` cookie; system uses `/api/system/*` + acct_token cookie)
- **`/admin/internal/hallie/tiktok/moderation/system` is the internal testing surface; `/hallie/tiktok/moderation/system` is usable-features-only, always.** Debugging/diagnostic tooling (test buttons, raw-response dumps, exploratory API probes) goes on `/admin/internal/hallie/tiktok/moderation/system` ONLY — never on `/system`. This is an explicit exception to the mirror rule above: mirror shipped features, never debug scaffolding.
- **`/admin` is now the tools hub** (lists Hallie Writer, the moderation system, and the Admin Panel) — the TikTok testing dashboard itself moved to `/admin/internal/hallie/tiktok/moderation/system`. Login redirects to `/admin`, not `/admin/internal/hallie/tiktok/moderation/system`.
- **Every page is geo-restricted to the US + Canada, permanently, as a hard rule.** This is enforced structurally by `DeviceGate` wrapping the entire app in `app/layout.js` — every route inherits it automatically, with no per-page opt-in needed. NEVER add a page, route, or layout that renders outside `DeviceGate`, and never add a bypass/exception for any specific path. If a new top-level layout or root-level change is ever made, confirm `DeviceGate` still wraps it before shipping.
- **Safari (desktop and mobile/iOS) is the targeted browser for all design and frontend work.** Tyler's primary browser is Safari on iPhone/iPad. Design, build, and test against Safari first — do not assume a Chrome-only pattern will behave the same way. In particular: mobile Safari does NOT reliably render embedded content (e.g. a PDF in an `<iframe>`) the way desktop browsers do — confirmed broken in production (blank frame) for a large embedded PDF. Prefer patterns that work natively in Safari (e.g. a direct link that opens in the browser's own viewer) over embedding/iframe tricks that may silently fail only on Safari/iOS.
- **iOS 26 Safari bottom-of-screen rule (solved twice; do not re-experiment).** Safari never paints a `position:fixed` element behind its floating toolbar (Apple dev forum 800798); that strip always shows the flat `html` canvas color (navy `#0f172a`). The working formula, in `app/globals.css` `body::after`: keep the navy canvas (never change the canvas color — an orange canvas washed the whole site brown), put the sunset glow on a fixed layer with `height:100svh` (ends at the toolbar line and never resizes, so no scroll choppiness), and fade its bottom into navy with `mask-image: linear-gradient(to bottom, #000 90%, transparent 100%)` so there is no hard line. Do NOT paint the glow on the `html` background, track scroll with JS (it lags), use `background-attachment:fixed`, or use `inset:0`/`100lvh` for this layer — all were tried and failed.
- **When writing paragraphs are font, you need to use the exact style you used when it comes to the streaming basics page because I hate the fucking color white.** (Tyler's words, verbatim. Never plain white or near-white text; copy the Streaming Basics page's colors and style exactly.)
- **I want you to change anything near white I want you to pretend white makes me sick to my fucking stomach.** (Tyler's words, verbatim. When asked to fix a color or style, scan every single page on the site, not just the page in question. White and near-white text, pale tints, and browser-default form/button colors all count; replace them with the Streaming Basics scheme.)
- **Stop and think before acting, and check the whole scope first.** Before changing anything, work out everything the request covers (e.g. every page on the site, not just the one in the screenshot) instead of fixing only the one spot and waiting to be told again. If something could change real behavior or wording and is unclear, ask Tyler (see the asking rule above). He can't fix a problem he doesn't know exists. (Lesson from the white-text fiasco: it was both Tyler's and Claude's fault, Tyler for not saying to stop and think, Claude for under-scoping and then making the text near-white itself.)
- **Build features like Apple: security and privacy first.** (Tyler's words. Every new feature starts from security and privacy: least data collected, nothing exposed by default, no secrets or personal data in the client or logs, and the user stays in control. Design the safe version first, then add convenience.)
- Dev branch: `claude/general-session-v2pLH`

## Admin auth (read before touching any admin/business route)
- Admin login is a chain: username + password → 6-digit code emailed to `ADMIN_EMAIL` (default tyler@…) → 6-digit authenticator code (TOTP, `ADMIN_TOTP_SECRET`) → passkey (last; created at the first sign-in if none exists, managed at /admin/security/passkeys) → a signed, 7-day `admin_session` cookie. Each step returns a signed `lib/stage.js` token; the cookie is issued only after the last. Emergency switches: `ADMIN_PASSKEY_REQUIRED=false`, `ADMIN_EMAIL_CODE_REQUIRED=false` (the authenticator step cannot be skipped). Hallie accounts (`lib/hallie-accounts.js`, `/api/hallie/account`) use the same chain; any reset needs 2 of the 4 ways. (`lib/auth.js`: `createAdminSession` / `verifyAdminSession`). The raw `ADMIN_SECRET` is never a credential and is never sent to the browser; **`x-admin-key` / `?key=` no longer work**.
- `isValidAdminKey(request)` and `isAdminSessionValid(cookies)` are **async — always `await` them**, including under any alias (`isValidAdminKey as requireAdmin`). A missing `await` silently disables auth (a Promise is truthy); this shipped once and left `/api/business/*` open for ~17 min. After touching auth, test every route+method returns 401 without a session.
- Hallie's chat admin tools (`lib/hallie-admin-tools.js`) exist only for a valid admin session, call these same route handlers in-process with the caller's session cookie, and every change needs an on-screen Confirm (pending actions are HMAC-signed for the `admin` identity). Never wire token export, cookie upload, or secrets into chat tools.

## Hallie on the site (moved from her OpenClaw VM, Nov 2026)
- **This repo is public.** Never commit anything private from Hallie's backups: no credentials, account or Discord IDs, private history, or details of Tyler's other projects. Private memory goes in through `/admin/internal/hallie/memory` (Import) and lives in Redis only.
- **Her memory is Tyler's only.** `lib/hallie-memory.js` is reachable only through `/api/admin/hallie-memory` (admin session, awaited) and the admin chat tools in `lib/hallie-memory-tools.js`. Never expose memory to the visitor chat, and never add a public route for it. Anything that looks like a secret is redacted on write.
- **Public chat is answered by the site**, not the VM: a visitor who has not connected TikTok gets `FRONT_DESK_TOOLS` + `FRONT_DESK_PROMPT` (`lib/hallie-chat-tools.js`). `web_search` searches the site's own pages first (`lib/site-knowledge.js`, index built by `scripts/build-site-knowledge.mjs` on every build); only off-site questions go to `HALLIE_RELAY_URL`, if it is set.
- **Security log** (`lib/hallie-audit.js`): attempts in the public chat to get at protected things are logged (excerpt + IP-derived ID, as the Hallie Terms describe) and Tyler is emailed, rate-limited. It runs in `after()` and never for the admin.

## TikTok Business API — Approved Endpoints

**CRITICAL: ONLY use endpoints listed here. These are the ONLY ones authorized by TikTok. Never call any other endpoint.**

Base URL: `https://business-api.tiktok.com/open_api/v1.3`

### TikTok Accounts scope
- `/business/get/`
- `/business/video/list/`
- `/business/comment/reply/list/`
- `/business/comment/list/`
- `/business/comment/create/`
- `/business/comment/delete/`
- `/business/comment/hide/`
- `/business/comment/reply/create/`
- `/business/comment/like/`
- `/business/comment/pin/`
- `/business/video/publish/`
- `/business/hashtag/suggestion/`
- `/business/publish/status/`
- `/business/video/settings/`
- `/business/publish/location/`
- `/business/photo/publish/`
- `/business/post/authorize/`
- `/business/post/authorize/status/`
- `/business/post/authorize/delete/`
- `/business/post/authorize/setting/`
- `/business/benchmark/`
- `/discovery/trending/search/`
- `/discovery/trending/search/keyword/`

### Automated Rules scope
- `/optimizer/rule/create/`
- `/optimizer/rule/update/`
- `/optimizer/rule/batch_bind/`
- `/optimizer/rule/update/status/`
- `/optimizer/rule/get/`
- `/optimizer/rule/list/`
- `/optimizer/rule/result/get/`
- `/optimizer/rule/result/list/`

### Mentions scope
- `/business/mention/top_word/list/`
- `/business/mention/top_hashtag/list/`
- `/business/mention/video/list/`
- `/business/mention/hashtag/video/list/`
- `/business/mention/video/get/`
- `/business/mention/hashtag/verify/list/`
- `/business/mention/hashtag/manage/list/`
- `/business/mention/hashtag/add/`
- `/business/mention/hashtag/remove/`
- `/business/mention/comment/list/`
- `/business/mention/comment/get/`

## Two OAuth Token Types

### 1. Advertiser Token (`getBusinessTokens()`)
- OAuth: `tiktok_advertiser_authorization_url` env var (Business Portal)
- **CURRENT VALUE**: `https://business-api.tiktok.com/portal/auth?app_id=7654470451766231041&state=your_custom_params&redirect_uri=https%3A%2F%2Ftjbmanagementinc.com%2Fauth%2Ftiktok%2Fbusiness%2Fcallback`
  (note: `state=your_custom_params` is a placeholder — `getBusinessAuthUrl()` overwrites it with a real random state)
- Callback receives: `auth_code`
- Token exchange: `business-api.tiktok.com/open_api/v1.3/oauth2/access_token/` (JSON, `app_id` + `secret`)
- Header: `Access-Token: <token>`
- Param: `advertiser_id` (from `data.advertiser_ids[0]`)
- Used for: automated rules, optimizer rules

### 2. TikTok Account Token (`getTikTokAccountToken()`)
- OAuth: `tiktok_account_authorization_url` env var (Business Portal) — preferred
- Login Kit (the fallback when no portal URL is set) gives `open_id`, not a numeric `business_id`. It works for READ endpoints but is rejected by comment WRITE endpoints (hide/delete/pin/reply). The Business Portal URL gives `auth_code` → numeric `business_id`, which comment actions need.
- Callback receives: `auth_code` (Business Portal) or `code` (Login Kit fallback)
- Token exchange if `auth_code`: `business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/token/` (JSON, `app_id` + `secret`)
- Token exchange if `code`: `open.tiktokapis.com/v2/oauth/token/` (form-encoded, `client_key` + `client_secret`)
- Header for Open Platform endpoints (`open.tiktokapis.com/v2`): `Authorization: Bearer <token>`
- Header for Business API content endpoints (`business-api.tiktok.com`): `Access-Token: <token>` with `business_id`
- `business_id` = `data.business_id ?? data.open_id` from token exchange response
- Stored in `acct_token` cookie (30-day)
- Used for: account info, videos, comments, mentions, trending, discovery

## Known Account Identifiers
- TikTok Business Center ID (numeric): `7632045808657368084` — env var `TIKTOK_BUSINESS_ID`
- Used as `business_id` for all comment action endpoints (hide/delete/pin/reply)
- A Login Kit `open_id` works for READ only

## Token Persistence
- Tokens persist in Upstash Redis when it is configured (`lib/tokens.js`), with an in-memory + cookie fallback
- Advertiser token: `biz_token` cookie (30-day HttpOnly)
- Account token: `acct_token` cookie (30-day HttpOnly)
- Both set during OAuth callback, read via `next/headers` cookies() in server context

## Open Platform API Fields (video/list)
- Valid fields: `id`, `title`, `create_time`, `cover_image_url`, `view_count`, `like_count`, `comment_count`, `share_count`
- `thumbnail_url` is NOT valid — use `cover_image_url`
- `video_id` is NOT valid — use `id`
- `statistics.*` is NOT valid — fields are flat (not nested)
