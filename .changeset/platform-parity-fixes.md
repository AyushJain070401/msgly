---
'@msgly/smtp': minor
'@msgly/msteams': minor
'@msgly/instagram': minor
'@msgly/genesys-sms': patch
'@msgly/vonage-sms': patch
---

Keep five adapters working through recent platform changes. Every new option is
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
