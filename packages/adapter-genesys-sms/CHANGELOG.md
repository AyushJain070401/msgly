# @msgly/genesys-sms

## 1.13.0

### Minor Changes

- f3a6910: Genesys webhooks get an honest auth model and retryable send errors, and Instagram stops putting the access token in URLs.

  - **genesys-sms, genesys-voice:** new `webhookAuth: 'hmac' | 'token'`. Genesys
    Cloud does not sign native SMS or voice events (they come from the
    Notifications WebSocket or EventBridge), so whatever relays them chooses how
    to authenticate. `'hmac'` (default, unchanged) now also accepts a `sha256=`
    prefix. `'token'` checks a static header (`x-webhook-token` by default) for
    senders that can only add one, such as EventBridge API Destinations and
    Workflow Data Actions. Docs no longer present the HMAC header as a Genesys
    scheme.
  - **genesys-sms:** send failures now set `retryable`: `true` for 401, 408, 429,
    5xx and network errors, `false` for other 4xx and for rejected client
    credentials. A 401 drops the cached token so the retry re-authenticates.
  - **instagram:** the access token is sent as `Authorization: Bearer` instead
    of an `access_token` query or form parameter, keeping it out of logs.
    The Instagram Login token exchange and refresh calls keep the query
    parameter, which those endpoints require.

### Patch Changes

- 2fd7ddd: Keep five adapters working through recent platform changes. Every new option is
  optional; existing configs behave as before.

  - **smtp:** OAuth2 (XOAUTH2) for SMTP and IMAP via `auth: { user, accessToken }`
    or `auth: { user, getAccessToken }`. Microsoft disables SMTP Basic auth by
    default for Exchange Online at the end of December 2026. New error hints point
    to OAuth2 when a server reports Basic auth disabled (`5.7.139`).
  - **msteams:** optional `tenantId` (and `appType`) for single-tenant bots, the
    only kind Azure lets you create since 31 July 2025. The token is then fetched
    from `login.microsoftonline.com/{tenantId}`.
  - **instagram:** optional `loginType: 'instagram'` routes send, reactions and
    publishing to `graph.instagram.com` for Instagram Login tokens. Default
    `'facebook'` keeps `graph.facebook.com`.
  - **genesys-sms:** sends to the documented
    `POST /api/v2/conversations/messages/agentless` with string `fromAddress` /
    `toAddress` and `toAddressMessengerType: 'sms'`. The previous endpoint and
    body were not Genesys's documented shape.
  - **vonage-sms:** API key and secret are sent in an `Authorization: Basic`
    header instead of the URL or form body, ahead of Vonage requiring header auth.
  - @msgly/core@1.13.0

## 1.12.0

### Patch Changes

- Updated dependencies [48807cc]
  - @msgly/core@1.12.0

## 1.11.0

### Minor Changes

