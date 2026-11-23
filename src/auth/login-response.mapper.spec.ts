import { toLoginResponse } from './login-response.mapper';
import { Role } from '../common/auth/role.enum';

describe('Bearer login response allowlist', () => {
  it('retains the complete response contract while excluding all extra account data', () => {
    const user = {
      id: '42',
      username: 'synthetic_user',
      email: 'synthetic@example.test',
      role: Role.ADMIN,
      enabled: true,
      passwordHash: 'synthetic-hash',
      password: 'synthetic-password',
      credentials: { secret: 'synthetic-secret' },
      createdAt: new Date(),
    };
    expect(toLoginResponse(user, 'synthetic-token')).toEqual({
      access_token: 'synthetic-token',
      token_type: 'Bearer',
      expires_in: 900,
      user: {
        id: '42',
        username: 'synthetic_user',
        email: 'synthetic@example.test',
        role: 'ADMIN',
      },
    });
  });
  it('preserves exact string identifiers above the Number precision boundary', () => {
    expect(
      toLoginResponse(
        {
          id: '9007199254740993',
          username: 'fixture',
          email: 'fixture@example.test',
          role: Role.VIEWER,
        },
        'synthetic-token',
      ).user.id,
    ).toBe('9007199254740993');
  });
});
