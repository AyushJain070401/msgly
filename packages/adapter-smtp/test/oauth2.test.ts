import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  transportOpts: [] as Record<string, unknown>[],
  imapOpts: [] as Record<string, unknown>[],
  transports: [] as { provision: unknown; close: ReturnType<typeof vi.fn> }[],
  verify: vi.fn(async () => true),
}));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn((opts: Record<string, unknown>) => {
      h.transportOpts.push(opts);
      const t = { verify: h.verify, sendMail: vi.fn(), close: vi.fn(), set: vi.fn(), provision: undefined as unknown };
      t.set.mockImplementation((k: string, v: unknown) => {
        if (k === 'oauth2_provision_cb') t.provision = v;
      });
      h.transports.push(t);
      return t;
    }),
  },
}));

vi.mock('imapflow', () => ({
  ImapFlow: vi.fn(function (this: Record<string, unknown>, opts: Record<string, unknown>) {
    h.imapOpts.push(opts);
    this.connect = vi.fn(async () => {});
    this.logout = vi.fn(async () => {});
    this.getMailboxLock = vi.fn(async () => ({ release: () => {} }));
    this.fetch = vi.fn(() => (async function* () {})());
    this.on = vi.fn();
  }),
}));

import { createSmtpAdapter, isOAuth2Auth } from '../src/index.js';

const server = (auth: unknown, host = 'smtp.office365.com', port = 587) => ({
  host,
  port,
  secure: false,
  auth,
});

beforeEach(() => {
  h.transportOpts.length = 0;
  h.imapOpts.length = 0;
  h.transports.length = 0;
  h.verify.mockReset();
  h.verify.mockResolvedValue(true);
});

describe('auth shapes', () => {
  it('passes password auth to nodemailer and imapflow unchanged', async () => {
    const auth = { user: 'a@yahoo.com', pass: 'app-pw' };
    const a = createSmtpAdapter({
      emailAddress: 'a@yahoo.com',
      smtp: server(auth, 'smtp.mail.yahoo.com', 465),
      imap: { ...server(auth, 'imap.mail.yahoo.com', 993), secure: true },
    } as never);
    expect((await a.verifyCredentials()).ok).toBe(true);
    expect(h.transportOpts[0]!.auth).toEqual({ user: 'a@yahoo.com', pass: 'app-pw' });
    await a.start();
    await a.stop();
    expect(h.imapOpts[0]!.auth).toEqual({ user: 'a@yahoo.com', pass: 'app-pw' });
  });

  it('sends a static OAuth2 token as XOAUTH2 to both', async () => {
    const auth = { user: 'bot@contoso.com', accessToken: 'tok-1' };
    const a = createSmtpAdapter({
      emailAddress: 'bot@contoso.com',
      smtp: server(auth),
      imap: { ...server(auth, 'outlook.office365.com', 993), secure: true },
    } as never);
    expect((await a.verifyCredentials()).ok).toBe(true);
    expect(h.transportOpts[0]!.auth).toEqual({
      type: 'OAuth2',
      user: 'bot@contoso.com',
      accessToken: 'tok-1',
    });
    await a.start();
    await a.stop();
    expect(h.imapOpts[0]!.auth).toEqual({ user: 'bot@contoso.com', accessToken: 'tok-1' });
  });

  it('uses one transport and a provision callback for getAccessToken', async () => {
    let n = 0;
    const getAccessToken = vi.fn(async () => `tok-${++n}`);
    const auth = { user: 'bot@contoso.com', getAccessToken };
    const a = createSmtpAdapter({
      emailAddress: 'bot@contoso.com',
      smtp: server(auth),
      imap: { ...server(auth, 'outlook.office365.com', 993), secure: true },
    } as never);
    await a.verifyCredentials();
    await a.verifyCredentials();
    // Cached: never rebuilt or closed under a concurrent send.
    expect(h.transportOpts).toHaveLength(1);
    expect(h.transportOpts[0]!.auth).toEqual({ type: 'OAuth2', user: 'bot@contoso.com' });
    expect(h.transports[0]!.close).not.toHaveBeenCalled();
    const provision = h.transports[0]!.provision as (
      u: string,
      renew: boolean,
      cb: (e: Error | null, t?: string) => void,
    ) => void;
    const token = await new Promise((res, rej) =>
      provision('bot@contoso.com', true, (e, t) => (e ? rej(e) : res(t))),
    );
    expect(token).toBe('tok-1');
    await a.start();
    await a.stop();
    expect(h.imapOpts[0]!.auth).toEqual({ user: 'bot@contoso.com', accessToken: 'tok-2' });
  });

  it('isOAuth2Auth discriminates the shapes', () => {
    expect(isOAuth2Auth({ user: 'u', pass: 'p' })).toBe(false);
    expect(isOAuth2Auth({ user: 'u', accessToken: 't' })).toBe(true);
    expect(isOAuth2Auth({ user: 'u', getAccessToken: async () => 't' })).toBe(true);
  });
});

describe('auth error hints', () => {
  it('suggests OAuth2 when Microsoft basic auth is disabled', async () => {
    h.verify.mockRejectedValue(
      new Error('535 5.7.139 Authentication unsuccessful, basic authentication is disabled.'),
    );
    const r = await createSmtpAdapter({
      emailAddress: 'a@contoso.com',
      smtp: server({ user: 'a@contoso.com', pass: 'pw' }),
    } as never).verifyCredentials();
    expect(r.ok).toBe(false);
    expect(r.hint).toMatch(/OAuth2/);
    expect(r.hint).toMatch(/December 2026/);
  });

  it('keeps the app-password hint for Gmail/Yahoo and mentions OAuth2', async () => {
    h.verify.mockRejectedValue(new Error('535 Invalid credentials'));
    const r = await createSmtpAdapter({
      emailAddress: 'a@yahoo.com',
      smtp: server({ user: 'a@yahoo.com', pass: 'pw' }, 'smtp.mail.yahoo.com', 465),
    } as never).verifyCredentials();
    expect(r.hint).toMatch(/app-specific password/);
    expect(r.hint).toMatch(/OAuth2/);
  });

  it('rejects OAuth2 config with no token source', async () => {
    const r = await createSmtpAdapter({
      emailAddress: 'a@contoso.com',
      smtp: server({ type: 'OAuth2', user: 'a@contoso.com' }),
    } as never).verifyCredentials();
    expect(r.ok).toBe(false);
    expect(r.hint).toMatch(/accessToken/);
  });
});
