import { afterEach, describe, expect, it, vi } from 'vitest';

import { createInstagramAdapter } from '../src/index.js';

const config = {
  pageAccessToken: 'ig-token',
  appSecret: 'app-secret',
  verifyToken: 'verify-token',
  igUserId: 'ig-123',
};

describe('loginType routes Graph calls to the right host', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function mockFetch() {
    const urls: string[] = [];
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      urls.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'x-1', message_id: 'mid.1' }),
      } as Response;
    }) as unknown as typeof fetch;
    return urls;
  }

  async function exercise(a: ReturnType<typeof createInstagramAdapter>) {
    await a.send({
      id: 'm1',
      channel: 'instagram',
      direction: 'outbound',
      contact: { channel: 'instagram', channelUserId: 'igsid-1' },
      content: { type: 'text', text: 'hi' },
    } as never);
    await a.sendReaction({ channel: 'instagram', channelUserId: 'igsid-1' }, 'mid.1', 'love');
    await a.publishPost({ imageUrl: 'https://cdn.acme.com/a.jpg' });
  }

  it.each([
    [undefined, 'https://graph.facebook.com/v23.0/'],
    ['facebook' as const, 'https://graph.facebook.com/v23.0/'],
    ['instagram' as const, 'https://graph.instagram.com/v23.0/'],
  ])('loginType=%s uses %s', async (loginType, prefix) => {
    const urls = mockFetch();
    await exercise(createInstagramAdapter({ ...config, loginType }));
    expect(urls).toHaveLength(4);
    expect(urls[0]).toMatch(new RegExp(`^${prefix}me/messages\\?`));
    expect(urls[1]).toMatch(new RegExp(`^${prefix}me/messages\\?`));
    expect(urls[2]).toBe(`${prefix}ig-123/media`);
    expect(urls[3]).toBe(`${prefix}ig-123/media_publish`);
  });

  it('an explicit apiBase wins over loginType', async () => {
    const urls = mockFetch();
    await exercise(
      createInstagramAdapter({ ...config, loginType: 'instagram', apiBase: 'http://mock' }),
    );
    expect(urls.every((u) => u.startsWith('http://mock/v23.0/'))).toBe(true);
  });
});
