import type { Adapter, AdapterCapabilities, MessageContent } from '@msgly/core';

import { createMetaGraphBase, type MetaGraphConfig } from './meta-base.js';

export interface InstagramConfig extends MetaGraphConfig {
  /**
   * Facebook App ID (from App Dashboard → General Information → App ID).
   * Required when using the Instagram Login OAuth helpers:
   * `getAuthUrl`, `exchangeCode`, `getLongLivedToken`, `refreshToken`.
   */
  appId?: string;
  /**
   * Instagram Business account id, used by `publishPost`. This is the **IG
   * user id**, not the Facebook Page id — fetch it from
   * `GET /{page-id}?fields=instagram_business_account`.
   */
  igUserId?: string;
  /**
   * Which Meta login flow issued `pageAccessToken`.
   *
   * - `'facebook'` (default): "Instagram API with Facebook Login" — a Page
   *   access token, calls go to `graph.facebook.com`.
   * - `'instagram'`: "Instagram API with Instagram Login" — an Instagram User
   *   access token (e.g. from `exchangeCode`/`getLongLivedToken`), calls go to
   *   `graph.instagram.com`. Set `appSecret` to the **Instagram** app secret
   *   (App Dashboard → Instagram → API setup with Instagram login), since that
   *   is what signs the webhooks for this flow.
   *
   * An explicit `apiBase` always wins over this.
   */
  loginType?: 'facebook' | 'instagram';
}

export interface InstagramTokenResult {
  accessToken: string;
  tokenType: string;
  /** Seconds until expiry. Omitted for short-lived tokens. */
  expiresIn?: number;
}

export interface InstagramPostResult {
  /** The published media id. */
  id: string;
  /** The intermediate container id, useful for debugging a failed publish. */
  containerId: string;
}

export interface InstagramAdapter extends Adapter {
  readonly channel: 'instagram';
  /**
   * React to a message. Instagram accepts only a fixed set of reaction names
   * (`love`, `like`, `care`, `haha`, `wow`, `sad`, `angry`) — not unicode
   * emoji. Pass an empty string to remove the reaction.
   */
  sendReaction(
    contact: import('@msgly/core').ContactRef,
    externalMessageId: string,
    emoji: string,
  ): Promise<void>;
  /**
   * Publish a post to the Instagram feed.
   *
   * This is **content publishing, not messaging** — a post has no recipient,
   * so it deliberately sits outside `send()`.
   *
   * Instagram requires a two-step flow: create a media container, then publish
   * it. Both steps are done here. Instagram fetches the image itself, so
   * `imageUrl` must be publicly reachable — a presigned S3 URL works, a
   * localhost URL does not.
   *
   * Capped by Instagram at **50 posts per rolling 24 hours**, and the account
   * must be a Business or Creator account linked to a Facebook Page.
   */
  publishPost(options: {
    /** The IG user id (not the Page id). See `igUserId` in the config. */
    igUserId?: string;
    imageUrl?: string;
    videoUrl?: string;
    caption?: string;
    /** Marks a video container as a Reel rather than a feed video. */
    isReel?: boolean;
  }): Promise<InstagramPostResult>;
  /**
   * Build the Instagram Login authorization URL. Direct users here to grant
   * your app access to their Instagram Business account.
   */
  getAuthUrl(options: {
    appId: string;
    redirectUri: string;
    /** Defaults to instagram_business_basic + instagram_business_manage_messages. */
    scopes?: string[];
    state?: string;
  }): string;
  /**
   * Exchange the `code` from the OAuth redirect for a short-lived user access
   * token (~1 hour). Call this in your redirect URI handler.
   */
  exchangeCode(
    code: string,
    options: { appId: string; appSecret: string; redirectUri: string },
  ): Promise<InstagramTokenResult>;
  /**
   * Exchange a short-lived token for a long-lived token (~60 days).
   * Uses the app secret from `config.appSecret` unless `appSecret` is passed.
   */
  getLongLivedToken(
    shortLivedToken: string,
    appSecret?: string,
  ): Promise<InstagramTokenResult>;
  /**
   * Refresh a long-lived token to extend its life by another 60 days.
   * Call at least 24 hours before it expires.
   */
  refreshToken(longLivedToken: string): Promise<InstagramTokenResult>;
  /**
   * Fetch one sender's profile — name, photo, and on Instagram the handle —
   * from the Graph API, cached. Set `fetchSenderProfile` in the config to have
   * every inbound message carry it on `contact` instead.
   */
  getSenderProfile(
    senderId: string,
  ): Promise<import('./meta-base.js').MetaSenderProfile | null>;
  /**
   * Build the link that starts a chat with this account — `m.me/<page>` or
   * `ig.me/m/<handle>` — which is what a "message us" QR code encodes.
   */
  getChatLink(
    options?: import('@msgly/core').ChatLinkOptions,
  ): Promise<import('@msgly/core').ChatLink | null>;
}