- 7360206: Chat links — the URL behind a "scan to message us" QR code, for every channel
  that has one.

  ```typescript
  const links = await hub.getChatLinks({ ref: "diwali-poster" });
  // [
  //   { channel: 'whatsapp',  url: 'https://wa.me/919876543210',              target: '+91 98765 43210', … },
  //   { channel: 'instagram', url: 'https://ig.me/m/acme?ref=diwali-poster',  target: 'acme', … },
  //   { channel: 'telegram',  url: 'https://t.me/acme_bot?start=diwali-poster', … },
  // ]
  ```

  **No QR dependency ships with this.** The library returns the URL and you render
  the image with whatever encoder you already use — the same string works as a
  plain link or a button. `hub.getChatLinks()` fans out over every registered
  channel; a single adapter throwing is caught and reported through the `'error'`
  event rather than sinking the batch. One adapter at a time is
  `adapter.getChatLink?.()`.

  **Two extras that are not universal, and say so rather than lying.**
  `options.text` prefills the first message; `options.ref` is a tracking payload
  handed back on the first inbound message, so you can tell which poster a
  conversation came from. Each returned link reports `prefilled` and `tracked` for
  what actually happened:

  - **WhatsApp** — `wa.me/<number>`. Prefill ✅
  - **Messenger / Instagram** — `m.me/<page>`, `ig.me/m/<handle>`. Ref ✅, as the `referral` event
  - **Telegram** — `t.me/<bot>`. Ref ✅, as `/start <ref>`
  - **LINE** — `line.me/R/ti/p/@<id>`
  - **Viber** — `viber://pa?chatURI=…`, plus `https://viber.me/…` for desktop. Prefill ✅
  - **WeChat** — a QR ticket, see below. Ref ✅, as the scene id
  - **Teams** — `teams.microsoft.com/l/chat/…`. Prefill ✅
  - **Slack** — `slack.com/app_redirect?app=…`
  - **Discord** — the bot install link
  - **Reddit** — `reddit.com/message/compose?to=…`. Prefill ✅
  - **Mattermost / Rocket.Chat** — your server's own DM URL
  - **Google Chat** — the Marketplace listing
  - **TikTok** — the profile URL
  - **SMS** (Twilio, Plivo, Vonage, Telnyx, Genesys) — `sms:<number>`. Prefill ✅
  - **Email** (all eight) — `mailto:<address>`. Prefill ✅

  Telegram's `start` parameter allows 64 characters of `A-Za-z0-9_-`, so a `ref`
  it would reject is dropped and `tracked: false` reported — better than emitting
  a link that fails to open.

  **Three channels are shaped differently, which is worth knowing before building
  the UI.** WeChat has no shareable URL at all: it mints the code server-side and
  returns a ticket, so the link carries **`qrImageUrl`** — display WeChat's own
  image rather than encoding anything. Discord has no "DM this bot" URL, since a
  bot is reachable only once it is in a server, so the link is the install one.
  Google Chat and TikTok point at a Marketplace listing and a profile because
  neither platform has a direct-message deep link.

  **Five channels need one config field**, because the handle is not derivable
  from the credentials: `appId` (Slack), `publicAccountUri` (Viber), `teamName`
  (Mattermost), `username` (TikTok), `marketplaceAppId` (Google Chat). Without it
  `getChatLink()` returns `null` and the channel is left out of `getChatLinks()`.
  WhatsApp resolves its number from the Graph API once and caches it, or takes
  `displayPhoneNumber` to skip the call; Messenger, Instagram, Telegram, LINE,
  Mattermost and Rocket.Chat resolve their handle the same way.

  **Channels with no such concept omit the method entirely** rather than returning
  null, so the result maps straight onto a list of QR codes with no filtering on
  your side — and TypeScript makes you guard `getChatLink?.()`. That covers push
  (APNs, FCM, Web Push, Expo), which delivers to a device token nobody can scan
  their way into; voice, which places calls rather than opens conversations; and
  msg91, exotel and rcs-twilio, whose alphanumeric sender ids and messaging
  service SIDs cannot receive a reply, making an `sms:` link a dead end.

  `@msgly/core` also exports **`withQuery(base, params)`**, the shared URL builder
  behind these links, so escaping is identical everywhere — a prefilled message
  full of spaces, `&` and emoji survives the round-trip unchanged.

### Patch Changes

- Updated dependencies [7360206]
- Updated dependencies [7360206]
  - @msgly/core@1.11.0

## 1.10.0

### Minor Changes

- 18adeef: Verify the configured phone number at setup time, not at first send.

  Until now these five adapters checked their number was non-empty and nothing
  more. A number with the country code missing, or one belonging to a different
  account entirely, sailed through `verifyCredentials()` and only surfaced later
  as an opaque provider error on a real send — far from the screen where it was
  typed.

  Each adapter now exposes **`verifyPhoneNumber()`**, and `verifyCredentials()`
  calls it, so the normal setup flow gets the check for free and reports which
  field is actually wrong: the key, the secret, or the number. It is exposed
  separately for the case where the number is changed on an already-connected
  account, and for showing the number's status apart from the credential status.

  The check has two stages. First a local E.164 format gate — `isValidE164` and
  `describeE164Problem`, new in `@msgly/core`, which name the specific mistake
  ("missing the leading +", "strip spaces, dashes") rather than saying invalid.
  Then a provider lookup that answers the question a format check cannot: is
  this number actually on this account?

  - **Twilio** — `GET /2010-04-01/Accounts/{SID}/IncomingPhoneNumbers.json`
  - **Genesys SMS** — `GET /api/v2/routing/sms/phonenumbers`
  - **Genesys Voice** — `GET /api/v2/telephony/providers/edges/dids`
  - **Dial** — no extra request: `verifyCredentials` already fetched
    `/api/v1/phone-numbers` and discarded the body. Dial's `fromNumber` may be an
    id, an E.164 number, or a nickname, so it matches on any of them and skips
    the E.164 gate, which would reject two of the three valid forms.

  **An unanswerable lookup is not a failure.** `PhoneNumberCheckResult.status`
  has four values, not two: `owned`, `not_owned`, `malformed`, and
  `inconclusive`. A Genesys OAuth client without `routing:smsPhoneNumber:view`,
  or a restricted Twilio key that cannot list numbers, cannot answer the
  ownership question — reporting that as `not_owned` would make working
  credentials look broken over a missing read permission. Those cases return
  `ok: true` with `status: 'inconclusive'` and a hint explaining why, so only a
  definite `not_owned` or `malformed` fails the check.

  **The provider endpoints are modeled, not fetched.** Twilio's
  `IncomingPhoneNumbers` resource is well documented; the Genesys inventory/DID
  paths and Dial's number-list envelope are written from platform knowledge, the
  same caveat the Genesys adapters already carry throughout. This is why an
  unanswerable lookup fails open: if a path or envelope is wrong, the check
  reports `inconclusive` and setup still succeeds, rather than rejecting a valid
  number. Dial's matcher accepts a bare array plus the plausible wrappers
  (`phoneNumbers`, `phone_numbers`, `data`, `numbers`, `entities`) for the same
  reason.

  Note that `verifyCredentials()` on these five adapters now fails when the
  number is wrong, where before it only checked the key. `@msgly/dial`'s existing
  "healthy key" test fixture had to gain a number for this reason — an empty
  number list now legitimately means "that number is not on this account".

  `@msgly/dial` additionally exports `matchDialFromNumber(body, fromNumber)`,
  the pure matcher behind its check, for callers that already hold a number list.

  Existing `verifyCredentials()` callers need no change: the return type is
  unchanged, and `accountInfo` keeps its current format on success.

