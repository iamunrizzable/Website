# TikTok Business Messaging API — Use-Case Pitch
TJB Management Inc. / Hallie™

## Business overview
TJB Management Inc. is a TikTok LIVE creator agency. We provide RTMP access, ban-appeal support, growth strategy, and day-to-day creator support. Hallie™ is our official AI creator support assistant.

## Specific use case for Business Messaging
We will use the TikTok Business Messaging API so creators can message our official TikTok account and receive timely, consistent support from Hallie™ without leaving TikTok.

Typical conversations:
- Questions about RTMP streaming setup and access
- Status of ban appeals or policy strikes
- How to join the creator network
- General agency support and next steps

## Expected volume
Low-to-moderate. We expect under 500 inbound messages per day across all managed accounts at launch, growing with the creator network. Replies are short (typically under 200 words).

## Opt-out and human handoff
- Creators can request a human at any time (keywords such as “human”, “manager”, “escalate”, or explicit request).
- Sensitive topics (refunds, legal, complex ban appeals) are automatically queued for human review instead of an automated reply.
- Users can request deletion of their chat history by emailing support@tjbmanagementinc.com (documented in our Privacy Policy).
- We respect TikTok’s 24-hour messaging window: free-form AI replies are only sent inside that window.

## Safety and rate limits
- Per-conversation rate limit (currently 12 messages per hour).
- Human-approval queue for flagged messages.
- Message content is never sent to a third-party AI provider. Incoming messages wait in the review queue for a person to answer.
- No advertising use of message content. Data is used only to provide support.

## Technical endpoint
Webhook URL (HTTPS): `https://tjbmanagementinc.com/api/tiktok/business-messaging/webhook`
Always returns HTTP 200. Processes messages asynchronously. Conversation history is stored keyed by `conversation_id` or sender `open_id` and retained for 30 days.

## Contact
support@tjbmanagementinc.com