const INSTAGRAM_AUTH_BASE = 'https://www.instagram.com/oauth/authorize';
const INSTAGRAM_TOKEN_BASE = 'https://api.instagram.com/oauth/access_token';
const INSTAGRAM_GRAPH_BASE = 'https://graph.instagram.com';
const FACEBOOK_GRAPH_BASE = 'https://graph.facebook.com';

const DEFAULT_SCOPES = [
  'instagram_business_basic',
  'instagram_business_manage_messages',
];

const CAPABILITIES: AdapterCapabilities = {
  text: true,
  media: { image: true, video: true, audio: false, file: false },
  interactive: { buttons: false, quickReplies: true },
  templates: false,
  reactions: true,
  typing: true,
};

/**
 * Plain-text formatter for Instagram. Instagram does not render markdown or
 * HTML in Direct Messages — these helpers return the text as-is so code that
 * imports `fmt` from any adapter compiles uniformly.
 */
export const fmt = {
  bold: (t: string) => t,
  italic: (t: string) => t,
  strikethrough: (t: string) => t,
  code: (t: string) => t,
  link: (t: string, _url: string) => t,
};

/**
 * Instagram Direct adapter.
 *
 * Instagram speaks the same Graph API surface as Messenger but with tighter
 * rules: stricter 24-hour window, no audio/file sends, no persistent buttons.
 * The hub's capability check normally enforces these, but we also guard at
 * the message-shape level for defense-in-depth.
 *
 * **Authentication — two ways:**
 *
 * 1. **Facebook Login** (existing): Generate a Page Access Token via the Meta
 *    dashboard and set it as `config.pageAccessToken`. Fine for server-side bots.
 *
 * 2. **Instagram Login** (new in 0.3.0): Redirect the user to `adapter.getAuthUrl(...)`,
 *    exchange the returned code with `adapter.exchangeCode(...)`, upgrade to a
 *    long-lived token with `adapter.getLongLivedToken(...)`, and use that as
 *    `config.pageAccessToken`. Supports `instagram_business_manage_messages` scope.
 */
