# Hallie manual TikTok follower scans

Hallie exposes the `scan_followers` read tool to connected visitors. It runs only when a visitor asks who followed or unfollowed them, or asks for changes since the last scan. There is no scheduled or background polling.

## Data source requirement

TikTok's documented Business API `/business/get/` exposes aggregate follower metrics; it does not return individual follower identities. Hallie therefore requires an approved follower-list provider. Do not point this integration at undocumented/private TikTok endpoints or forward a visitor's TikTok OAuth token to a third party.

Configure these server-side Vercel environment variables:

- `TIKTOK_FOLLOWERS_API_URL`: HTTPS URL for the provider's follower-list endpoint.
- `TIKTOK_FOLLOWERS_API_TOKEN`: provider API token. Keep it encrypted and server-only.

The endpoint is called with a bearer token and query parameters:

- `username`: username of the connected TikTok account, without `@`.
- `limit`: requested page size (100).
- `cursor`: pagination cursor, omitted on the first request.

Expected JSON response:

```json
{
  "data": {
    "followers": [
      {
        "user_id": "stable-provider-user-id",
        "username": "follower_handle",
        "display_name": "Follower display name"
      }
    ],
    "has_more": false,
    "next_cursor": ""
  }
}
```

The adapter also accepts `data.list`, `data.items`, or `data.users` in place of `data.followers`, and common ID/username aliases. The provider must return a stable identity per follower; username is only a fallback identity.

## Snapshot behavior

- The first completed scan stores a baseline and reports no historical changes.
- Each later manual scan compares the complete current list with the previous saved list.
- New IDs are reported as new followers; IDs missing from the current list are reported as unfollowers.
- Snapshots are isolated by the connected TikTok account and stored in Redis for one year.
- Incomplete pagination, provider errors, or unavailable durable Redis storage fail the scan without replacing the previous snapshot.
- Hallie must not describe aggregate `daily_lost_followers` as a list of people.

A provider must be approved for the intended data use and must support the account owner's authorized/public follower-list retrieval. The provider response contract above is an adapter contract, not a claim that TikTok offers this endpoint natively.
