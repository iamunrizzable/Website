# Hallie manual TikTok follower scans

Hallie exposes the `scan_followers` tool to a visitor who has connected their own TikTok account. It runs only when the visitor asks who followed or unfollowed them, or asks what changed since the previous scan. There is no scheduled or background polling.

## Data source

TikTok's documented Business API `/business/get/` exposes aggregate follower metrics, not individual follower identities. Hallie uses the third-party SocQ TikTok Followers List API for publicly visible follower profiles:

- Endpoint: `POST https://api.socq.ai/v1/tiktok/followers-list`
- Request body: `{ "usernames": ["connected_username"], "results_limit": 20..2000 }`
- Authentication: server-only `SOCQ_API_KEY` bearer token.
- Task flow: submit, poll `GET /v1/tasks/{task_id}`, then read every result page using `limit` and `cursor`.
- Result identity: `related_actor.id`, with username/profile URL retained for display.

Provider documentation: https://docs.socq.ai/api-manual/tiktok/followers-list

## Cost and consent

SocQ lists the follower-list endpoint at 0.5 credits ($0.0025) per returned profile. Hallie first checks the connected account's follower count and shows an estimated maximum charge. It must obtain the visitor's explicit approval before submitting a paid task. The final charge is based on records returned.

SocQ's documented per-task result limit is 2,000. Hallie refuses to submit a scan for accounts above that limit rather than save an incomplete snapshot and falsely label people as unfollowers.

## Configuration

Set `SOCQ_API_KEY` as an encrypted, server-only Vercel environment variable for Preview and Production. Do not expose it to the browser, iOS app, logs, or Git.

## Snapshot behavior

- The first completed scan stores a baseline and reports no historical changes.
- Each later manual scan compares the complete current follower list with the previous saved snapshot.
- New identities are reported as new followers; identities missing from the current list are reported as unfollowers.
- Snapshots are isolated by connected TikTok account and stored in Redis for one year.
- Pending provider task IDs are stored in Redis so repeated user requests resume the same paid task instead of submitting duplicates.
- Incomplete lists, provider errors, or unavailable Redis storage do not replace the previous snapshot.
- If provider results are fewer than TikTok's current aggregate follower count, Hallie rejects the scan as incomplete.
- Hallie must not describe aggregate `daily_lost_followers` as a list of people.

Use only publicly accessible data returned by the provider, and review the provider's terms, privacy requirements, and applicable law before production use.
