import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { DataSource } from 'typeorm';
import { bootstrapInitialAdmin } from './bootstrap-initial-admin';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { Role } from '../common/auth/role.enum';
import { LAST_ACTIVE_ADMIN_LOCK_KEY } from './users.service';

describe('First ADMIN bootstrap security', () => {
  const query = jest.fn();
  const manager = { query };
  const transaction = jest.fn();
  const record = jest.fn();

  const database = {
    transaction,
  } as unknown as DataSource;

  const audit = {
    record,
  } as unknown as AuditService;

  const id = '9007199254740993';

  const input = {
    username: 'initial_admin',
    email: 'admin@example.test',
    password: randomBytes(24).toString('hex'),
  };

  beforeEach(() => {
    jest.resetAllMocks();

    transaction.mockImplementation(async (_level, callback) =>
      callback(manager),
    );

    query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ present: false }])
      .mockResolvedValueOnce([{ id }]);

    record.mockResolvedValue({});
  });

  it('creates the first ADMIN with real Argon2id hashing', async () => {
    const result = await bootstrapInitialAdmin(database, input, audit);

    expect(result).toEqual({ id });

    expect(transaction).toHaveBeenCalledWith(
      'READ COMMITTED',
      expect.any(Function),
    );

    expect(query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('pg_advisory_xact_lock'),
      [LAST_ACTIVE_ADMIN_LOCK_KEY],
    );

    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("role='ADMIN'"),
    );

    const [sql, params] = query.mock.calls[2];

    expect(sql).toContain("'ADMIN',true");
    expect(sql).toContain('RETURNING id::text');

    expect(params[0]).toBe(input.username);
    expect(params[1]).toBe(input.email);

    const hash = params[2];

    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toBe(input.password);

    expect(await argon2.verify(hash, input.password)).toBe(true);
  });

  it('records a sanitized audit event with exact BIGINT identity', async () => {
    await bootstrapInitialAdmin(database, input, audit);

    expect(record).toHaveBeenCalledTimes(1);

    expect(record).toHaveBeenCalledWith(manager, {
      userId: null,
      entityType: 'AppUser',
      entityId: id,
      action: AuditAction.CREATE,
      oldValue: null,
      newValue: {
        role: Role.ADMIN,
        enabled: true,
      },
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });

    const event = record.mock.calls[0][1];

    expect(JSON.stringify(event)).not.toContain(input.password);

    expect(JSON.stringify(event)).not.toMatch(
      /password|token|credential|cookie/i,
    );
  });

  it('rejects bootstrap when an ADMIN already exists', async () => {
    query
      .mockReset()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ present: true }]);

    await expect(
      bootstrapInitialAdmin(database, input, audit),
    ).rejects.toMatchObject({ status: 409 });

    expect(query).toHaveBeenCalledTimes(2);
    expect(record).not.toHaveBeenCalled();
  });

  it.each([
    { role: Role.ADMIN },
    { enabled: true },
    { id: '123' },
    { passwordHash: 'unsupported' },
  ])('rejects unsupported fields %j', async (extra) => {
    await expect(
      bootstrapInitialAdmin(database, { ...input, ...extra }, audit),
    ).rejects.toThrow('Unsupported bootstrap field');

    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it.each([
    { username: '' },
    { username: 'ab' },
    { email: 'invalid-email' },
    { password: 'short' },
    { password: 'a'.repeat(129) },
  ])('rejects invalid account input %j', async (invalid) => {
    await expect(
      bootstrapInitialAdmin(database, { ...input, ...invalid }, audit),
    ).rejects.toBeDefined();

    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('propagates audit failure instead of reporting success', async () => {
    const failure = new Error('Synthetic audit failure');

    record.mockRejectedValue(failure);

    await expect(bootstrapInitialAdmin(database, input, audit)).rejects.toBe(
      failure,
    );

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('propagates database failure without creating an audit event', async () => {
    const failure = new Error('Synthetic database failure');

    query.mockReset().mockRejectedValue(failure);

    await expect(bootstrapInitialAdmin(database, input, audit)).rejects.toBe(
      failure,
    );

    expect(record).not.toHaveBeenCalled();
  });
});
