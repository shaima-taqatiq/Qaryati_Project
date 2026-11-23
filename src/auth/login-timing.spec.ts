import { sessionStub } from '../../test/helpers/access-session.stub';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';
import { DUMMY_PASSWORD_HASH } from './dummy-password-hash';
import { Role } from '../common/auth/role.enum';

describe.each(['login', 'loginBrowser'] as const)(
  '%s credential work',
  (method) => {
    const users = { findByEmailWithPassword: jest.fn() };
    const tokens = {
      issue: jest.fn(),
      issueBrowser: jest.fn(),
      verifyBrowser: jest.fn(),
      verify: jest.fn(),
    };
    const service = new AuthService(
      users as never,
      tokens as never,
      sessionStub(users) as never,
    );
    let verify: jest.SpyInstance;
    let hashing: jest.SpyInstance;
    beforeEach(() => {
      jest.resetAllMocks();
      verify = jest.spyOn(
        jest.requireActual<typeof argon2>('argon2'),
        'verify',
      );
      hashing = jest.spyOn(jest.requireActual<typeof argon2>('argon2'), 'hash');
      tokens.issue.mockResolvedValue('synthetic-bearer-token');
      tokens.issueBrowser.mockResolvedValue('synthetic-browser-token');
      tokens.verify.mockResolvedValue({ exp: 9999999999 });
      tokens.verifyBrowser.mockResolvedValue({
        jti: 'synthetic-session',
        exp: 9999999999,
      });
    });
    afterEach(() => jest.restoreAllMocks());
    it.each([
      {
        name: 'missing, mismatch',
        exists: false,
        enabled: false,
        matches: false,
        success: false,
      },
      {
        name: 'missing, dummy match',
        exists: false,
        enabled: false,
        matches: true,
        success: false,
      },
      {
        name: 'disabled, correct password',
        exists: true,
        enabled: false,
        matches: true,
        success: false,
      },
      {
        name: 'disabled, wrong password',
        exists: true,
        enabled: false,
        matches: false,
        success: false,
      },
      {
        name: 'enabled, wrong password',
        exists: true,
        enabled: true,
        matches: false,
        success: false,
      },
      {
        name: 'enabled, correct password',
        exists: true,
        enabled: true,
        matches: true,
        success: true,
      },
    ])(
      'performs one verification and enforces account checks: $name',
      async (scenario) => {
        const hash = 'synthetic-stored-hash';
        const user = {
          id: '9007199254740993',
          username: 'fixture',
          email: 'fixture@example.test',
          role: Role.ADMIN,
          enabled: scenario.enabled,
          passwordHash: hash,
        };
        users.findByEmailWithPassword.mockResolvedValue(
          scenario.exists ? user : null,
        );
        verify.mockResolvedValue(scenario.matches);
        const outcome = service[method](
          '  FIXTURE@EXAMPLE.TEST  ',
          'synthetic-password',
        );
        if (scenario.success) {
          const result = await outcome;
          expect(result.user.id).toBe(user.id);
          expect(Object.keys(result.user).sort()).toEqual(
            ['id', 'username', 'email', 'role'].sort(),
          );
          expect(
            tokens[method === 'login' ? 'issue' : 'issueBrowser'].mock.calls
              .length,
          ).toBe(1);
        } else {
          await expect(outcome).rejects.toMatchObject({
            status: 401,
            message: 'Invalid credentials',
          });
          expect(
            tokens.issue.mock.calls.length +
              tokens.issueBrowser.mock.calls.length,
          ).toBe(0);
        }
        expect(users.findByEmailWithPassword).toHaveBeenCalledTimes(1);
        expect(users.findByEmailWithPassword).toHaveBeenCalledWith(
          'fixture@example.test',
        );
        expect(verify.mock.calls.length).toBe(1);
        expect(hashing.mock.calls.length).toBe(0);
        // Compare booleans so a regression does not print PHC hashes or passwords.
        expect(
          verify.mock.calls[0][0] ===
            (scenario.exists ? hash : DUMMY_PASSWORD_HASH),
        ).toBe(true);
        expect(verify.mock.calls[0][1] === 'synthetic-password').toBe(true);
      },
    );
    it('does not turn an unexpected verifier failure into invalid credentials', async () => {
      users.findByEmailWithPassword.mockResolvedValue(null);
      const error = new Error('synthetic operational error');
      verify.mockRejectedValue(error);
      await expect(
        service[method]('fixture@example.test', 'synthetic-password'),
      ).rejects.toBe(error);
      expect(verify.mock.calls.length).toBe(1);
      expect(hashing.mock.calls.length).toBe(0);
      expect(
        tokens.issue.mock.calls.length + tokens.issueBrowser.mock.calls.length,
      ).toBe(0);
    });
    it('does not swallow lookup errors or start verification after a failed lookup', async () => {
      const error = new Error('synthetic database error');
      users.findByEmailWithPassword.mockRejectedValue(error);
      await expect(
        service[method]('fixture@example.test', 'synthetic-password'),
      ).rejects.toBe(error);
      expect(verify.mock.calls.length).toBe(0);
    });
  },
);

describe('Precomputed dummy hash policy', () => {
  it('is a valid Argon2id hash at the installed policy without hashing on the login path', async () => {
    expect(DUMMY_PASSWORD_HASH.startsWith('$argon2id$')).toBe(true);
    expect(argon2.needsRehash(DUMMY_PASSWORD_HASH)).toBe(false);
    expect(
      await argon2.verify(
        DUMMY_PASSWORD_HASH,
        'synthetic-nonmatching-password',
      ),
    ).toBe(false);
  });
});
