import { randomUUID } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { AccessTokenService } from './access-token.service';
import { Role } from '../common/auth/role.enum';

describe('AccessTokenService preserves JWT behavior', () => {
  const jwt = { signAsync: jest.fn(), verifyAsync: jest.fn() };
  const service = new AccessTokenService(jwt as never);
  beforeEach(() => jest.resetAllMocks());

  it('issues subject, role and a unique session claim', async () => {
    jwt.signAsync.mockResolvedValue('synthetic-token');
    await expect(service.issue({ id: '42', role: Role.ADMIN })).resolves.toBe(
      'synthetic-token',
    );
    expect(jwt.signAsync).toHaveBeenCalledTimes(1);
    expect(jwt.signAsync).toHaveBeenCalledWith({
      sub: '42',
      role: Role.ADMIN,
      jti: expect.any(String),
    });
  });
  it('uses distinct signed identifiers for repeated Bearer issuance in the same second', async () => {
    jwt.signAsync.mockResolvedValue('synthetic-token');
    await service.issue({ id: '42', role: Role.ADMIN });
    await service.issue({ id: '42', role: Role.ADMIN });
    expect(jwt.signAsync.mock.calls[0][0].jti).not.toBe(
      jwt.signAsync.mock.calls[1][0].jti,
    );
  });
  it('propagates signing failures without issuing a response', async () => {
    const error = new Error('synthetic signing failure');
    jwt.signAsync.mockRejectedValue(error);
    await expect(service.issue({ id: '42', role: Role.ADMIN })).rejects.toBe(
      error,
    );
  });
  it.each(['1', '9007199254740993', '9223372036854775807'])(
    'preserves the exact valid subject %s',
    async (sub) => {
      const iat = Math.floor(Date.now() / 1000);
      const payload = {
        sub,
        jti: randomUUID(),
        role: Role.VIEWER,
        iat,
        exp: iat + 900,
      };
      jwt.verifyAsync.mockResolvedValue(payload);
      await expect(service.verify('synthetic-token')).resolves.toBe(payload);
      expect(jwt.verifyAsync).toHaveBeenCalledWith('synthetic-token');
    },
  );
  it.each([
    undefined,
    null,
    {},
    { sub: 42 },
    { sub: '' },
    { sub: '0' },
    { sub: '01' },
    { sub: '-1' },
    { sub: '1.5' },
    { sub: ' 1' },
    { sub: '9223372036854775808' },
    { sub: '99999999999999999999' },
  ])(
    'rejects malformed subject payload %j using the existing error',
    async (payload) => {
      jwt.verifyAsync.mockResolvedValue(payload);
      await expect(service.verify('synthetic-token')).rejects.toMatchObject({
        message: 'Invalid token',
        status: 401,
      });
    },
  );
  it('keeps verifier failures indistinguishable as invalid or expired tokens', async () => {
    jwt.verifyAsync.mockRejectedValue(
      new Error('synthetic verifier internals'),
    );
    await expect(service.verify('synthetic-token')).rejects.toEqual(
      new UnauthorizedException('Invalid or expired token'),
    );
  });
  it('does not make the role claim authoritative or add a new role requirement', async () => {
    const iat = Math.floor(Date.now() / 1000);
    const payload = { sub: '42', jti: randomUUID(), iat, exp: iat + 900 };
    jwt.verifyAsync.mockResolvedValue(payload);
    await expect(service.verify('synthetic-token')).resolves.toBe(payload);
  });
  it.each(['9007199254740992', '9007199254740993'])(
    'issues exact adjacent subject %s for both transports',
    async (id) => {
      jwt.signAsync.mockResolvedValue('synthetic-token');
      await service.issue({ id, role: Role.VIEWER });
      await service.issueBrowser({ id, role: Role.VIEWER });
      expect(jwt.signAsync.mock.calls[0][0].sub).toBe(id);
      expect(jwt.signAsync.mock.calls[1][0].sub).toBe(id);
    },
  );
  it.each([9007199254740992, 42, undefined, '0', '01', '9223372036854775808'])(
    'refuses a noncanonical or numeric identity before signing (%#)',
    (id) => {
      const user = { id, role: Role.VIEWER } as never;
      expect(() => service.issue(user)).toThrow(UnauthorizedException);
      expect(() => service.issueBrowser(user)).toThrow(UnauthorizedException);
      expect(jwt.signAsync).not.toHaveBeenCalled();
    },
  );
});
