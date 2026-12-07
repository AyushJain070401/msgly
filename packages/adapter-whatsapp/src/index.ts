import type {
  Adapter,
  ChatLink,
  ChatLinkOptions,
  AdapterCapabilities,
  CredentialsCheckResult,
  DeliveryReceipt,
  DeliveryStatus,
  InboundMessage,
  MediaFile,
  MediaReference,
  MessageContent,
  OutboundMessage,
  WebhookRequest,
} from '@msgly/core';
import { withQuery } from '@msgly/core';

export interface WhatsAppConfig {
  /**
   * The number people dial, in E.164 (`+919876543210`). Optional: without it
   * `getChatLink()` looks it up from the Graph API once and caches it. Set it
   * to skip that call.
   */
  displayPhoneNumber?: string;
  /** WhatsApp Business Phone Number ID (numeric, from Meta dashboard). */
  phoneNumberId: string;
  /** Meta WhatsApp Business access token. */
  accessToken: string;
  /** App secret — used for X-Hub-Signature-256 verification. */
  appSecret: string;
  /** Verify token for the GET /webhook subscription handshake. */
  verifyToken: string;
  /**
   * WhatsApp Business Account ID. Required for template management,
   * phone number list, WABA info, and webhook subscription operations.
   */
  wabaId?: string;
  /**
   * Meta / Facebook App ID. Required for profile picture upload
   * (Resumable Upload API) and token introspection (debugToken).
   */
  appId?: string;
  /**
   * Set when this number runs Coexistence — the WhatsApp Business *app* and the
   * Cloud API on the same number at once.
   *
   * It does not switch the API on (that happens during Embedded Signup); it
   * tells the adapter to advertise the 20 messages/second ceiling Meta applies
   * to dual-platform numbers, so `sendBulk` paces to the real limit instead of
   * the higher API-only default.
   */
  coexistence?: boolean;
  /** Override for tests. */
  apiBase?: string;
  apiVersion?: string;
  /**
   * The messaging account Meta should bill, sent as `messaging_account_id` on
   * every POST to `/{phone-number-id}/messages`.
   *
   * A number can belong to more than one messaging account. Without this, Meta
   * bills one it picks, and a token that cannot use that account fails every
   * send with `(#10) Viewer cannot access the provided Paid Message Account`.
   * Meta plans to make it required in a 2027 Graph API version for tokens that
   * can reach more than one account on a number. Unset, requests are unchanged.
   */
  messagingAccountId?: string;
}

// ---------- Resource types ----------

export interface WhatsAppBusinessProfile {
  about?: string;
  address?: string;
  description?: string;
  email?: string;
  /** Current profile picture CDN URL (read-only from getBusinessProfile). */
  profilePictureUrl?: string;
  websites?: string[];
  /** Industry vertical, e.g. "RETAIL", "TECHNOLOGY". */
  vertical?: string;
}

export interface WhatsAppTemplate {
  id: string;
  name: string;
  /** "APPROVED" | "PENDING" | "REJECTED" | "PAUSED" */
  status: string;
  category: string;
  language: string;
  components?: unknown[];
  qualityScore?: { score?: string };
}

export interface WhatsAppPhoneNumber {
  id: string;
  displayPhoneNumber: string;
  verifiedName: string;
  qualityRating?: string;
  /** "APPROVED" | "AVAILABLE_WITHOUT_REVIEW" | "DECLINED" | "PENDING_REVIEW" | "NONE" */
  nameStatus?: string;
  /** "VERIFIED" | "EXPIRED" | "NOT_VERIFIED" */
  codeVerificationStatus?: string;
}

export interface WhatsAppWabaInfo {
  id: string;
  name?: string;
  currency?: string;
  messageTemplateNamespace?: string;
  timezoneId?: string;
}

export interface WhatsAppTokenInfo {
  appId?: string;
  /** "USER" | "PAGE" | "APP" | "SYSTEM_USER" */
  type?: string;
  isValid: boolean;
  /** Unix timestamp when the token expires (0 = no expiry). */
  expiresAt?: number;
  scopes?: string[];
  userId?: string;
  /**
   * Granular scope list returned by Meta's /debug_token.
   * Each entry carries the scope name and the WABA/page IDs the token has
   * that scope for — useful for auto-discovering the WABA ID during
   * Facebook Embedded Signup without requiring the user to enter it manually.
   */
  granularScopes?: Array<{ scope: string; targetIds?: string[] }>;
}

// ---------- Coexistence ----------

/**
 * Webhook fields a Coexistence number needs, on top of the usual `messages`.
 * Pass to `setAppWebhookFields` — without these the app receives nothing about
 * what the business types on their phone.
 */
export const COEXISTENCE_WEBHOOK_FIELDS = [
  'messages',
  'history',
  'smb_app_state_sync',
  'smb_message_echoes',
] as const;

/**
 * A message the business sent from the WhatsApp Business *app* on their phone,
 * echoed to the webhook so server-side code can see it.
 *
 * These are outbound — the business is the sender, `contact` is the customer
 * who received it. Treating an echo as an inbound customer message makes a bot
 * reply to its own operator, which is why they arrive through their own
 * parser rather than `handleWebhook`.
 */
export interface WhatsAppMessageEcho {
  /** Platform message id (`wamid...`). */
  externalId: string;
  /** The customer on the other side of the conversation. */
  contact: import('@msgly/core').ContactRef;
  account: import('@msgly/core').AccountRef;
  content: MessageContent;
  timestamp: string;
  raw: unknown;
}

/** One conversation's worth of back-filled history. */
export interface WhatsAppHistoryThread {
  /** The customer's phone number — the thread key. */
  contactId: string;
  messages: Array<{
    externalId: string;
    /** Who sent it: `business` when the echo came from this number. */
    direction: 'inbound' | 'outbound';
    content: MessageContent;
    timestamp: string;
    /** Delivery state at the time of export, when WhatsApp reports one. */
    status?: string;
    raw: unknown;
  }>;
}

/**
 * A chunk of back-filled history. Meta delivers up to ~180 days across several
 * webhooks, so `progress` and `chunkOrder` say where in the export you are —
 * history is not complete until `progress` reaches 100.
 */
export interface WhatsAppHistoryChunk {
  /** Meta's phase label for this stage of the export. */
  phase?: string;
  /** Monotonic index of this chunk within the export. */
  chunkOrder?: number;
  /** Percentage of the export delivered so far, 0-100. */
  progress?: number;
  threads: WhatsAppHistoryThread[];
}

/** A contact from the business's own phone address book. */
export interface WhatsAppSyncedContact {
  phoneNumber: string;
  fullName?: string;
  firstName?: string;
  /** What happened to the contact, e.g. "add" / "remove". */
  action?: string;
  timestamp?: string;
}

/** Whether a number is running Coexistence. */
export interface WhatsAppCoexistenceStatus {
  /** True when the number is also live in the WhatsApp Business app. */
  isOnBusinessApp: boolean;
  /** Meta's own label, e.g. "CLOUD_API" | "BUSINESS_APP" | "NOT_APPLICABLE". */
  platformType?: string;
}

// ---------- Adapter interface ----------

/**
 * Meta's pacing signal on a Cloud API send: `accepted`, or
 * `held_for_quality_assessment` when Meta is holding a marketing message while
 * it checks quality. Kept open to strings Meta may add later.
 */
export type WhatsAppMessageStatus = 'accepted' | 'held_for_quality_assessment' | (string & {});

/** The receipt `send()` returns, with Meta's `message_status` when it sent one. */
export interface WhatsAppDeliveryReceipt extends DeliveryReceipt {
  /** Absent on older Graph API responses and on failed sends. */
  messageStatus?: WhatsAppMessageStatus;
}

export interface WhatsAppAdapter extends Adapter {
  readonly channel: 'whatsapp';

  send(message: OutboundMessage): Promise<WhatsAppDeliveryReceipt>;

  /** Translate a WhatsApp status webhook into DeliveryReceipts. */
  parseStatuses(rawBody: unknown): DeliveryReceipt[];

  // ---- Business profile ----

  /**
   * Fetch the WhatsApp Business profile for the configured phone number.
   * Fields: about, address, description, email, profilePictureUrl, websites, vertical.
   */
  getBusinessProfile(): Promise<WhatsAppBusinessProfile>;

  /**
   * Update one or more fields of the WhatsApp Business profile.
   * Pass only the fields you want to change.
   */
  updateBusinessProfile(
    updates: Partial<Omit<WhatsAppBusinessProfile, 'profilePictureUrl'>>,
  ): Promise<void>;

  /**
   * Upload a new profile picture for the WhatsApp Business account.
   * Internally uses Meta's Resumable Upload API to obtain a handle, then
   * sets it via the whatsapp_business_profile endpoint.
   * Requires `config.appId` to be set.
   */
  uploadProfilePicture(file: MediaFile): Promise<void>;

  // ---- Display name ----

