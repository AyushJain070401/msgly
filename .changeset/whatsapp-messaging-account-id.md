---
'@msgly/whatsapp': patch
---

Add an optional `messagingAccountId` to `WhatsAppConfig`. When set, it is sent as
`messaging_account_id` on every POST to `/{phone-number-id}/messages`: `send()`,
`sendTypingIndicator()`, `markAsRead()` and `sendReaction()`.

A number can belong to more than one messaging account. Without the field Meta
bills one it picks, and a token that cannot use that account fails every send
with `(#10) Viewer cannot access the provided Paid Message Account`. Meta plans
to make the field required in a 2027 Graph API version for tokens that can reach
more than one account on a number. Unset, requests are unchanged.

`send()` now also returns Meta's `message_status` as `messageStatus` on the
receipt: `accepted`, or `held_for_quality_assessment` when Meta is holding a
marketing message for a quality check. It is absent when Meta does not send it.
The return type is the new `WhatsAppDeliveryReceipt`, a `DeliveryReceipt` with
that one optional field.
