import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { BrowserAuthConfig } from './browser-auth.config';
import { BrowserCookieService } from './browser-cookie.service';
import { CsrfService } from './csrf.service';
import { AccessTokenService } from './access-token.service';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../common/auth/role.enum';

const jwtSecret = randomBytes(48).toString('hex');
const defaults = {
  BROWSER_AUTH_ENABLED: 'true',
  NODE_ENV: 'production',
  BROWSER_AUTH_TRUSTED_ORIGINS: 'https://qaryati.example.test',
  BROWSER_AUTH_CSRF_SECRET: randomBytes(48).toString('hex'),
  JWT_SECRET: jwtSecret,
};
const config = (overrides: Record<string, unknown> = {}) =>
  new BrowserAuthConfig({
    get: (key: string) => ({ ...defaults, ...overrides })[key],
  } as ConfigService);

describe('Browser authentication configuration', () => {
  it('is disabled by default without any new secret requirement', () => {
    const settings = new BrowserAuthConfig({
      get: () => undefined,
    } as unknown as ConfigService);
    expect(settings.enabled).toBe(false);
  });
  it.each([
    { BROWSER_AUTH_ENABLED: 'yes' },
    { BROWSER_AUTH_TRUSTED_ORIGINS: '' },
    { BROWSER_AUTH_TRUSTED_ORIGINS: '*' },
    { BROWSER_AUTH_TRUSTED_ORIGINS: 'http://qaryati.example.test' },
    { BROWSER_AUTH_TRUSTED_ORIGINS: 'https://qaryati.example.test/path' },
    {
      BROWSER_AUTH_TRUSTED_ORIGINS: 'https://user:secret@qaryati.example.test',
    },
    { BROWSER_AUTH_CSRF_SECRET: 'short' },
    { BROWSER_AUTH_CSRF_SECRET: jwtSecret },
    { BROWSER_AUTH_ALLOW_LOCAL_HTTP: 'true' },
    { BROWSER_AUTH_TRUSTED_PROXIES: 'true' },
    { BROWSER_AUTH_TRUSTED_PROXIES: '0.0.0.0/0' },
    { BROWSER_AUTH_TRUSTED_PROXIES: '127.0.0.1/33' },
    { BROWSER_AUTH_TRUSTED_PROXIES: '127.0.0.1/24/extra' },
    {
      NODE_ENV: 'test',
      BROWSER_AUTH_ALLOW_LOCAL_HTTP: 'true',
      BROWSER_AUTH_TRUSTED_ORIGINS: 'http://external.example.test',
    },
  ])('fails closed for invalid configuration %#', (overrides) => {
    expect(() => config(overrides)).toThrow();
  });
  it('applies trusted proxy configuration when browser authentication is disabled', () => {
    const settings = config({
      BROWSER_AUTH_ENABLED: 'false',
      BROWSER_AUTH_TRUSTED_PROXIES: '127.0.0.1,10.2.3.0/24',
    });
    expect(settings.enabled).toBe(false);
    expect(settings.trustedProxies).toEqual(['127.0.0.1', '10.2.3.0/24']);
  });

  it('rejects invalid trusted proxy configuration when browser authentication is disabled', () => {
    expect(() =>
      config({
        BROWSER_AUTH_ENABLED: 'false',
        BROWSER_AUTH_TRUSTED_PROXIES: 'true',
      }),
    ).toThrow();
  });
  it('accepts only explicit secure Origins and exact trusted proxies', () => {
    const settings = config({
      BROWSER_AUTH_TRUSTED_PROXIES: '127.0.0.1,10.2.3.0/24',
    });
    expect(settings.secure).toBe(true);
    expect(settings.trustedProxies).toEqual(['127.0.0.1', '10.2.3.0/24']);
  });
  it('permits explicit loopback-only HTTP in a test profile', () => {
    expect(
      config({
        NODE_ENV: 'test',
        BROWSER_AUTH_ALLOW_LOCAL_HTTP: 'true',
        BROWSER_AUTH_TRUSTED_ORIGINS: 'http://127.0.0.1:3000',
      }).secure,
    ).toBe(false);
  });
  it('does not trust a forged forwarding header as HTTPS', () => {
    expect(() =>
      config().assertTransport({
        secure: false,
        headers: { 'x-forwarded-proto': 'https' },
      } as never),
    ).toThrow('HTTPS required');
  });
  it.each([
    undefined,
    'null',
    'https://evil.example.test',
    'https://qaryati.example.test.evil.test',
    'https://qaryati.example.test:444',
  ])('rejects unsafe Origin %#', (origin) => {
    expect(() =>
      config().assertOrigin({ headers: { origin } } as never),
    ).toThrow();
  });
  it('allows missing Origin only for same-origin GET bootstrap with trusted target', () => {
    const request = {
      headers: { 'sec-fetch-site': 'same-origin' },
      protocol: 'https',
      get: () => 'qaryati.example.test',
    } as never;
    expect(() => config().assertOrigin(request, true)).not.toThrow();
    expect(() => config().assertOrigin(request, false)).toThrow();
  });
});