  /**
   * Fetch the current verified name and its review status for the configured
   * phone number. `nameStatus` will be one of: "APPROVED",
   * "AVAILABLE_WITHOUT_REVIEW", "DECLINED", "PENDING_REVIEW", "NONE".
   */
  getDisplayName(): Promise<{ displayName: string; nameStatus: string }>;

  /**
   * Request a display name change. The new name goes through WhatsApp's review
   * process — the returned `decision` may be "APPROVED", "PENDING", or similar.
   */
  requestDisplayName(newName: string): Promise<{ decision: string }>;

  // ---- Two-step verification PIN ----

  /**
   * Set or update the two-step verification PIN for the registered phone number.
   * Must be a 6-digit numeric string.
   */
  setTwoStepPin(pin: string): Promise<void>;

  /** Remove (disable) the two-step verification PIN for the phone number. */
  removeTwoStepPin(): Promise<void>;

  // ---- Message templates ----

  /** List templates in the WABA. Requires `config.wabaId`. */
  listTemplates(options?: {
    limit?: number;
    /** Pagination cursor from a previous call's `nextCursor`. */
    after?: string;
  }): Promise<{ templates: WhatsAppTemplate[]; nextCursor?: string }>;

  /** Create a new message template. Requires `config.wabaId`. */
  createTemplate(template: {
    name: string;
    category: string;
    language: string;
    components: unknown[];
  }): Promise<{ id: string; status: string }>;

  /** Edit an existing template's components or category. */
  editTemplate(
    templateId: string,
    updates: { components?: unknown[]; category?: string },
  ): Promise<void>;

  /**
   * Delete a template by name (removes all language variants).
   * Pass `templateId` to delete only a specific variant.
   * Requires `config.wabaId`.
   */
  deleteTemplate(templateName: string, templateId?: string): Promise<void>;

  // ---- Phone number registration ----

  /**
   * Add a new phone number to the WABA (step 1 of the registration flow).
   * After this call, use `requestVerificationCode` → `verifyCode` → `registerPhoneNumber`
   * to complete activation. Requires `config.wabaId`.
   */
  createPhoneNumber(input: {
    /** Country calling code (e.g. "1" for US, "44" for UK). */
    cc: string;
    /** Local phone number without country code or leading zeros. */
    phoneNumber: string;
    /** Display name for this number — goes through WhatsApp's review process. */
    verifiedName: string;
  }): Promise<{ id: string }>;

  /**
   * Request an OTP to verify phone number ownership.
   * `codeMethod`: "SMS" or "VOICE". `language`: BCP-47 code, e.g. "en_US".
   */
  requestVerificationCode(options: {
    codeMethod: 'SMS' | 'VOICE';
    language: string;
  }): Promise<void>;

  /** Verify the OTP received via SMS/voice. */
  verifyCode(code: string): Promise<void>;

  /**
   * Register the verified phone number with WhatsApp Cloud API.
   * `pin` is the 6-digit two-step verification PIN.
   */
  registerPhoneNumber(pin: string): Promise<void>;

  // ---- Phone numbers ----

  /** List all phone numbers in the WABA. Requires `config.wabaId`. */
  listPhoneNumbers(): Promise<WhatsAppPhoneNumber[]>;

  /**
   * Get details for a specific phone number.
   * Defaults to `config.phoneNumberId` if no id is passed.
   */
  getPhoneNumberInfo(phoneNumberId?: string): Promise<WhatsAppPhoneNumber>;

  // ---- WABA-level operations ----

  /** Get WABA metadata (id, name, currency, template namespace, timezone). Requires `config.wabaId`. */
  getWabaInfo(): Promise<WhatsAppWabaInfo>;

  /** Get apps subscribed to this WABA's webhook. Requires `config.wabaId`. */
  getSubscribedApps(): Promise<Array<{ id: string; name?: string }>>;

  /**
   * Subscribe the current app to WABA-level webhook events.
   * Required once per app/WABA pair — after this call, WhatsApp delivers
   * webhook events to the app's configured callback URL.
   *
   * Pass `overrideCallbackUri` to route this WABA's events to a different URL
   * than the app-level default — useful for per-tenant or per-channel routing.
   * When set, `verifyToken` is required for the GET handshake on that URL.
   *
   * Requires `config.wabaId`.
   */
  subscribeToWebhook(options?: {
    /** Per-WABA override URL (overrides the app-level callback URL). */
    overrideCallbackUri?: string;
    /** Verify token for the GET handshake on `overrideCallbackUri`. */
    verifyToken?: string;
  }): Promise<void>;

  /**
   * Unsubscribe the current app from WABA-level webhook events.
   * Call this when a WhatsApp channel is disconnected to stop delivering webhooks.
   * Requires `config.wabaId`.
   */
  unsubscribeFromWebhook(): Promise<void>;

  /**
   * Configure which webhook fields the Meta App subscribes to at the app level.
   * Run once during initial app setup (or to change the field list).
   * Common fields: `messages`, `message_template_status_update`, `account_alerts`.
   * Requires `config.appId` + `config.appSecret` (uses app access token internally).
   */
  setAppWebhookFields(fields: string[]): Promise<void>;

  /**
   * Cross-channel no-op for compatibility. WhatsApp's typing bubble requires a
   * message ID — use `sendTypingIndicator(contact, externalMessageId)` instead.
   * This method exists so generic hub code (`await adapter.sendTyping?.(contact)`)
   * compiles without channel-specific branching.
   */
  sendTyping(contact: import('@msgly/core').ContactRef): Promise<void>;

  /**
   * Show a real typing indicator to the contact in WhatsApp.
   * Calls `POST /{phoneNumberId}/messages` with `status:"read"` +
   * `typing_indicator:{type:"text"}` using the inbound `externalMessageId`.
   * The typing bubble disappears after ~25 seconds or when you send a message.
   *
   * @param contact   The contact to show typing to.
   * @param externalMessageId  The `externalId` of the most recent inbound message
   *                           from this contact — required by the Cloud API.
   */
  sendTypingIndicator(
    contact: import('@msgly/core').ContactRef,
    externalMessageId: string,
  ): Promise<void>;

  /**
   * React to a message with an emoji, or pass an empty string to remove a
   * reaction this business previously sent.
   *
   * @param externalMessageId  The `externalId` of the message being reacted to.
   */
  sendReaction(
    contact: import('@msgly/core').ContactRef,
    externalMessageId: string,
    emoji: string,
  ): Promise<void>;

  /**
   * Mark an inbound message as read (shows the sender's double-tick as blue).
   * This is a separate operation from the typing indicator — you can call it
   * independently to acknowledge receipt without showing a typing bubble.
   */
  markAsRead(externalMessageId: string): Promise<void>;

  // ---- Coexistence ----

  /**
   * Parse an `smb_message_echoes` webhook — messages the business typed on
   * their phone. Returns `[]` for any other payload, so it is safe to call on
   * every request alongside `handleWebhook`.
   */
  parseMessageEchoes(rawBody: unknown): WhatsAppMessageEcho[];

  /**
   * Parse a `history` webhook — back-filled conversations delivered in chunks
   * over the minutes after onboarding. Returns `[]` for any other payload.
   *
   * Check `progress` on each chunk: the back-fill is only complete at 100.
   */
  parseHistory(rawBody: unknown): WhatsAppHistoryChunk[];

  /**
   * Parse an `smb_app_state_sync` webhook — the business's phone contacts.
   * Returns `[]` for any other payload.
   */
  parseContactSync(rawBody: unknown): WhatsAppSyncedContact[];

  /**
   * Ask WhatsApp to push the business's contacts and/or chat history to the
   * webhook. Results arrive asynchronously as `smb_app_state_sync` and
   * `history` events — this call only requests them.
   *
   * Meta allows this **once per onboarding**, and the whole sync must finish
   * within 24 hours of onboarding or the customer has to onboard again.
   */
  requestSmbAppData(options?: {
    /** Request the phone address book. Default true. */
    contacts?: boolean;
    /** Request past conversations. Default true. */
    history?: boolean;
  }): Promise<void>;

  /**
   * Check whether this number is running Coexistence, via the phone number's
   * `is_on_biz_app` and `platform_type` fields.
   */
  getCoexistenceStatus(phoneNumberId?: string): Promise<WhatsAppCoexistenceStatus>;

  // ---- Token introspection ----

  /**
   * Inspect an access token using Meta's /debug_token endpoint.
   * Pass `tokenToInspect` to check a specific token; defaults to `config.accessToken`.
   * Requires `config.appId` and `config.appSecret` (used as the app access token).
   */
  debugToken(tokenToInspect?: string): Promise<WhatsAppTokenInfo>;

  /**
   * Exchange a short-lived authorisation code obtained from Facebook's Embedded
   * Signup flow for a permanent user/system-user access token.
   * Calls `GET /oauth/access_token` with the app credentials.
   * Requires `config.appId` and `config.appSecret`.
   */
  exchangeCodeForToken(input: {
    code: string;
    redirectUri?: string;
  }): Promise<{ accessToken: string; tokenType: string; expiresIn?: number }>;

