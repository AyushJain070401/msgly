---
'@msgly/genesys-sms': minor
'@msgly/genesys-voice': minor
'@msgly/instagram': patch
---

Genesys webhooks get an honest auth model and retryable send errors, and Instagram stops putting the access token in URLs.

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
