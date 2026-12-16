# @msgly/vonage-sms

📖 **Docs & channel reference:** [https://ayushjain070401.github.io/msgly/](https://ayushjain070401.github.io/msgly/)

Vonage (formerly Nexmo) SMS adapter for [Msgly](https://github.com/AyushJain070401/msgly) — global SMS with signed webhooks.

```bash
npm install @msgly/core @msgly/vonage-sms
```

## Quick start

```typescript
import { createHub } from '@msgly/core';
import { createVonageSmsAdapter } from '@msgly/vonage-sms';

const vonage = createVonageSmsAdapter({
  apiKey: process.env.VONAGE_API_KEY!,
  apiSecret: process.env.VONAGE_API_SECRET!,
  from: 'ACMECO',                                  // or a purchased number
  signatureSecret: process.env.VONAGE_SIGNATURE_SECRET!,
});

const hub = createHub().register(vonage);

await hub.send({
  channel: 'vonage-sms',
  account: { channel: 'vonage-sms', channelAccountId: 'ACMECO' },
  contact: { channel: 'vonage-sms', channelUserId: '447700900000' },
  content: { type: 'text', text: 'hello from msgly' },
});
```

## A 200 response does not mean delivered

Vonage returns HTTP 200 even for rejected messages — the real result is a
per-message `status` code, where only `"0"` means accepted. This adapter checks
that code and returns a failed receipt otherwise, with the common ones
translated into readable text (`15` → invalid sender address for that country,
`29` → non-whitelisted destination while your account is in trial, and so on).

## Signed webhooks

Enable signed webhooks in Dashboard → Settings, then pass `signatureSecret`.
The adapter recomputes the HMAC over the sorted parameters and compares it in
constant time, so a tampered payload is rejected even with a valid-looking
signature.

Vonage's legacy `md5hash` scheme is **not supported** — Web Crypto has no MD5,
and the adapter throws a clear error telling you to switch the account to
SHA-256 rather than silently accepting unverified requests.

Without `signatureSecret`, `verifySignature` returns `true` for everything.

## Unicode

Any message containing characters outside GSM-7 (emoji, Devanagari, Chinese, …)
is automatically sent with `type: unicode`. Sending them as plain `text` would
silently mangle the message.

## Checking the sender

`verifyCredentials()` validates `from` as well as the key and secret, so a wrong
sender is caught where it was typed rather than on the first send. The check is
also exposed on its own:

```typescript
const check = await adapter.verifyPhoneNumber();
// { ok: false, status: 'not_owned', phoneNumber: '+15551234567', hint: '…' }
```

For a number it first checks the value is valid E.164 — naming the actual
mistake, such as a missing `+` or leftover dashes — then asks Vonage whether the
number is on this account via `GET /account/numbers`, which also catches a valid
number belonging to a *different* Vonage account. Vonage returns each `msisdn`
without a leading `+`, so the comparison is on digits and either form matches.

`status` is `owned`, `not_owned`, `malformed`, or `inconclusive`. The last one
matters: a key that cannot list numbers can't answer the ownership question, so
the check reports `ok: true` with `inconclusive` rather than calling a working
number invalid. Only `not_owned` and `malformed` fail.

**An alphanumeric sender ID is always `inconclusive`.** It is registered with the
destination carrier rather than rented on your account, so there is nothing to
look it up against — and running the E.164 gate on one would reject a valid
configuration.

## Authentication

Every outbound call (SMS send, balance, rented numbers) authenticates with an
HTTP Basic `Authorization` header built from `apiKey:apiSecret`. Credentials
never appear in URLs or request bodies. Vonage is retiring query and body
key/secret authentication on 30 Nov 2026, so this adapter is already compliant.

This adapter uses Vonage's legacy SMS API. Vonage recommends the
[Messages API](https://developer.vonage.com/en/messages/overview) for new
integrations. This package does not use it yet.

## License

MIT