  /**
   * Like `verifySignature` but returns the failure reason, making it easier to
   * debug 403s in production: `'no_secret'` | `'no_signature'` |
   * `'bad_format'` | `'mismatch'`.
   */
  verifySignatureVerbose(req: import('@msgly/core').WebhookRequest): Promise<{
    ok: boolean;
    reason?: 'no_secret' | 'no_signature' | 'bad_format' | 'mismatch';
  }>;
}

const GRAPH_API = 'https://graph.facebook.com';

const CAPABILITIES: AdapterCapabilities = {
  text: true,
  media: { image: true, video: true, audio: true, file: true },
  interactive: { buttons: true, quickReplies: true, lists: true, ctaUrl: true },
  templates: true,
  reactions: true,
  typing: true,
};

/**
 * WhatsApp native markdown formatting helpers.
 * WhatsApp auto-parses these markers — no `format` hint needed on TextContent.
 *
 * @example
 * content: { type: 'text', text: `${fmt.bold('Hello')} ${fmt.italic('world')}` }
 */
export const fmt = {
  bold: (t: string) => `*${t}*`,
  italic: (t: string) => `_${t}_`,
  strikethrough: (t: string) => `~${t}~`,
  monospace: (t: string) => `\`\`\`${t}\`\`\``,
  escape: (t: string) => t,
};

function randomId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function hmacSha256Hex(secret: string, message: Uint8Array): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(
    await globalThis.crypto.subtle.sign('HMAC', key, message as BufferSource),
  );
  let out = '';
  for (let i = 0; i < sig.length; i++) out += sig[i]!.toString(16).padStart(2, '0');
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * WhatsApp reports the business number as a display string ("+1 555-0100") in
 * history metadata but as bare digits on a message, so they only compare after
 * stripping everything that is not a digit.
 */
function normaliseNumber(n: string): string {
  return n.replace(/\D/g, '');
}

function mapStatus(status: string): DeliveryStatus | null {
  switch (status) {
    case 'sent':
      return 'sent';
    case 'delivered':
      return 'delivered';
    case 'read':
      return 'read';
    case 'failed':
      return 'failed';
    default:
      return null;
  }
}

/**
 * Meta codes where the *recipient* is the problem — the number is not on
 * WhatsApp, or cannot be messaged at all. Safe for a suppression store to act
 * on. Deliberately tiny: wrongly suppressing a reachable customer is far worse
 * than retrying a dead number, so anything ambiguous stays off this list.
 */
const RECIPIENT_FATAL_CODES = new Set([
  131021, // Recipient cannot be sender (messaging your own number)
  131026, // Message undeliverable — not a WhatsApp user, or cannot receive
]);

/**
 * Codes a retry can plausibly fix: throttles, upstream hiccups, maintenance.
 */
const TRANSIENT_CODES = new Set([
  1, // API unknown — transient server-side fault
  2, // API service temporarily unavailable
  4, // API too many calls
  80007, // Rate limit
  130429, // Cloud API message throughput limit hit
  131000, // Generic "something went wrong" on Meta's side
  131016, // Service unavailable
  131048, // Spam rate limit hit
  131056, // (Business, recipient) pair rate limit hit
]);

/**
 * Codes a retry will never fix: bad credentials, malformed requests, unknown
 * or paused templates, a closed 24-hour window. Retrying these burns the retry
 * budget and the API quota to arrive at the same failure.
 */
const FATAL_CODES = new Set([
  0, // Cannot parse access token
  3, // Method/permission not allowed for this app
  10, // Permission denied
  33, // Object does not exist, or the token cannot see it
  100, // Invalid parameter
  190, // Access token expired, revoked, or invalid
  131005, // Access denied
  131008, // Required parameter missing
  131009, // Parameter value not valid
  131031, // Business account locked or restricted
  131042, // Business eligibility / payment issue
  131045, // Number not registered (incorrect certificate)
  131047, // Re-engagement required — 24h window closed, send a template
  131051, // Unsupported message type
  131052, // Media download error (the link Meta was given is bad)
  131053, // Media upload error
  132000, // Template parameter count mismatch
  132001, // Template does not exist in this language
  132005, // Hydrated template text too long
  132007, // Template format character policy violated
  132012, // Template parameter format mismatch
  132015, // Template is paused
  132016, // Template is disabled
  133010, // Phone number not registered
  135000, // Generic user error — the request itself is wrong
]);

/**
 * Split a Meta error code into the two questions the core actually asks:
 * should we retry, and should we suppress this recipient.
 *
 * WhatsApp answers almost everything with HTTP 400 and puts the real cause in
 * `error.code`, so the status line alone cannot tell a dead number (131026)
 * from a throttle (130429). Unknown codes stay `undefined` and inherit the
 * cautious default: retry, never suppress.
 */
function classifyError(code: number | undefined): {
  permanent?: boolean;
  retryable?: boolean;
} {
  if (code === undefined) return {};
  if (RECIPIENT_FATAL_CODES.has(code)) return { permanent: true, retryable: false };
  if (TRANSIENT_CODES.has(code)) return { permanent: false, retryable: true };
  // 200-299 is Meta's permission-error block.
  if (FATAL_CODES.has(code) || (code >= 200 && code <= 299)) return { retryable: false };
  return {};
}

/**
 * Meta's `error.message` is often just `(#100) Invalid parameter`. The sentence
 * that says what is actually wrong lives in `error_data.details`, so keep both.
 */
function errorMessage(error: WhatsAppApiError | undefined, fallback: string): string {
  const base = error?.message ?? fallback;
  const details = error?.error_data?.details;
  return details && details !== base ? `${base}: ${details}` : base;
}

function toWhatsAppMessage(content: MessageContent): Record<string, unknown> {
  switch (content.type) {
    case 'text':
      return { type: 'text', text: { body: content.text } };

    case 'image':
    case 'video':
    case 'audio': {
      const mediaPayload =
        content.mediaRef.kind === 'platform-id'
          ? { id: content.mediaRef.value }
          : { link: content.mediaRef.value };
      return {
        type: content.type,
        [content.type]: {
          ...mediaPayload,
          ...(content.caption && content.type !== 'audio'
            ? { caption: content.caption }
            : {}),
        },
      };
    }

    case 'file': {
      const docPayload =
        content.mediaRef.kind === 'platform-id'
          ? { id: content.mediaRef.value }
          : { link: content.mediaRef.value };
      return {
        type: 'document',
        document: {
          ...docPayload,
          // Without this WhatsApp names the file after the URL it fetched, or
          // shows nothing at all for an uploaded id.
          ...(content.mediaRef.filename
            ? { filename: content.mediaRef.filename }
            : {}),
          ...(content.caption ? { caption: content.caption } : {}),
        },
      };
    }

    case 'location':
      return {
        type: 'location',
        location: {
          latitude: content.latitude,
          longitude: content.longitude,
          ...(content.name ? { name: content.name } : {}),
          ...(content.address ? { address: content.address } : {}),
        },
      };

    case 'interactive': {
      // WhatsApp supports at most 3 reply buttons. Flatten 2D → 1D then take first 3.
      const flat = Array.isArray(content.buttons[0])
        ? (content.buttons as import('@msgly/core').InteractiveButton[][]).flat()
        : (content.buttons as import('@msgly/core').InteractiveButton[]);
      return {
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: content.text },
          action: {
            buttons: flat.slice(0, 3).map((b) => ({
              type: 'reply',
              reply: { id: b.id, title: b.label.slice(0, 20) },
            })),
          },
        },
      };
    }

    case 'list': {
      // WhatsApp allows at most 10 rows across *all* sections, so fill sections
      // in order until the budget runs out and drop the ones left empty.
      let budget = 10;
      const sections = content.sections
        .slice(0, 10)
        .map((sec) => {
          const rows = sec.rows.slice(0, budget);
          budget -= rows.length;
          return {
            ...(sec.title ? { title: sec.title.slice(0, 24) } : {}),
            rows: rows.map((r) => ({
              id: r.id,
              title: r.title.slice(0, 24),
              ...(r.description
                ? { description: r.description.slice(0, 72) }
                : {}),
            })),
          };
        })
        .filter((sec) => sec.rows.length > 0);

      return {
        type: 'interactive',
        interactive: {
          type: 'list',
          ...(content.header
            ? { header: { type: 'text', text: content.header.slice(0, 60) } }
            : {}),
          body: { text: content.text },
          ...(content.footer
            ? { footer: { text: content.footer.slice(0, 60) } }
            : {}),
          action: {
            // WhatsApp caps the button label at 20 chars.
            button: content.buttonLabel.slice(0, 20),
            sections,
          },
        },
      };
    }

    case 'cta_url':
      return {
        type: 'interactive',
        interactive: {
          type: 'cta_url',
          ...(content.header
            ? { header: { type: 'text', text: content.header.slice(0, 60) } }
            : {}),
          body: { text: content.text },
          ...(content.footer
            ? { footer: { text: content.footer.slice(0, 60) } }
            : {}),
          action: {
            name: 'cta_url',
            parameters: {
              display_text: content.buttonLabel.slice(0, 20),
              url: content.url,
            },
          },
        },
      };

    case 'template': {
      // `components` wins over `variables` when both are present (pass-through for
      // rich templates with headers, URL buttons, quick-reply payloads, etc.)
      const templateComponents: unknown[] | undefined = content.components
        ? content.components
        : content.variables
          ? [
              {
                type: 'body',
                parameters: Object.values(content.variables).map((v) => ({
                  type: 'text',
                  text: v,
                })),
              },
            ]
          : undefined;
      return {
        type: 'template',
        template: {
          name: content.templateName,
          language: { code: content.language },
          ...(templateComponents ? { components: templateComponents } : {}),
        },
      };
    }

    default:
      throw new Error('Unsupported content type for WhatsApp');
  }
}

