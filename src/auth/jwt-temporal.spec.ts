import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import {
  AccessTokenService,
  BROWSER_TOKEN_AUDIENCE,
} from './access-token.service';
import { Role } from '../common/auth/role.enum';

describe('Strict access-token NumericDate policy (real HS256 signatures)', () => {
  const now = 2_000_000_000;
  const secret = randomBytes(48).toString('hex');
  const jwt = new JwtService({
    secret,
    signOptions: { algorithm: 'HS256', expiresIn: 900 },
    verifyOptions: { algorithms: ['HS256'] },
  });
  const service = new AccessTokenService(jwt);
  const signed = (
    claims: Record<string, unknown>,
    algorithm = 'HS256',
    key = secret,
  ) => {
    const body = [
      Buffer.from(JSON.stringify({ alg: algorithm, typ: 'JWT' })).toString(
        'base64url',
      ),
      Buffer.from(JSON.stringify(claims)).toString('base64url'),
    ].join('.');
    return (
      body +
      '.' +
      createHmac(algorithm === 'HS384' ? 'sha384' : 'sha256', key)
        .update(body)
        .digest('base64url')
    );
  };
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(now * 1000 + 999));
  afterEach(() => jest.restoreAllMocks());

  describe.each(['bearer', 'browser'] as const)('%s transport', (transport) => {
    const claims = () => ({
      sub: '9007199254740993',
      role: Role.ADMIN,
      jti: randomUUID(),
      iat: now,
      exp: now + 900,
      ...(transport === 'browser'
        ? { aud: BROWSER_TOKEN_AUDIENCE, jti: randomUUID() }
        : {}),
    });
    const verify = (token: string) =>
      transport === 'browser'
        ? service.verifyBrowser(token)
        : service.verify(token);
    const invalid: [string, Record<string, unknown>][] = [
      ['missing session jti', { jti: undefined }],
      ['non-UUID session jti', { jti: 'unregistered-legacy' }],
      ['non-string session jti', { jti: 42 }],
      ['missing exp', { exp: undefined }],
      ['missing iat', { iat: undefined }],
      ...(['exp', 'iat'] as const).flatMap(
        (key): [string, Record<string, unknown>][] =>
          [
            ['string', '2000000000'],
            ['null', null],
            ['boolean', true],
            ['array', []],
            ['object', {}],
            ['fractional', now + 0.5],
            ['negative', -1],
            ['unsafe', Number.MAX_SAFE_INTEGER + 1],
          ].map(([name, value]) => [`${key}: ${name}`, { [key]: value }]),
      ),
      ['equal dates', { exp: now }],
      ['reversed dates', { exp: now - 1 }],
      ['901 second lifetime', { exp: now + 901 }],
      ['future iat', { iat: now + 1, exp: now + 900 }],
      ['expiration at current second', { iat: now - 900, exp: now }],
      ['expired token', { iat: now - 901, exp: now - 1 }],
    ];
    it.each(invalid)('rejects %s', async (_name, patch) => {
      await expect(
        verify(signed({ ...claims(), ...patch })),
      ).rejects.toMatchObject({ status: 401 });
    });
    it('accepts exactly 900 seconds and the current issue second at .999 milliseconds', async () => {
      await expect(verify(signed(claims()))).resolves.toMatchObject({
        iat: now,
        exp: now + 900,
      });
    });
    it('accepts an expiration one second after the current whole second', async () => {
      await expect(
        verify(signed({ ...claims(), iat: now - 899, exp: now + 1 })),
      ).resolves.toMatchObject({ exp: now + 1 });
    });
    it('rejects HS384 even with the correct secret', async () => {
      await expect(verify(signed(claims(), 'HS384'))).rejects.toMatchObject({
        status: 401,
      });
    });
    it('rejects a forged HS256 signature', async () => {
      await expect(
        verify(signed(claims(), 'HS256', randomBytes(48).toString('hex'))),
      ).rejects.toMatchObject({ status: 401 });
    });
    it.each(['9007199254740992', '9007199254740993'])(
      'keeps adjacent BIGINT subject %s exact',
      async (sub) => {
        await expect(
          verify(signed({ ...claims(), sub })),
        ).resolves.toMatchObject({ sub });
      },
    );
    it.each([42, '0', '01', '9223372036854775808'])(
      'rejects noncanonical subject %#',
      async (sub) => {
        await expect(
          verify(signed({ ...claims(), sub })),
        ).rejects.toMatchObject({ status: 401 });
      },
    );
  });

  it('accepts normally issued tokens and preserves transport separation', async () => {
    const user = { id: '42', role: Role.ADMIN };
    const bearer = await service.issue(user);
    const browser = await service.issueBrowser(user);
    await expect(service.verify(bearer)).resolves.toMatchObject({
      sub: '42',
      iat: now,
      exp: now + 900,
    });
    await expect(service.verifyBrowser(browser)).resolves.toMatchObject({
      sub: '42',
      aud: BROWSER_TOKEN_AUDIENCE,
      iat: now,
      exp: now + 900,
    });
    await expect(service.verify(browser)).rejects.toMatchObject({
      status: 401,
    });
    await expect(service.verifyBrowser(bearer)).rejects.toMatchObject({
      status: 401,
    });
  });
});
