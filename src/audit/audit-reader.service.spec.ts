import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuditReaderService, safeAuditDetails } from './audit-reader.service';
import { AuditQueryDto } from './dto/audit-query.dto';

describe('Audit viewer validation and data minimization', () => {
  it.each([
    ['actorUserId', '0'],
    ['entityId', '-1'],
    ['actorUserId', '1.2'],
    ['entityId', '9223372036854775808'],
    ['size', '101'],
    ['page', '0'],
    ['size', '1.5'],
    ['page', '2147483648'],
    ['action', 'HACK'],
    ['entityType', "AppUser' OR 1=1"],
    ['requestId', 'unsafe id'],
    ['requestId', 'a'.repeat(65)],
    ['from', '2026-02-30T00:00:00Z'],
    ['to', '2026-01-01'],
  ])('rejects invalid %s input %s', async (name, value) => {
    const dto = plainToInstance(AuditQueryDto, { [name]: value });
    const errors = await validate(dto);
    if (name === 'entityId' && value === '9223372036854775808') {
      await expect(
        new AuditReaderService({} as never).findAll(dto),
      ).rejects.toThrow('Invalid audit identifier');
    } else expect(errors.length).toBeGreaterThan(0);
  });
  it('preserves maximum BIGINT and applies pagination defaults', async () => {
    const dto = plainToInstance(AuditQueryDto, {
      actorUserId: '9223372036854775807',
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto).toMatchObject({
      page: 1,
      size: 20,
      actorUserId: '9223372036854775807',
    });
  });
  it('rejects reversed dates before querying', async () => {
    await expect(
      new AuditReaderService({} as never).findAll(
        Object.assign(new AuditQueryDto(), {
          from: '2026-11-19T00:00:00Z',
          to: '2026-11-18T00:00:00Z',
        }),
      ),
    ).rejects.toThrow('Date range');
  });
  it.each([
    '2026-11-20T00:00:00+16:00',
    '2026-02-30T00:00:00Z',
    '2026-11-20T12Z\n',
    '',
    '2026-11-20T12:30:45.1234567Z',
  ])(
    'rejects invalid timestamps before constructing a SQL query: %j',
    async (value) => {
      const repository = { createQueryBuilder: jest.fn() };
      for (const field of ['from', 'to']) {
        await expect(
          new AuditReaderService(repository as never).findAll(
            Object.assign(new AuditQueryDto(), { [field]: value }),
          ),
        ).rejects.toMatchObject({ status: 400 });
      }
      expect(repository.createQueryBuilder).not.toHaveBeenCalled();
    },
  );
  it.each([
    { from: '2026-11-20T00:00:00.000002Z', to: '2026-11-20T00:00:00.000001Z' },
    { from: '2026-11-20T00:00:00-02:00', to: '2026-11-20T01:00:00Z' },
  ])(
    'rejects reversed instants including sub-millisecond differences: %j',
    async (bounds) => {
      const repository = { createQueryBuilder: jest.fn() };
      await expect(
        new AuditReaderService(repository as never).findAll(
          Object.assign(new AuditQueryDto(), bounds),
        ),
      ).rejects.toMatchObject({
        status: 400,
        message: 'Date range must start before it ends',
      });
      expect(repository.createQueryBuilder).not.toHaveBeenCalled();
    },
  );
  it('normalizes supported ISO variants and allows equal bounds expressed in different timezones', async () => {
    const builder: any = {};
    for (const method of [
      'andWhere',
      'select',
      'orderBy',
      'addOrderBy',
      'offset',
      'limit',
    ])
      builder[method] = jest.fn().mockReturnValue(builder);
    builder.getCount = jest.fn().mockResolvedValue(0);
    builder.getRawMany = jest.fn().mockResolvedValue([]);
    const query = Object.assign(new AuditQueryDto(), {
      from: '2026-01-01T00:15:00,000001+02:00',
      to: '2025-12-31T221500.000001Z',
    });
    const page = await new AuditReaderService({
      createQueryBuilder: () => builder,
    } as never).findAll(query);
    expect(builder.andWhere).toHaveBeenCalledWith('audit.created_at >= :from', {
      from: '2026-01-01T00:15:00.000001+02:00',
    });
    expect(builder.andWhere).toHaveBeenCalledWith('audit.created_at <= :to', {
      to: '2025-12-31T22:15:00.000001Z',
    });
    expect(page).toMatchObject({
      content: [],
      page: 1,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    expect(query.from).toBe('2026-01-01T00:15:00,000001+02:00');
  });

  it.each(['CREATE', 'UPDATE'])(
    'allows only typed AppUser metadata for %s',
    (action) => {
      expect(
        safeAuditDetails('AppUser', action, {
          role: 'ADMIN',
          enabled: true,
          password: 'synthetic-secret',
          passwordHash: 'synthetic-hash',
          credentials: { token: 'synthetic-token' },
          email: 'private@example.test',
        }),
      ).toEqual({ role: 'ADMIN', enabled: true });
      expect(
        safeAuditDetails('AppUser', action, {
          role: 'synthetic-secret',
          enabled: { password: 'synthetic-secret' },
        }),
      ).toBeNull();
    },
  );
  it.each(['VillageName', 'NameOrigin'])(
    'allowlists %s verification metadata',
    (entity) => {
      expect(
        safeAuditDetails(entity, 'VERIFY', {
          dataStatus: 'VERIFIED',
          verifiedBy: '9007199254740993',
          verifiedAt: '2026-11-19T00:00:00Z',
          password_hash: 'synthetic',
        }),
      ).toEqual({
        dataStatus: 'VERIFIED',
        verifiedBy: '9007199254740993',
        verifiedAt: '2026-11-19T00:00:00.000Z',
      });
      expect(
        safeAuditDetails(entity, 'REJECT', {
          dataStatus: 'secret',
          verifiedBy: 9007199254740992,
          verifiedAt: 'invalid',
        }),
      ).toBeNull();
    },
  );
  it.each([
    ['Unknown', 'CREATE'],
    ['AppUser', 'DELETE'],
    ['VillageName', 'UPDATE'],
  ])('hides unknown %s/%s details', (entity, action) => {
    expect(
      safeAuditDetails(entity, action, {
        role: 'ADMIN',
        password: 'synthetic',
      }),
    ).toBeNull();
  });
  it('parameterizes filters, uses numeric ordering, casts identifiers and never saves', async () => {
    const builder: any = {};
    for (const name of [
      'andWhere',
      'select',
      'orderBy',
      'addOrderBy',
      'offset',
      'limit',
    ])
      builder[name] = jest.fn().mockReturnValue(builder);
    builder.getCount = jest.fn().mockResolvedValue(1);
    builder.getRawMany = jest.fn().mockResolvedValue([
      {
        id: '9007199254740993',
        userId: '9007199254740995',
        entityId: '9223372036854775807',
        entityType: 'AppUser',
        action: 'CREATE',
        oldValue: null,
        newValue: { role: 'ADMIN', password: 'synthetic' },
        requestId: 'safe-id',
        createdAt: new Date('2026-11-19T00:00:00Z'),
      },
    ]);
    const repo: any = {
      createQueryBuilder: jest.fn().mockReturnValue(builder),
      save: jest.fn(),
      delete: jest.fn(),
    };
    const result = await new AuditReaderService(repo).findAll(
      Object.assign(new AuditQueryDto(), {
        actorUserId: '9007199254740995',
        entityType: 'AppUser',
        entityId: '9223372036854775807',
        action: 'CREATE',
        requestId: 'safe-id',
        from: '2026-11-18T00:00:00Z',
        to: '2026-11-20T00:00:00Z',
        page: 2,
        size: 1,
      }),
    );
    expect(builder.andWhere).toHaveBeenCalledWith(
      'audit.user_id = :actorUserId',
      { actorUserId: '9007199254740995' },
    );
    expect(builder.andWhere).toHaveBeenCalledTimes(7);
    expect(builder.orderBy).toHaveBeenCalledWith('audit.created_at', 'DESC');
    expect(builder.addOrderBy).toHaveBeenCalledWith('audit.id', 'DESC');
    expect(builder.select.mock.calls[0][0]).toContain('audit.id::text AS "id"');
    expect(builder.offset).toHaveBeenCalledWith(1);
    expect(result).toMatchObject({
      content: [
        {
          id: '9007199254740993',
          userId: '9007199254740995',
          entityId: '9223372036854775807',
          newValue: { role: 'ADMIN' },
        },
      ],
      page: 2,
      size: 1,
      totalElements: 1,
      totalPages: 1,
    });
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.delete).not.toHaveBeenCalled();
  });
});