function parseContent(m: WhatsAppInboundMessage): MessageContent | null {
  switch (m.type) {
    case 'text':
      return m.text?.body ? { type: 'text', text: m.text.body } : null;
    case 'image':
      return m.image
        ? {
            type: 'image',
            mediaRef: {
              kind: 'platform-id',
              value: m.image.id,
              mimeType: m.image.mime_type,
            },
            ...(m.image.caption ? { caption: m.image.caption } : {}),
          }
        : null;
    case 'video':
      return m.video
        ? {
            type: 'video',
            mediaRef: {
              kind: 'platform-id',
              value: m.video.id,
              mimeType: m.video.mime_type,
            },
            ...(m.video.caption ? { caption: m.video.caption } : {}),
          }
        : null;
    case 'audio':
      return m.audio
        ? {
            type: 'audio',
            mediaRef: {
              kind: 'platform-id',
              value: m.audio.id,
              mimeType: m.audio.mime_type,
            },
          }
        : null;
    case 'document':
      return m.document
        ? {
            type: 'file',
            mediaRef: {
              kind: 'platform-id',
              value: m.document.id,
              mimeType: m.document.mime_type,
              ...(m.document.filename ? { filename: m.document.filename } : {}),
            },
            ...(m.document.caption ? { caption: m.document.caption } : {}),
          }
        : null;
    case 'location':
      return m.location
        ? {
            type: 'location',
            latitude: m.location.latitude,
            longitude: m.location.longitude,
            ...(m.location.name ? { name: m.location.name } : {}),
            ...(m.location.address ? { address: m.location.address } : {}),
          }
        : null;
    case 'sticker':
      return m.sticker
        ? {
            type: 'image',
            mediaRef: {
              kind: 'platform-id',
              value: m.sticker.id,
              mimeType: m.sticker.mime_type ?? 'image/webp',
            },
          }
        : null;
    case 'contacts': {
      if (!m.contacts?.length) return null;
      const names = m.contacts
        .map((c) => c.name?.formatted_name ?? c.name?.first_name ?? '')
        .filter(Boolean);
      return { type: 'text', text: names.join(', ') || 'Shared contact' };
    }
    case 'reaction':
      // Empty emoji = reaction removed. Return null to skip no-op removals,
      // or a text message with the emoji so the bot pipeline can act on reactions.
      return m.reaction?.emoji
        ? { type: 'text', text: m.reaction.emoji }
        : null;
    case 'order':
      if (!m.order) return null;
      return {
        type: 'text',
        text: `Order from catalog ${m.order.catalog_id}${m.order.text ? ': ' + m.order.text : ''}`,
      };
    case 'button':
    case 'interactive':
      if (m.button?.text) return { type: 'text', text: m.button.text };
      if (m.interactive?.button_reply?.title)
        return { type: 'text', text: m.interactive.button_reply.title };
      if (m.interactive?.list_reply?.title)
        return { type: 'text', text: m.interactive.list_reply.title };
      if (m.interactive?.type === 'nfm_reply') {
        const nfm = m.interactive.nfm_reply;
        const body = nfm?.body?.text ?? '';
        const parsed = nfm?.response_json
          ? (() => { try { return JSON.stringify(JSON.parse(nfm.response_json)); } catch { return nfm.response_json; } })()
          : '';
        return { type: 'text', text: body || parsed || 'Flow response' };
      }
      return null;
    case 'system':
    case 'unsupported':
      // System messages (number changes, identity updates) and unsupported types
      // are not user-initiated messages. Return null to skip them in the pipeline.
      return null;
    default:
      return null;
  }
}

/**
 * WhatsApp Cloud API adapter.
 *
 * Key concepts:
 *
 *  1. 24-hour customer service window: free-form messages (text/media)
 *     can only be sent within 24h of a user's last inbound message. Outside
 *     that window, you MUST send a pre-approved template.
 *
 *  2. Templates: created and approved in the Meta dashboard. Use them
 *     via content type "template" with templateName, language, and
 *     variables. Variables are sent as positional body parameters.
 *
 *  3. Status callbacks: WhatsApp sends sent/delivered/read/failed updates
 *     as separate webhook events. Use `parseStatuses(rawBody)` if you want
 *     granular delivery tracking.
 *
 *  4. Media: WhatsApp accepts either an uploaded media id (via uploadMedia)
 *     or a public URL passed inline.
 */