### Patch Changes

- Updated dependencies [18adeef]
  - @msgly/core@1.10.0

## 1.9.0

### Minor Changes

- 90e48f6: Add `@msgly/genesys-sms` and `@msgly/genesys-voice` — Genesys Cloud CX
  contact-center messaging and telephony, as a channel-split pair mirroring
  `@msgly/twilio-sms`/`@msgly/twilio-voice`.

  **Auth is OAuth2, not Basic Auth.** Every SMS/voice adapter shipped so far
  authenticates with a static credential pair sent on every request. Genesys
  Cloud instead uses OAuth2 client-credentials: `clientId`/`clientSecret` are
  exchanged for a bearer token (`POST https://login.{region}/oauth/token`),
  cached, and refreshed from the response's `expires_in` before it lapses. Both
  adapters share this token-cache logic, duplicated rather than factored into a
  shared package — two small adapters didn't justify a new internal dependency,
  and the duplication is a handful of lines. `region` also picks the API host
  (`api.{region}`) — Genesys Cloud is region-sharded, and there is no single
  global endpoint the way Twilio has one.

  **Inbound is JSON notifications, not a single synchronous webhook.** Twilio's
  form-encoded POST-per-event model doesn't hold for Genesys Cloud: inbound SMS,
  call events, and status changes all arrive through the Notifications API,
  usually relayed to an HTTP endpoint by a configured webhook integration as a
  JSON body (either a bare event or wrapped `{ topicName, eventBody }`).
  `handleWebhook` on both adapters parses that JSON shape rather than Twilio's
  `application/x-www-form-urlencoded` body — the biggest structural divergence
  from the Twilio template both were built from.

  **Signature verification is a documented assumption, not a fact.** Genesys
  Cloud publishes no single universal webhook-signing header the way Twilio
  documents `X-Twilio-Signature`. Both adapters verify HMAC-SHA256 over the raw
  body against a configurable `webhookSecret` and header name, and — like
  `@msgly/twilio-voice` — reject unverifiable webhooks by default, with an
  explicit `allowUnverifiedWebhooks` escape hatch for callers who authenticate
  requests some other way. Confirm the header/algorithm against your own
  webhook integration before depending on it.

  **`@msgly/genesys-voice` does not invent a fake TwiML.** Twilio Voice can
  build a full IVR inline because TwiML is a documented markup language the
  webhook response returns. Genesys Cloud has no equivalent — flows are authored
  externally in Genesys Architect. Rather than fabricate a DSL, `send()` refuses
  text content outright with an error pointing callers at Architect, and audio
  playback into a live call — which is _not_ a confidently-known single
  Conversations API endpoint — returns an explicit
  `genesys_voice_play_not_implemented` failure instead of guessing at a path.

  Because of that, every capability flag on this adapter is `false`, including
  `media.audio`. The hub gates `send()` on those flags, so advertising audio
  would wave a send through only to fail at runtime, instead of failing fast
  with `UnsupportedFeature` — the exact class of dishonest-capability bug the
  generated capability matrix exists to catch. `@msgly/genesys-voice` is
  therefore an inbound-plus-call-control adapter: `handleWebhook()`,
  `initiateCall()`, `endCall()` and `parseStatuses()` all sit outside `send()`.
  `initiateCall`/`endCall` do call a documented-shape endpoint
  (`POST /api/v2/conversations/calls`, `.../disconnect`), but both are flagged
  in code comments to verify against current Genesys Cloud API docs before
  production use — this was written from platform knowledge, not fetched docs.

  **`@msgly/genesys-sms` stays narrow on purpose.** Text only; no MMS-equivalent
  attachments (the content-management API shape for that isn't modeled), no
  templates, no reactions, no typing. Honest, conservative capabilities over
  guessed-at ones.

  `@msgly/core` registers `genesys-sms` and `genesys-voice` in `KnownChannel`
  and gives both a conservative `CHANNEL_RATE_LIMITS` default — `3/s` for SMS
  (Genesys Cloud's documented messaging-endpoint ceiling is roughly 300
  requests/min per org) and `2/s` for voice (bounded by concurrent
  conversations, same reasoning as the other voice adapters).

### Patch Changes

- Updated dependencies [90e48f6]
  - @msgly/core@1.9.0