describe('Signed CSRF integrity, expiry and session binding', () => {
  const csrf = new CsrfService(config());
  afterEach(() => jest.restoreAllMocks());
  it('accepts a matching session-bound token', () => {
    const issued = csrf.issue('session', 'session-A');
    expect(() =>
      csrf.verify(issued.token, issued.token, 'session', 'session-A'),
    ).not.toThrow();
  });
  it.each([
    'missing-header',
    'missing-cookie',
    'forged',
    'wrong-purpose',
    'cross-session',
    'mismatched-cookie',
    'expired',
    'unicode',
    'overlong',
  ])('rejects %s without leaking input', (kind) => {
    const issued = csrf.issue('session', 'session-A');
    let cookie: any = issued.token,
      header: any = issued.token,
      purpose: any = 'session',
      binding = 'session-A';
    if (kind === 'missing-header') header = undefined;
    if (kind === 'missing-cookie') cookie = undefined;
    if (kind === 'forged')
      cookie = header =
        issued.token.slice(0, -1) + (issued.token.endsWith('A') ? 'B' : 'A');
    if (kind === 'wrong-purpose') purpose = 'login';
    if (kind === 'cross-session') binding = 'session-B';
    if (kind === 'mismatched-cookie')
      cookie = csrf.issue('session', 'session-A').token;
    if (kind === 'expired')
      jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 901000);
    if (kind === 'unicode') header = '�'.repeat(cookie.length);
    if (kind === 'overlong') cookie = header = 'a'.repeat(513);
    expect(() => csrf.verify(cookie, header, purpose, binding)).toThrow(
      'Invalid CSRF protection',
    );
  });
  it('bounds login tokens to five minutes and session tokens to JWT expiry', () => {
    const now = Math.floor(Date.now() / 1000);
    expect(csrf.issue('login', 'pre-auth').expiresAt).toBe(now + 300);
    expect(csrf.issue('session', 'session-A', now + 10).expiresAt).toBe(
      now + 10,
    );
  });
});

describe('Owned cookie parsing and response attributes', () => {
  const cookies = new BrowserCookieService(config());
  it('sets production host-only HttpOnly/Secure/Lax cookies without Domain', () => {
    const res = { cookie: jest.fn() };
    const now = Date.now();
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Math.floor(now / 1000) * 1000);
    cookies.setAuth(
      res as never,
      'synthetic-token',
      Math.floor(now / 1000) + 900,
    );
    clock.mockRestore();
    expect(res.cookie).toHaveBeenCalledWith(
      '__Host-qaryati_access',
      'synthetic-token',
      {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 900000,
      },
    );
    expect(res.cookie.mock.calls[0][2]).not.toHaveProperty('domain');
  });
  it('clears the same cookies and scope without a positive lifetime', () => {
    const res = { clearCookie: jest.fn() };
    cookies.clear(res as never);
    expect(res.clearCookie).toHaveBeenCalledTimes(2);
    for (const call of res.clearCookie.mock.calls)
      expect(call[1]).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
      });
  });
  it.each([
    '__Host-qaryati_access=a; __Host-qaryati_access=b',
    'qaryati_dev_access=a',
    '__Host-qaryati_access=',
    '__Host-qaryati_access=%61',
    '__Host-qaryati_access=a b',
  ])('rejects malformed or conflicting owned cookie %#', (cookie) => {
    expect(() => cookies.readAuth({ headers: { cookie } } as never)).toThrow();
  });
  it('ignores unrelated cookies and preserves exact JWT bytes', () => {
    expect(
      cookies.readAuth({
        headers: { cookie: 'other=value; __Host-qaryati_access=a.b.c' },
      } as never),
    ).toBe('a.b.c');
  });
});

describe('Cryptographic separation of Browser and Bearer JWTs', () => {
  const jwt = new JwtService({
    secret: jwtSecret,
    signOptions: { algorithm: 'HS256', expiresIn: 900 },
    verifyOptions: { algorithms: ['HS256'] },
  });
  const tokens = new AccessTokenService(jwt);
  it('rejects Browser JWT as Bearer while retaining HS256 and a 900-second lifetime', async () => {
    const token = await tokens.issueBrowser({ id: '42', role: Role.ADMIN });
    const claims = await tokens.verifyBrowser(token);
    expect(claims.aud).toBe('qaryati-browser');
    expect(claims.exp! - Number((jwt.decode(token) as any).iat)).toBe(900);
    await expect(tokens.verify(token)).rejects.toThrow('Invalid token');
  });
  it('rejects legacy Bearer JWT as Cookie authentication', async () => {
    const token = await tokens.issue({ id: '42', role: Role.ADMIN });
    await expect(tokens.verifyBrowser(token)).rejects.toThrow('Invalid token');
  });
  it('issues a new random session binding for every browser login', async () => {
    const a = await tokens.verifyBrowser(
      await tokens.issueBrowser({ id: '42', role: Role.ADMIN }),
    );
    const b = await tokens.verifyBrowser(
      await tokens.issueBrowser({ id: '42', role: Role.ADMIN }),
    );
    expect(a.jti).not.toBe(b.jti);
  });
});