export function createWhatsAppAdapter(config: WhatsAppConfig): WhatsAppAdapter {
  const apiBase = (): string => config.apiBase ?? GRAPH_API;
  const apiVersion = (): string => config.apiVersion ?? 'v23.0';
  const sendUrl = (): string =>
    `${apiBase()}/${apiVersion()}/${config.phoneNumberId}/messages`;
  const withAccount = <T extends object>(body: T): T =>
    config.messagingAccountId
      ? { ...body, messaging_account_id: config.messagingAccountId }
      : body;
  const mediaUrl = (): string =>
    `${apiBase()}/${apiVersion()}/${config.phoneNumberId}/media`;
  const authHeaders = (): Record<string, string> => ({
    authorization: `Bearer ${config.accessToken}`,
    'content-type': 'application/json',
  });

  async function send(message: OutboundMessage): Promise<WhatsAppDeliveryReceipt> {
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: message.contact.channelUserId,
      ...(message.replyTo ? { context: { message_id: message.replyTo } } : {}),
      ...toWhatsAppMessage(message.content),
    };

    const res = await fetch(sendUrl(), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(withAccount(payload)),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id: string; message_status?: string }>;
      error?: WhatsAppApiError;
    };

    if (res.status >= 200 && res.status < 300 && data.messages?.[0]) {
      return {
        messageId: message.id,
        externalId: data.messages[0].id,
        status: 'sent',
        ...(data.messages[0].message_status
          ? { messageStatus: data.messages[0].message_status }
          : {}),
        timestamp: new Date().toISOString(),
        recipientId: message.contact.channelUserId,
      };
    }

    // `error.code` is Meta's application code (131026, 190, ...), not the HTTP
    // status — that is almost always 400 and says nothing useful.
    return {
      messageId: message.id,
      status: 'failed',
      timestamp: new Date().toISOString(),
      recipientId: message.contact.channelUserId,
      error: {
        code: `wa_${data.error?.code ?? res.status}`,
        message: errorMessage(data.error, `HTTP ${res.status}`),
        ...classifyError(data.error?.code),
      },
    };
  }

  async function handleWebhook(req: WebhookRequest): Promise<InboundMessage[]> {
    const body = req.body as WhatsAppWebhookBody;
    if (!body.entry || body.entry.length === 0) return [];

    const messages: InboundMessage[] = [];
    for (const entry of body.entry) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (!value) continue;
        // Coexistence adds `history` and `smb_message_echoes`, which also carry
        // messages — but they are back-fill and the business's own outgoing
        // mail, not new customer input. Feeding either to a bot would make it
        // answer its own operator, so only the `messages` field is inbound.
        // (`field` is absent on some older fixtures; treat that as `messages`.)
        if (change.field && change.field !== 'messages') continue;
        if (value.statuses && value.statuses.length > 0) continue;

        for (const m of value.messages ?? []) {
          const content = parseContent(m);
          if (!content) continue;

          const profileName = value.contacts?.[0]?.profile?.name;

          const interactionId =
            m.interactive?.button_reply?.id ??
            m.interactive?.list_reply?.id ??
            m.button?.payload;

          const reactionMeta =
            m.type === 'reaction' && m.reaction
              ? { reactionEmoji: m.reaction.emoji ?? null, reactedToMessageId: m.reaction.message_id }
              : null;

          messages.push({
            id: randomId(),
            externalId: m.id,
            channel: 'whatsapp',
            direction: 'inbound',
            account: {
              channel: 'whatsapp',
              channelAccountId:
                value.metadata?.phone_number_id ?? config.phoneNumberId,
            },
            contact: {
              channel: 'whatsapp',
              channelUserId: m.from,
              ...(profileName ? { displayName: profileName } : {}),
              // WhatsApp gives `contacts[].profile.name` and nothing else —
              // the Cloud API exposes no end-user profile photo at all.

            },
            content,
            timestamp: new Date(Number(m.timestamp) * 1000).toISOString(),
            raw: m,
            ...(interactionId
              ? { interaction: { id: interactionId, data: interactionId } }
              : {}),
            ...(reactionMeta ? { metadata: reactionMeta } : {}),
          });
        }
      }
    }

    return messages;
  }

  function parseStatuses(rawBody: unknown): DeliveryReceipt[] {
    const body = rawBody as WhatsAppWebhookBody;
    const out: DeliveryReceipt[] = [];

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const s of change.value?.statuses ?? []) {
          const status = mapStatus(s.status);
          if (!status) continue;
          out.push({
            messageId: s.id,
            externalId: s.id,
            status,
            timestamp: new Date(Number(s.timestamp) * 1000).toISOString(),
            ...(s.recipient_id ? { recipientId: s.recipient_id } : {}),
            ...(s.errors?.[0]
              ? {
                  error: {
                    // Same namespace as a failure reported on the send call, so
                    // one `code` check covers both paths.
                    code: `wa_${s.errors[0].code}`,
                    message: errorMessage(
                      s.errors[0],
                      s.errors[0].title ?? 'unknown',
                    ),
                    ...classifyError(s.errors[0].code),
                  },
                }
              : {}),
          });
        }
      }
    }

    return out;
  }

  async function verifySignature(req: WebhookRequest): Promise<boolean> {
    const headerValue = req.headers['x-hub-signature-256'];
    const signatureHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;

    const provided = signatureHeader.slice('sha256='.length);
    const expected = await hmacSha256Hex(config.appSecret, req.rawBody);
    return constantTimeEqualHex(expected, provided);
  }

  function verifyWebhookChallenge(query: WebhookRequest['query']): string | null {
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];
    const tokenVal = Array.isArray(token) ? token[0] : token;
    const challengeVal = Array.isArray(challenge) ? challenge[0] : challenge;
    const modeVal = Array.isArray(mode) ? mode[0] : mode;

    if (modeVal === 'subscribe' && tokenVal === config.verifyToken) {
      return challengeVal ?? null;
    }
    return null;
  }

  async function verifyCredentials(): Promise<CredentialsCheckResult> {
    if (!config.phoneNumberId) {
      return {
        ok: false,
        reason: 'unauthorized',
        hint: 'WhatsAppConfig.phoneNumberId is empty. Find it at developers.facebook.com → Your App → WhatsApp → API Setup → Phone number ID (the long number, not the human-readable phone number).',
      };
    }
    if (!config.accessToken) {
      return {
        ok: false,
        reason: 'unauthorized',
        hint: 'WhatsAppConfig.accessToken is empty. Get a temporary token at WhatsApp → API Setup → Temporary access token (24h), or generate a permanent System User token in Business Settings.',
      };
    }
    if (!config.appSecret) {
      return {
        ok: false,
        reason: 'unauthorized',
        hint: 'WhatsAppConfig.appSecret is empty. Find it at Settings → Basic → App Secret. Required for X-Hub-Signature-256 verification.',
      };
    }
    if (!config.verifyToken) {
      return {
        ok: false,
        reason: 'unauthorized',
        hint: 'WhatsAppConfig.verifyToken is empty. Choose any string and configure the same value when subscribing the webhook in Meta dashboard.',
      };
    }
    try {
      const res = await fetch(
        `${apiBase()}/${apiVersion()}/${config.phoneNumberId}?fields=display_phone_number,verified_name`,
        {
          headers: { authorization: `Bearer ${config.accessToken}` },
        },
      );
      if (res.status === 401) {
        return {
          ok: false,
          reason: 'unauthorized',
          hint: 'WhatsApp rejected the access token. If you used the temporary token, it expires after 24h — generate a new one or set up a permanent System User token.',
        };
      }
      if (res.status === 404) {
        return {
          ok: false,
          reason: 'not_found',
          hint: `phoneNumberId "${config.phoneNumberId}" was not found. Confirm you copied the numeric Phone number ID (not the WABA id, not the display number) from API Setup.`,
        };
      }
      if (res.status >= 400) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string; code?: number };
        };
        return {
          ok: false,
          reason: 'unknown',
          hint: `WhatsApp returned ${res.status}: ${body.error?.message ?? 'no message'}`,
        };
      }
      const data = (await res.json()) as {
        display_phone_number?: string;
        verified_name?: string;
      };
      return {
        ok: true,
        accountInfo: `${data.verified_name ?? '(unverified)'} ${data.display_phone_number ?? ''}`.trim(),
      };
    } catch (err) {
      return {
        ok: false,
        reason: 'network_error',
        hint: `Could not reach graph.facebook.com: ${
          err instanceof Error ? err.message : String(err)
        }`,
      };
    }
  }

  async function uploadMedia(file: MediaFile): Promise<MediaReference> {
    let blob: Blob;
    if (file.data instanceof Blob) {
      blob = file.data;
    } else if (file.data instanceof Uint8Array) {
      blob = new Blob([file.data as BlobPart], { type: file.mimeType });
    } else {
      throw new Error(
        'WhatsApp uploadMedia requires data to be a Uint8Array or Blob. Streams are not yet supported.',
      );
    }

    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('file', blob, file.filename ?? 'upload');
    form.append('type', file.mimeType);

    const res = await fetch(mediaUrl(), {
      method: 'POST',
      headers: { authorization: `Bearer ${config.accessToken}` },
      body: form,
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };

    if (res.status >= 400 || !data.id) {
      throw new Error(
        `WhatsApp uploadMedia failed: ${data.error?.message ?? res.status}`,
      );
    }

    return {
      kind: 'platform-id',
      value: data.id,
      mimeType: file.mimeType,
      // Carried so a document sent with this ref keeps its real name.
      ...(file.filename ? { filename: file.filename } : {}),
    };
  }

  async function downloadMedia(ref: MediaReference): Promise<MediaFile> {
    if (ref.kind !== 'platform-id') {
      throw new Error('WhatsApp downloadMedia requires a platform-id ref');
    }

    const lookup = await fetch(`${apiBase()}/${apiVersion()}/${ref.value}`, {
      headers: { authorization: `Bearer ${config.accessToken}` },
    });
    const lookupData = (await lookup.json()) as {
      url?: string;
      mime_type?: string;
    };
    if (!lookupData.url) {
      throw new Error('WhatsApp media lookup did not return a URL');
    }

    const fileRes = await fetch(lookupData.url, {
      headers: { authorization: `Bearer ${config.accessToken}` },
    });
    if (fileRes.status >= 400) {
      throw new Error(`WhatsApp media fetch failed: ${fileRes.status}`);
    }
    const data = new Uint8Array(await fileRes.arrayBuffer());
    return {
      data,
      mimeType: lookupData.mime_type ?? ref.mimeType ?? 'application/octet-stream',
      ...(ref.filename ? { filename: ref.filename } : {}),
    };
  }

  // ---------- helpers ----------

  function requireWabaId(): string {
    if (!config.wabaId) {
      throw new Error(
        'config.wabaId is required for this operation. Add it to WhatsAppConfig: find your WABA ID in Meta Business Manager → WhatsApp → API Setup.',
      );
    }
    return config.wabaId;
  }

  function requireAppId(): string {
    if (!config.appId) {
      throw new Error(
        'config.appId is required for this operation. Add it to WhatsAppConfig: find the App ID in Meta App Dashboard → General Information.',
      );
    }
    return config.appId;
  }

  async function graphFetch(
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${config.accessToken}`,
      ...((init.method === 'POST' || init.method === 'DELETE') && !(init.body instanceof FormData)
        ? { 'content-type': 'application/json' }
        : {}),
      ...(init.headers as Record<string, string> | undefined),
    };
    return fetch(`${apiBase()}/${apiVersion()}${path}`, { ...init, headers });
  }

  async function assertOk(res: Response, context: string): Promise<Record<string, unknown>> {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status >= 400) {
      const err = data['error'] as { message?: string; code?: number } | undefined;
      throw new Error(`${context} failed (${res.status}): ${err?.message ?? JSON.stringify(data)}`);
    }
    return data;
  }

  // ---------- Business profile ----------

  async function getBusinessProfile(): Promise<WhatsAppBusinessProfile> {
    const res = await graphFetch(
      `/${config.phoneNumberId}/whatsapp_business_profile?fields=about,address,description,email,profile_picture_url,websites,vertical`,
    );
    const data = await assertOk(res, 'getBusinessProfile');
    const d = (data['data'] as Record<string, unknown>[] | undefined)?.[0] ?? data;
    return {
      about: d['about'] as string | undefined,
      address: d['address'] as string | undefined,
      description: d['description'] as string | undefined,
      email: d['email'] as string | undefined,
      profilePictureUrl: d['profile_picture_url'] as string | undefined,
      websites: d['websites'] as string[] | undefined,
      vertical: d['vertical'] as string | undefined,
    };
  }

  async function updateBusinessProfile(
    updates: Partial<Omit<WhatsAppBusinessProfile, 'profilePictureUrl'>>,
  ): Promise<void> {
    const body: Record<string, unknown> = { messaging_product: 'whatsapp' };
    if (updates.about !== undefined) body['about'] = updates.about;
    if (updates.address !== undefined) body['address'] = updates.address;
    if (updates.description !== undefined) body['description'] = updates.description;
    if (updates.email !== undefined) body['email'] = updates.email;
    if (updates.websites !== undefined) body['websites'] = updates.websites;
    if (updates.vertical !== undefined) body['vertical'] = updates.vertical;

    const res = await graphFetch(`/${config.phoneNumberId}/whatsapp_business_profile`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    await assertOk(res, 'updateBusinessProfile');
  }

  async function uploadProfilePicture(file: MediaFile): Promise<void> {
    const appId = requireAppId();

    const fileBytes =
      file.data instanceof Uint8Array
        ? file.data
        : file.data instanceof Blob
          ? new Uint8Array(await (file.data as Blob).arrayBuffer())
          : (() => { throw new Error('uploadProfilePicture: ReadableStream data is not supported. Pass Uint8Array or Blob.'); })();

    // Step 1 — create a resumable upload session
    const sessionRes = await fetch(
      `${apiBase()}/${apiVersion()}/${appId}/uploads?file_name=${encodeURIComponent(file.filename ?? 'profile.jpg')}&file_length=${fileBytes.byteLength}&file_type=${encodeURIComponent(file.mimeType)}&access_token=${config.accessToken}`,
      { method: 'POST' },
    );
    const session = await assertOk(sessionRes, 'uploadProfilePicture:createSession');
    const uploadSessionId = session['id'] as string;

    // Step 2 — upload the bytes
    const uploadRes = await fetch(`${apiBase()}/${uploadSessionId}`, {
      method: 'POST',
      headers: {
        authorization: `OAuth ${config.accessToken}`,
        'content-type': 'application/octet-stream',
        file_offset: '0',
      },
      body: fileBytes.buffer as ArrayBuffer,
    });
    const uploaded = await assertOk(uploadRes, 'uploadProfilePicture:upload');
    const handle = uploaded['h'] as string;

    // Step 3 — set the handle as profile picture
    const profileRes = await graphFetch(`/${config.phoneNumberId}/whatsapp_business_profile`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', profile_picture_handle: handle }),
    });
    await assertOk(profileRes, 'uploadProfilePicture:setHandle');
  }

  // ---------- Display name ----------

  async function getDisplayName(): Promise<{ displayName: string; nameStatus: string }> {
    const res = await graphFetch(
      `/${config.phoneNumberId}?fields=verified_name,display_phone_number,name_status`,
    );
    const data = await assertOk(res, 'getDisplayName');
    return {
      displayName: ((data['verified_name'] ?? data['display_phone_number'] ?? '') as string),
      nameStatus: ((data['name_status'] ?? 'UNKNOWN') as string),
    };
  }

  async function requestDisplayName(newName: string): Promise<{ decision: string }> {
    const res = await graphFetch(`/${config.phoneNumberId}/request_display_name`, {
      method: 'POST',
      body: JSON.stringify({ new_display_name: newName }),
    });
    const data = await assertOk(res, 'requestDisplayName');
    return { decision: (data['decision'] as string | undefined) ?? 'PENDING' };
  }

  // ---------- Two-step PIN ----------

  async function setTwoStepPin(pin: string): Promise<void> {
    const res = await graphFetch(`/${config.phoneNumberId}`, {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
    await assertOk(res, 'setTwoStepPin');
  }

  async function removeTwoStepPin(): Promise<void> {
    const res = await graphFetch(`/${config.phoneNumberId}/pin`, { method: 'DELETE' });
    await assertOk(res, 'removeTwoStepPin');
  }

  // ---------- Templates ----------

  async function listTemplates(options: { limit?: number; after?: string } = {}): Promise<{
    templates: WhatsAppTemplate[];
    nextCursor?: string;
  }> {
    const wabaId = requireWabaId();
    const params = new URLSearchParams({ fields: 'id,name,status,category,language,components,quality_score' });
    if (options.limit) params.set('limit', String(options.limit));
    if (options.after) params.set('after', options.after);

    const res = await graphFetch(`/${wabaId}/message_templates?${params.toString()}`);
    const data = await assertOk(res, 'listTemplates');
    const raw = (data['data'] as Record<string, unknown>[]) ?? [];

    const templates: WhatsAppTemplate[] = raw.map((t) => ({
      id: String(t['id'] ?? ''),
      name: String(t['name'] ?? ''),
      status: String(t['status'] ?? ''),
      category: String(t['category'] ?? ''),
      language: String(t['language'] ?? ''),
      components: t['components'] as unknown[] | undefined,
      qualityScore: t['quality_score'] as { score?: string } | undefined,
    }));

    const paging = data['paging'] as { cursors?: { after?: string } } | undefined;
    return { templates, nextCursor: paging?.cursors?.after };
  }

  async function createTemplate(template: {
    name: string;
    category: string;
    language: string;
    components: unknown[];
  }): Promise<{ id: string; status: string }> {
    const wabaId = requireWabaId();
    const res = await graphFetch(`/${wabaId}/message_templates`, {
      method: 'POST',
      body: JSON.stringify(template),
    });
    const data = await assertOk(res, 'createTemplate');
    return { id: String(data['id'] ?? ''), status: String(data['status'] ?? '') };
  }

  async function editTemplate(
    templateId: string,
    updates: { components?: unknown[]; category?: string },
  ): Promise<void> {
    const res = await graphFetch(`/${templateId}`, {
      method: 'POST',
      body: JSON.stringify(updates),
    });
    await assertOk(res, 'editTemplate');
  }

  async function deleteTemplate(templateName: string, templateId?: string): Promise<void> {
    const wabaId = requireWabaId();
    const params = new URLSearchParams({ name: templateName });
    if (templateId) params.set('hsm_id', templateId);
    const res = await graphFetch(`/${wabaId}/message_templates?${params.toString()}`, {
      method: 'DELETE',
    });
    await assertOk(res, 'deleteTemplate');
  }

  // ---------- Phone number registration ----------

  async function createPhoneNumber(input: {
    cc: string;
    phoneNumber: string;
    verifiedName: string;
  }): Promise<{ id: string }> {
    const wabaId = requireWabaId();
    const res = await graphFetch(`/${wabaId}/phone_numbers`, {
      method: 'POST',
      body: JSON.stringify({
        cc: input.cc,
        phone_number: input.phoneNumber,
        verified_name: input.verifiedName,
      }),
    });
    const data = await assertOk(res, 'createPhoneNumber');
    return { id: String(data['id'] ?? '') };
  }

  async function requestVerificationCode(options: {
    codeMethod: 'SMS' | 'VOICE';
    language: string;
  }): Promise<void> {
    const res = await graphFetch(`/${config.phoneNumberId}/request_code`, {
      method: 'POST',
      body: JSON.stringify({ code_method: options.codeMethod, language: options.language }),
    });
    await assertOk(res, 'requestVerificationCode');
  }

  async function verifyCode(code: string): Promise<void> {
    const res = await graphFetch(`/${config.phoneNumberId}/verify_code`, {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    await assertOk(res, 'verifyCode');
  }

  async function registerPhoneNumber(pin: string): Promise<void> {
    const res = await graphFetch(`/${config.phoneNumberId}/register`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
    });
    await assertOk(res, 'registerPhoneNumber');
  }

  // ---------- Phone numbers ----------

  async function listPhoneNumbers(): Promise<WhatsAppPhoneNumber[]> {
    const wabaId = requireWabaId();
    const res = await graphFetch(
      `/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,name_status,code_verification_status`,
    );
    const data = await assertOk(res, 'listPhoneNumbers');
    const raw = (data['data'] as Record<string, unknown>[]) ?? [];
    return raw.map((n) => ({
      id: String(n['id'] ?? ''),
      displayPhoneNumber: String(n['display_phone_number'] ?? ''),
      verifiedName: String(n['verified_name'] ?? ''),
      qualityRating: n['quality_rating'] as string | undefined,
      nameStatus: n['name_status'] as string | undefined,
      codeVerificationStatus: n['code_verification_status'] as string | undefined,
    }));
  }

  async function getPhoneNumberInfo(
    phoneNumberId = config.phoneNumberId,
  ): Promise<WhatsAppPhoneNumber> {
    const res = await graphFetch(
      `/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,name_status,code_verification_status`,
    );
    const data = await assertOk(res, 'getPhoneNumberInfo');
    return {
      id: String(data['id'] ?? ''),
      displayPhoneNumber: String(data['display_phone_number'] ?? ''),
      verifiedName: String(data['verified_name'] ?? ''),
      qualityRating: data['quality_rating'] as string | undefined,
      nameStatus: data['name_status'] as string | undefined,
      codeVerificationStatus: data['code_verification_status'] as string | undefined,
    };
  }

  // ---------- WABA ----------

  async function getWabaInfo(): Promise<WhatsAppWabaInfo> {
    const wabaId = requireWabaId();
    const res = await graphFetch(
      `/${wabaId}?fields=id,name,currency,message_template_namespace,timezone_id`,
    );
    const data = await assertOk(res, 'getWabaInfo');
    return {
      id: String(data['id'] ?? wabaId),
      name: data['name'] as string | undefined,
      currency: data['currency'] as string | undefined,
      messageTemplateNamespace: data['message_template_namespace'] as string | undefined,
      timezoneId: data['timezone_id'] as string | undefined,
    };
  }

  async function getSubscribedApps(): Promise<Array<{ id: string; name?: string }>> {
    const wabaId = requireWabaId();
    const res = await graphFetch(`/${wabaId}/subscribed_apps`);
    const data = await assertOk(res, 'getSubscribedApps');
    const raw = (data['data'] as Record<string, unknown>[]) ?? [];
    return raw.map((a) => ({ id: String(a['id'] ?? ''), name: a['name'] as string | undefined }));
  }

  async function subscribeToWebhook(options?: {
    overrideCallbackUri?: string;
    verifyToken?: string;
  }): Promise<void> {
    const wabaId = requireWabaId();
    const body: Record<string, unknown> = {};
    if (options?.overrideCallbackUri) body['override_callback_uri'] = options.overrideCallbackUri;
    if (options?.verifyToken) body['verify_token'] = options.verifyToken;
    const res = await graphFetch(`/${wabaId}/subscribed_apps`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    await assertOk(res, 'subscribeToWebhook');
  }

  async function sendTyping(_contact: import('@msgly/core').ContactRef): Promise<void> {
    // Cross-channel compatibility no-op. Use sendTypingIndicator(contact, externalMessageId)
    // to show a real typing bubble in WhatsApp.
  }

  async function sendTypingIndicator(
    contact: import('@msgly/core').ContactRef,
    externalMessageId: string,
  ): Promise<void> {
    const res = await fetch(sendUrl(), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(withAccount({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: contact.channelUserId,
        status: 'read',
        message_id: externalMessageId,
        typing_indicator: { type: 'text' },
      })),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(
        `[msgly/whatsapp] sendTypingIndicator failed: ${JSON.stringify(data['error'] ?? data)}`,
      );
    }
  }

  async function markAsRead(externalMessageId: string): Promise<void> {
    const res = await fetch(sendUrl(), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(withAccount({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: externalMessageId,
      })),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(
        `[msgly/whatsapp] markAsRead failed: ${JSON.stringify(data['error'] ?? data)}`,
      );
    }
  }

  async function sendReaction(
    contact: import('@msgly/core').ContactRef,
    externalMessageId: string,
    emoji: string,
  ): Promise<void> {
    const res = await fetch(sendUrl(), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(withAccount({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: contact.channelUserId,
        type: 'reaction',
        // An empty emoji removes a reaction the business previously sent.
        reaction: { message_id: externalMessageId, emoji },
      })),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(
        `[msgly/whatsapp] sendReaction failed: ${JSON.stringify(data['error'] ?? data)}`,
      );
    }
  }

  async function unsubscribeFromWebhook(): Promise<void> {
    const wabaId = requireWabaId();
    const res = await graphFetch(`/${wabaId}/subscribed_apps`, { method: 'DELETE' });
    await assertOk(res, 'unsubscribeFromWebhook');
  }

  async function setAppWebhookFields(fields: string[]): Promise<void> {
    const appId = requireAppId();
    const appToken = `${appId}|${config.appSecret}`;
    const params = new URLSearchParams({
      object: 'whatsapp_business_account',
      fields: fields.join(','),
      access_token: appToken,
    });
    const res = await fetch(
      `${apiBase()}/${apiVersion()}/${appId}/subscriptions`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      },
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(
        `[msgly/whatsapp] setAppWebhookFields failed: ${JSON.stringify(data['error'] ?? data)}`,
      );
    }
  }

  // ---------- Coexistence ----------

  /** Walk `entry[].changes[]`, yielding the `value` of changes matching `field`. */
  function changeValues(rawBody: unknown, field: string): Record<string, unknown>[] {
    const body = rawBody as WhatsAppWebhookBody | undefined;
    const out: Record<string, unknown>[] = [];
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== field) continue;
        if (change.value) out.push(change.value as unknown as Record<string, unknown>);
      }
    }
    return out;
  }

  function parseMessageEchoes(rawBody: unknown): WhatsAppMessageEcho[] {
    const out: WhatsAppMessageEcho[] = [];

    for (const value of changeValues(rawBody, 'smb_message_echoes')) {
      const metadata = value['metadata'] as { phone_number_id?: string } | undefined;
      const channelAccountId = metadata?.phone_number_id ?? config.phoneNumberId;
      const echoes = (value['message_echoes'] as WhatsAppInboundMessage[] | undefined) ?? [];

      for (const m of echoes) {
        const content = parseContent(m);
        if (!content) continue;
        out.push({
          externalId: m.id,
          // `to` is the customer: on an echo the business is the sender, so the
          // conversation partner is the recipient, not `from`.
          contact: { channel: 'whatsapp', channelUserId: m.to ?? m.from },
          account: { channel: 'whatsapp', channelAccountId },
          content,
          timestamp: new Date(Number(m.timestamp) * 1000).toISOString(),
          raw: m,
        });
      }
    }

    return out;
  }

  function parseHistory(rawBody: unknown): WhatsAppHistoryChunk[] {
    const out: WhatsAppHistoryChunk[] = [];

    for (const value of changeValues(rawBody, 'history')) {
      const metadata = value['metadata'] as { display_phone_number?: string } | undefined;
      const businessNumber = metadata?.display_phone_number;

      for (const chunk of (value['history'] as WhatsAppHistoryPayload[] | undefined) ?? []) {
        const meta = chunk.metadata;
        const threads: WhatsAppHistoryThread[] = [];

        for (const thread of chunk.threads ?? []) {
          const messages: WhatsAppHistoryThread['messages'] = [];

          for (const m of thread.messages ?? []) {
            const content = parseContent(m);
            if (!content) continue;
            messages.push({
              externalId: m.id,
              // History carries both sides. The business's own number as
              // sender means the business wrote it.
              direction:
                businessNumber && m.from && normaliseNumber(m.from) === normaliseNumber(businessNumber)
                  ? 'outbound'
                  : 'inbound',
              content,
              timestamp: new Date(Number(m.timestamp) * 1000).toISOString(),
              ...(m.history_context?.status ? { status: m.history_context.status } : {}),
              raw: m,
            });
          }

          threads.push({ contactId: thread.id, messages });
        }

        out.push({
          ...(meta?.phase ? { phase: meta.phase } : {}),
          ...(meta?.chunk_order !== undefined ? { chunkOrder: Number(meta.chunk_order) } : {}),
          ...(meta?.progress !== undefined ? { progress: Number(meta.progress) } : {}),
          threads,
        });
      }
    }

    return out;
  }

  function parseContactSync(rawBody: unknown): WhatsAppSyncedContact[] {
    const out: WhatsAppSyncedContact[] = [];

    for (const value of changeValues(rawBody, 'smb_app_state_sync')) {
      for (const entry of (value['state_sync'] as WhatsAppStateSyncEntry[] | undefined) ?? []) {
        // `state_sync` is typed for future kinds; only contacts exist today.
        if (entry.type !== 'contact' || !entry.contact) continue;
        out.push({
          phoneNumber: entry.contact.phone_number,
          ...(entry.contact.full_name ? { fullName: entry.contact.full_name } : {}),
          ...(entry.contact.first_name ? { firstName: entry.contact.first_name } : {}),
          ...(entry.action ? { action: entry.action } : {}),
          ...(entry.metadata?.timestamp
            ? { timestamp: new Date(Number(entry.metadata.timestamp) * 1000).toISOString() }
            : {}),
        });
      }
    }

    return out;
  }

  async function requestSmbAppData(options?: {
    contacts?: boolean;
    history?: boolean;
  }): Promise<void> {
    const body: Record<string, unknown> = { messaging_product: 'whatsapp' };
    if (options?.contacts !== false) body['sync_type'] = 'smb_app_state_sync';
    if (options?.history !== false) body['history_sync'] = true;

    const res = await graphFetch(`/${config.phoneNumberId}/smb_app_data`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    await assertOk(res, 'requestSmbAppData');
  }

  async function getCoexistenceStatus(
    phoneNumberId = config.phoneNumberId,
  ): Promise<WhatsAppCoexistenceStatus> {
    const res = await graphFetch(`/${phoneNumberId}?fields=is_on_biz_app,platform_type`);
    const data = await assertOk(res, 'getCoexistenceStatus');
    return {
      isOnBusinessApp: Boolean(data['is_on_biz_app']),
      platformType: data['platform_type'] as string | undefined,
    };
  }

  // ---------- Token introspection ----------

  async function debugToken(tokenToInspect?: string): Promise<WhatsAppTokenInfo> {
    const appId = requireAppId();
    const input = tokenToInspect ?? config.accessToken;
    const appToken = `${appId}|${config.appSecret}`;
    const res = await fetch(
      `${apiBase()}/${apiVersion()}/debug_token?input_token=${encodeURIComponent(input)}&access_token=${encodeURIComponent(appToken)}`,
    );
    const data = await assertOk(res, 'debugToken');
    const d = (data['data'] as Record<string, unknown>) ?? data;
    const rawGranular = d['granular_scopes'] as
      | Array<{ scope: string; target_ids?: string[] }>
      | undefined;
    return {
      appId: d['app_id'] as string | undefined,
      type: d['type'] as string | undefined,
      isValid: Boolean(d['is_valid']),
      expiresAt: d['expires_at'] as number | undefined,
      scopes: d['scopes'] as string[] | undefined,
      userId: d['user_id'] as string | undefined,
      granularScopes: rawGranular?.map((gs) => ({ scope: gs.scope, targetIds: gs.target_ids })),
    };
  }

  async function exchangeCodeForToken(input: {
    code: string;
    redirectUri?: string;
  }): Promise<{ accessToken: string; tokenType: string; expiresIn?: number }> {
    const appId = requireAppId();
    const params = new URLSearchParams({
      client_id: appId,
      client_secret: config.appSecret,
      code: input.code,
      ...(input.redirectUri ? { redirect_uri: input.redirectUri } : {}),
    });
    const res = await fetch(
      `${apiBase()}/${apiVersion()}/oauth/access_token?${params.toString()}`,
    );
    const data = await assertOk(res, 'exchangeCodeForToken');
    return {
      accessToken: data['access_token'] as string,
      tokenType: (data['token_type'] ?? 'bearer') as string,
      expiresIn: data['expires_in'] as number | undefined,
    };
  }

  async function verifySignatureVerbose(req: WebhookRequest): Promise<{
    ok: boolean;
    reason?: 'no_secret' | 'no_signature' | 'bad_format' | 'mismatch';
  }> {
    if (!config.appSecret) return { ok: false, reason: 'no_secret' };
    const headerValue = req.headers['x-hub-signature-256'];
    const signatureHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    if (!signatureHeader) return { ok: false, reason: 'no_signature' };
    if (!signatureHeader.startsWith('sha256=')) return { ok: false, reason: 'bad_format' };
    const provided = signatureHeader.slice('sha256='.length);
    const expected = await hmacSha256Hex(config.appSecret, req.rawBody);
    if (!constantTimeEqualHex(expected, provided)) return { ok: false, reason: 'mismatch' };
    return { ok: true };
  }

  // ---------- Chat link ----------

  // Looked up once: the number behind a phone number id never changes.
  let cachedChatNumber: string | null = null;

  /**
   * `https://wa.me/<number>` — the link behind a "message us on WhatsApp" QR
   * code. Works on desktop (web.whatsapp.com) and opens the app on a phone.
   *
   * Returns null when the number cannot be resolved, which in practice means
   * a phone number id that is still in review.
   */
  async function getChatLink(options: ChatLinkOptions = {}): Promise<ChatLink | null> {
    if (!cachedChatNumber) {
      const configured = config.displayPhoneNumber;
      if (configured) {
        cachedChatNumber = configured;
      } else {
        try {
          const res = await graphFetch(
            `/${config.phoneNumberId}?fields=display_phone_number`,
          );
          const data = await assertOk(res, 'getChatLink');
          cachedChatNumber = (data['display_phone_number'] as string | undefined) ?? null;
        } catch {
          // A link is a convenience; never let it throw at the caller.
          return null;
        }
      }
    }

    // wa.me wants bare digits — no `+`, spaces or dashes, which is how Meta
    // returns it (`+91 98765 43210`).
    const digits = (cachedChatNumber ?? '').replace(/\D/g, '');
    if (!digits) return null;

    return {
      channel: 'whatsapp',
      url: withQuery(`https://wa.me/${digits}`, { text: options.text }),
      prefilled: Boolean(options.text),
      // wa.me has no referral parameter. Encode a campaign id in `text` if you
      // need to tell posters apart.
      tracked: false,
      target: cachedChatNumber ?? digits,
    };
  }

  return {
    channel: 'whatsapp',
    capabilities: CAPABILITIES,
    getChatLink,
    // Meta fixes dual-platform numbers at 20 mps regardless of tier, so the
    // hub must pace to that rather than the API-only default.
    ...(config.coexistence ? { rateLimit: { perSecond: 20 } } : {}),
    send,
    handleWebhook,
    verifySignature,
    verifyWebhookChallenge,
    uploadMedia,
    downloadMedia,
    verifyCredentials,
    parseStatuses,
    getBusinessProfile,
    updateBusinessProfile,
    uploadProfilePicture,
    getDisplayName,
    requestDisplayName,
    setTwoStepPin,
    removeTwoStepPin,
    listTemplates,
    createTemplate,
    editTemplate,
    deleteTemplate,
    createPhoneNumber,
    requestVerificationCode,
    verifyCode,
    registerPhoneNumber,
    listPhoneNumbers,
    getPhoneNumberInfo,
    getWabaInfo,
    getSubscribedApps,
    subscribeToWebhook,
    unsubscribeFromWebhook,
    setAppWebhookFields,
    sendTyping,
    sendTypingIndicator,
    markAsRead,
    sendReaction,
    parseMessageEchoes,
    parseHistory,
    parseContactSync,
    requestSmbAppData,
    getCoexistenceStatus,
    debugToken,
    exchangeCodeForToken,
    verifySignatureVerbose,
  };
}

// ---------- WhatsApp payload shapes (subset) ----------

interface WhatsAppWebhookBody {
  object: string;
  entry: Array<{
    id: string;
    changes?: Array<{
      field: string;
      value?: {
        messaging_product?: string;
        /** Coexistence payloads; see parseHistory / parseContactSync / parseMessageEchoes. */
        history?: WhatsAppHistoryPayload[];
        state_sync?: WhatsAppStateSyncEntry[];
        message_echoes?: WhatsAppInboundMessage[];
        metadata?: { phone_number_id?: string; display_phone_number?: string };
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
        messages?: WhatsAppInboundMessage[];
        statuses?: Array<{
          id: string;
          status: string;
          timestamp: string;
          recipient_id?: string;
          errors?: Array<WhatsAppApiError & { code: number; title?: string }>;
        }>;
      };
    }>;
  }>;
}

interface WhatsAppHistoryPayload {
  metadata?: { phase?: string; chunk_order?: number | string; progress?: number | string };
  threads?: Array<{ id: string; messages?: WhatsAppInboundMessage[] }>;
}

interface WhatsAppStateSyncEntry {
  type: string;
  contact?: { full_name?: string; first_name?: string; phone_number: string };
  action?: string;
  metadata?: { timestamp?: string };
}

/** Error envelope the Graph API returns on both send responses and webhooks. */
interface WhatsAppApiError {
  message?: string;
  code?: number;
  error_subcode?: number;
  error_data?: { details?: string };
}

interface WhatsAppInboundMessage {
  id: string;
  from: string;
  /** Present on echoes and history entries — absent on ordinary inbound. */
  to?: string;
  /** History only: the message's delivery state at export time. */
  history_context?: { status?: string };
  timestamp: string;
  type: string;
  text?: { body: string };
  image?: { id: string; mime_type?: string; caption?: string };
  video?: { id: string; mime_type?: string; caption?: string };
  audio?: { id: string; mime_type?: string };
  document?: { id: string; mime_type?: string; caption?: string; filename?: string };
  sticker?: { id: string; mime_type?: string; animated?: boolean };
  location?: {
    latitude: number;
    longitude: number;
    name?: string;
    address?: string;
  };
  contacts?: Array<{
    name?: { formatted_name?: string; first_name?: string };
    phones?: Array<{ phone?: string }>;
  }>;
  reaction?: { message_id: string; emoji: string };
  order?: { catalog_id: string; text?: string; product_items?: unknown[] };
  referral?: { source_url?: string; source_type?: string; source_id?: string; headline?: string };
  button?: { text: string; payload?: string };
  interactive?: {
    type?: string;
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string };
    nfm_reply?: { response_json?: string; name?: string; body?: { text?: string } };
  };
}
