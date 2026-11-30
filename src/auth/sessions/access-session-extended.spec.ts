import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { AccessSessionService } from './access-session.service';
import { Role } from '../../common/auth/role.enum';

describe('AccessSessionService lifecycle', () => {
  const query = jest.fn();
  const managerQuery = jest.fn();
  const manager = {
    query: managerQuery,
  } as unknown as EntityManager;

  const transaction = jest.fn();

  const service = new AccessSessionService({
    query,
    transaction,
  } as unknown as DataSource);

  const userId = '9007199254740993';

  const user = {
    id: userId,
    username: 'fixture',
    email: 'fixture@example.test',
    role: Role.ADMIN,
    enabled: true,
    createdAt: new Date(0),
  };

  const now = 1800000000;
  const issue = jest.fn();

  beforeEach(() => {
    jest.resetAllMocks();

    jest.spyOn(Date, 'now').mockReturnValue(now * 1000);

    transaction.mockImplementation(async (_level, callback) =>
      callback(manager),
    );

    managerQuery.mockResolvedValueOnce([user]).mockResolvedValue([]);

    issue.mockResolvedValue({
      token: 'synthetic-token',
      expiresAt: now + 900,
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('creates a bearer session with exact identity', async () => {
    const result = await service.create(userId, 'bearer', issue);

    expect(transaction).toHaveBeenCalledWith(
      'READ COMMITTED',
      expect.any(Function),
    );

    expect(managerQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FOR UPDATE'),
      [userId],
    );

    expect(issue).toHaveBeenCalledWith(user, result.sessionId);

    expect(result.sessionId).toMatch(/^[0-9a-f-]{36}$/);

    expect(managerQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO auth_session'),
      [result.sessionId, userId, 'bearer', now + 900],
    );

    expect(result).toEqual({
      token: 'synthetic-token',
      expiresAt: now + 900,
      sessionId: result.sessionId,
      user,
    });
  });

  it.each([[[]], [[{ ...user, enabled: false }]]])(
    'rejects missing or disabled account (%j)',
    async (rows) => {
      managerQuery.mockReset().mockResolvedValue(rows);

      await expect(
        service.create(userId, 'bearer', issue),
      ).rejects.toMatchObject({ status: 401 });

      expect(issue).not.toHaveBeenCalled();
      expect(managerQuery).toHaveBeenCalledTimes(1);
    },
  );

  it.each([now, now - 1, now + 901, now + 1.5, NaN, Infinity])(
    'rejects invalid expiry %s',
    async (expiresAt) => {
      issue.mockResolvedValue({
        token: 'synthetic-token',
        expiresAt,
      });

      await expect(service.create(userId, 'bearer', issue)).rejects.toThrow(
        'Invalid session expiration',
      );

      expect(managerQuery).toHaveBeenCalledTimes(1);
    },
  );

  it('propagates token issuance failure without inserting', async () => {
    const error = new Error('synthetic issuance failure');

    issue.mockRejectedValue(error);

    await expect(service.create(userId, 'bearer', issue)).rejects.toBe(error);

    expect(managerQuery).toHaveBeenCalledTimes(1);
  });

  it('accepts an active matching session', async () => {
    const id = randomUUID();

    query.mockResolvedValue([{ '?column?': 1 }]);

    await expect(
      service.assertActive(id, userId, 'bearer', now + 1),
    ).resolves.toBeUndefined();

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('revoked_at IS NULL'),
      [id, userId, 'bearer', now + 1],
    );
  });

  it('revokes only the current matching session', async () => {
    const id = randomUUID();

    query.mockResolvedValue([]);

    await service.revokeCurrent(id, userId, 'bearer');

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('revoked_at IS NULL'),
      [id, userId, 'bearer'],
    );
  });

  it('rejects malformed logout session before SQL', async () => {
    await expect(
      service.revokeCurrent('invalid', userId, 'bearer'),
    ).rejects.toMatchObject({ status: 401 });

    expect(query).not.toHaveBeenCalled();
  });

  it('locks the account before revoking all sessions', async () => {
    await service.revokeAll(userId);

    expect(transaction).toHaveBeenCalledWith(
      'READ COMMITTED',
      expect.any(Function),
    );

    expect(managerQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FOR UPDATE'),
      [userId],
    );

    expect(managerQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('UPDATE auth_session'),
      [userId],
    );
  });

  it('revokes within an existing transaction without another lock', async () => {
    await service.revokeAllWithin(manager, userId);

    expect(managerQuery).toHaveBeenCalledTimes(1);

    expect(managerQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE auth_session'),
      [userId],
    );

    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects invalid identity for all write operations before SQL', async () => {
    await expect(service.create('0', 'bearer', issue)).rejects.toMatchObject({
      status: 401,
    });

    await expect(
      service.revokeCurrent(randomUUID(), '0', 'bearer'),
    ).rejects.toMatchObject({ status: 401 });

    await expect(service.revokeAll('0')).rejects.toMatchObject({ status: 401 });

    await expect(service.revokeAllWithin(manager, '0')).rejects.toMatchObject({
      status: 401,
    });

    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(managerQuery).not.toHaveBeenCalled();
  });
});