export function createInstagramAdapter(config: InstagramConfig): InstagramAdapter {
  const graphBase = INSTAGRAM_GRAPH_BASE;
  const apiBase =
    config.apiBase ??
    (config.loginType === 'instagram' ? INSTAGRAM_GRAPH_BASE : FACEBOOK_GRAPH_BASE);
  const apiRoot = `${apiBase}/${config.apiVersion ?? 'v23.0'}`;
  // Token in the Authorization header, never the URL, so it stays out of
  // proxy and server logs. Graph accepts Bearer on both hosts.
  const bearer = { authorization: `Bearer ${config.pageAccessToken}` };

  const base = createMetaGraphBase('instagram', { ...config, apiBase }, {
    toMetaMessage: (content: MessageContent) => {
      if (content.type === 'audio' || content.type === 'file') {
        throw new Error(`Instagram does not support sending ${content.type} messages`);
      }
      switch (content.type) {
        case 'text':
          return { text: content.text };
        case 'image':
        case 'video':
          return {
            attachment: {
              type: content.type,
              payload: { url: content.mediaRef.value, is_reusable: true },
            },
          };
        case 'interactive': {
          const flat: import('@msgly/core').InteractiveButton[] = Array.isArray(content.buttons[0])
            ? (content.buttons as import('@msgly/core').InteractiveButton[][]).flat()
            : (content.buttons as import('@msgly/core').InteractiveButton[]);
          return {
            text: content.text,
            quick_replies: flat.slice(0, 13).map((b) => ({
              content_type: 'text',
              title: b.label.slice(0, 20),
              payload: b.id.slice(0, 1000),
            })),
          };
        }
        default:
          throw new Error(
            `Unsupported content type for instagram: ${(content as { type: string }).type}`,
          );
      }
    },
  });

  function getAuthUrl(options: {
    appId: string;
    redirectUri: string;
    scopes?: string[];
    state?: string;
  }): string {
    const scopes = (options.scopes ?? DEFAULT_SCOPES).join(',');
    const params = new URLSearchParams({
      client_id: options.appId,
      redirect_uri: options.redirectUri,
      scope: scopes,
      response_type: 'code',
    });
    if (options.state) params.set('state', options.state);
    return `${INSTAGRAM_AUTH_BASE}?${params.toString()}`;
  }

  async function exchangeCode(
    code: string,
    options: { appId: string; appSecret: string; redirectUri: string },
  ): Promise<InstagramTokenResult> {
    const res = await fetch(INSTAGRAM_TOKEN_BASE, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: options.appId,
        client_secret: options.appSecret,
        grant_type: 'authorization_code',
        redirect_uri: options.redirectUri,
        code,
      }).toString(),
    });
    const data = (await res.json()) as {
      access_token?: string;
      token_type?: string;
      error_type?: string;
      error_message?: string;
    };
    if (!data.access_token) {
      throw new Error(`Instagram exchangeCode failed: ${data.error_message ?? JSON.stringify(data)}`);
    }
    return { accessToken: data.access_token, tokenType: data.token_type ?? 'bearer' };
  }

  async function getLongLivedToken(
    shortLivedToken: string,
    appSecret?: string,
  ): Promise<InstagramTokenResult> {
    const secret = appSecret ?? config.appSecret;
    if (!secret) throw new Error('appSecret is required to exchange for a long-lived token');
    const params = new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: secret,
      access_token: shortLivedToken,
    });
    const res = await fetch(`${graphBase}/access_token?${params.toString()}`);
    const data = (await res.json()) as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
      error?: { message?: string };
    };
    if (!data.access_token) {
      throw new Error(`Instagram getLongLivedToken failed: ${data.error?.message ?? JSON.stringify(data)}`);
    }
    return {
      accessToken: data.access_token,
      tokenType: data.token_type ?? 'bearer',
      expiresIn: data.expires_in,
    };
  }

  async function refreshToken(longLivedToken: string): Promise<InstagramTokenResult> {
    const params = new URLSearchParams({
      grant_type: 'ig_refresh_token',
      access_token: longLivedToken,
    });
    const res = await fetch(`${graphBase}/refresh_access_token?${params.toString()}`);
    const data = (await res.json()) as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
      error?: { message?: string };
    };
    if (!data.access_token) {
      throw new Error(`Instagram refreshToken failed: ${data.error?.message ?? JSON.stringify(data)}`);
    }
    return {
      accessToken: data.access_token,
      tokenType: data.token_type ?? 'bearer',
      expiresIn: data.expires_in,
    };
  }

  async function publishPost(options: {
    igUserId?: string;
    imageUrl?: string;
    videoUrl?: string;
    caption?: string;
    isReel?: boolean;
  }): Promise<InstagramPostResult> {
    const userId = options.igUserId ?? config.igUserId;
    if (!userId) {
      throw new Error(
        'publishPost needs the Instagram user id — pass igUserId, or set it in the adapter config. ' +
          'It is the IG account id, not the Facebook Page id.',
      );
    }
    if (!options.imageUrl && !options.videoUrl) {
      throw new Error('publishPost needs either imageUrl or videoUrl.');
    }

    const base = apiRoot;

    // Step 1 — container. Instagram downloads the media here, so a failure at
    // this point is almost always an unreachable URL.
    const containerParams = new URLSearchParams({
      ...(options.imageUrl ? { image_url: options.imageUrl } : {}),
      ...(options.videoUrl ? { video_url: options.videoUrl } : {}),
      ...(options.videoUrl ? { media_type: options.isReel ? 'REELS' : 'VIDEO' } : {}),
      ...(options.caption ? { caption: options.caption } : {}),
    });

    const containerRes = await fetch(`${base}/${encodeURIComponent(userId)}/media`, {
      method: 'POST',
      headers: { ...bearer, 'content-type': 'application/x-www-form-urlencoded' },
      body: containerParams.toString(),
    });
    const container = (await containerRes.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string; code?: number };
    };

    if (!containerRes.ok || !container.id) {
      throw new Error(
        `Instagram media container failed: ${container.error?.message ?? `HTTP ${containerRes.status}`}. ` +
          'The media URL must be publicly reachable — Instagram fetches it server-side.',
      );
    }

    // Step 2 — publish the container.
    const publishRes = await fetch(
      `${base}/${encodeURIComponent(userId)}/media_publish`,
      {
        method: 'POST',
        headers: { ...bearer, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          creation_id: container.id,
        }).toString(),
      },
    );
    const published = (await publishRes.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };

    if (!publishRes.ok || !published.id) {
      throw new Error(
        `Instagram publish failed: ${published.error?.message ?? `HTTP ${publishRes.status}`}. ` +
          `Container ${container.id} was created but not published — video containers need a few ` +
          'seconds to finish processing before publish succeeds.',
      );
    }

    return { id: published.id, containerId: container.id };
  }

  /**
   * Instagram's Messaging API accepts a fixed set of reaction names — unlike
   * WhatsApp it will not take an arbitrary unicode glyph.
   */
  const IG_REACTIONS = new Set(['love', 'like', 'care', 'haha', 'wow', 'sad', 'angry']);

  async function sendReaction(
    contact: import('@msgly/core').ContactRef,
    externalMessageId: string,
    emoji: string,
  ): Promise<void> {
    const base = apiRoot;
    const url = `${base}/me/messages`;

    const body = emoji
      ? {
          recipient: { id: contact.channelUserId },
          sender_action: 'react',
          payload: { message_id: externalMessageId, reaction: emoji },
        }
      : {
          recipient: { id: contact.channelUserId },
          sender_action: 'unreact',
          payload: { message_id: externalMessageId },
        };

    if (emoji && !IG_REACTIONS.has(emoji)) {
      throw new Error(
        `[msgly/instagram] sendReaction: "${emoji}" is not a valid Instagram reaction. ` +
          `Use one of: ${[...IG_REACTIONS].join(', ')}. Pass an empty string to remove.`,
      );
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { ...bearer, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new Error(
        `[msgly/instagram] sendReaction failed: ${data.error?.message ?? `HTTP ${res.status}`}`,
      );
    }
  }

  return {
    channel: 'instagram',
    capabilities: CAPABILITIES,
    ...base,
    sendReaction,
    publishPost,
    getAuthUrl,
    exchangeCode,
    getLongLivedToken,
    refreshToken,
  };
}

export { createMetaGraphBase } from './meta-base.js';
export type { MetaGraphConfig, MetaGraphBase, MetaSenderProfile } from './meta-base.js';
