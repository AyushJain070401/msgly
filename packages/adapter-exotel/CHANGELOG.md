# @msgly/exotel

## 1.13.0

### Patch Changes

- @msgly/core@1.13.0

## 1.12.0

### Patch Changes

- Updated dependencies [48807cc]
  - @msgly/core@1.12.0

## 1.11.0

### Patch Changes

- Updated dependencies [7360206]
- Updated dependencies [7360206]
  - @msgly/core@1.11.0

## 1.10.0

### Patch Changes

- Updated dependencies [18adeef]
  - @msgly/core@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [90e48f6]
  - @msgly/core@1.9.0

## 1.8.0

### Patch Changes

- Updated dependencies [8ad88fb]
- Updated dependencies [79a2749]
- Updated dependencies [79a2749]
- Updated dependencies [79a2749]
- Updated dependencies [79a2749]
- Updated dependencies [79a2749]
  - @msgly/core@1.8.0

## 1.7.0

### Patch Changes

- @msgly/core@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies
  - @msgly/core@1.6.0

## 1.5.0

### Patch Changes

- Updated dependencies [1d98daa]
  - @msgly/core@1.5.0

## 1.4.0

### Patch Changes

- Updated dependencies [27fa311]
  - @msgly/core@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [f88b420]
  - @msgly/core@1.3.0

## 1.2.0

### Patch Changes

- Updated dependencies [7bae280]
  - @msgly/core@1.2.0

## 1.1.0

### Minor Changes

- 1abb35e: Add `@msgly/exotel` — SMS for the Indian market.

  Sends via Exotel's REST API and receives inbound SMS from its callback, with
  first-class DLT support (`dltEntityId` / `dltTemplateId`, overridable per
  message so one campaign can span several registered templates) and
  transactional vs. promotional routing.

  Exotel does not sign its webhooks, so the adapter supports a `webhookToken`
  shared secret checked in constant time against `?token=…`. Without it any caller
  that reaches your endpoint can forge inbound SMS — the README says so plainly.

  `verifyCredentials` distinguishes a bad key/token from an account that lives on
  the other regional cluster, which otherwise surfaces as a confusing 404.

### Patch Changes

- Updated dependencies [20e7146]
- Updated dependencies [8f5aa23]
- Updated dependencies [1abb35e]
- Updated dependencies [20e7146]
- Updated dependencies [cacc6be]
- Updated dependencies [e919523]
- Updated dependencies [dd8ce7d]
- Updated dependencies [d0aefc7]
- Updated dependencies [3aa2fdc]
- Updated dependencies [20e7146]
- Updated dependencies [0b22265]
- Updated dependencies [c89d542]
- Updated dependencies [3e28485]
- Updated dependencies [1abb35e]
  - @msgly/core@1.1.0

## 1.1.0

### Minor Changes

- 1abb35e: Add `@msgly/exotel` — SMS for the Indian market.

  Sends via Exotel's REST API and receives inbound SMS from its callback, with
  first-class DLT support (`dltEntityId` / `dltTemplateId`, overridable per
  message so one campaign can span several registered templates) and
  transactional vs. promotional routing.

  Exotel does not sign its webhooks, so the adapter supports a `webhookToken`
  shared secret checked in constant time against `?token=…`. Without it any caller
  that reaches your endpoint can forge inbound SMS — the README says so plainly.

  `verifyCredentials` distinguishes a bad key/token from an account that lives on
  the other regional cluster, which otherwise surfaces as a confusing 404.

### Patch Changes

- Updated dependencies [20e7146]
- Updated dependencies [8f5aa23]
- Updated dependencies [1abb35e]
- Updated dependencies [20e7146]
- Updated dependencies [cacc6be]
- Updated dependencies [e919523]
- Updated dependencies [dd8ce7d]
- Updated dependencies [3aa2fdc]
- Updated dependencies [20e7146]
- Updated dependencies [0b22265]
- Updated dependencies [c89d542]
- Updated dependencies [3e28485]
- Updated dependencies [1abb35e]
  - @msgly/core@1.1.0
