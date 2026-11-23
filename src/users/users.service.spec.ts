import { AccessSessionService } from '../auth/sessions/access-session.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

import { UsersService } from './users.service';
import { AppUser } from './entities/app-user.entity';
import { Role } from '../common/auth/role.enum';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { DUMMY_PASSWORD_HASH } from '../auth/dummy-password-hash';

describe('UsersService', () => {
  let service: UsersService;

  let dataSource: {
    transaction: jest.Mock;
  };

  let auditService: {
    record: jest.Mock;
  };

  let transactionRepository: {
    createQueryBuilder: jest.Mock;
    update: jest.Mock;
  };

  let queryBuilder: {
    addSelect: jest.Mock;
    orderBy: jest.Mock;
    getMany: jest.Mock;
    getOneOrFail: jest.Mock;
    insert: jest.Mock;
    into: jest.Mock;
    values: jest.Mock;
    returning: jest.Mock;
    execute: jest.Mock;
    setLock: jest.Mock;
    where: jest.Mock;
    getOne: jest.Mock;
    andWhere: jest.Mock;
    getExists: jest.Mock;
  };

  let usersRepository: { findOne: jest.Mock; createQueryBuilder: jest.Mock };
  let transactionManager: { getRepository: jest.Mock; query: jest.Mock };

  beforeEach(async () => {
    queryBuilder = {
      addSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn(),
      getOneOrFail: jest.fn().mockImplementation(async () => ({
        ...queryBuilder.values.mock.calls[0]?.[0],
        id: '9',
        createdAt: new Date(),
      })),
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: [{ id: '9' }] }),
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
      andWhere: jest.fn().mockReturnThis(),
      getExists: jest.fn().mockResolvedValue(true),
    };

    transactionRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const manager = (transactionManager = {
      getRepository: jest.fn().mockReturnValue(transactionRepository),
      query: jest.fn().mockResolvedValue([]),
    });

    dataSource = {
      transaction: jest
        .fn()
        .mockImplementation(async (isolationOrCallback, callback) => {
          return (callback ?? isolationOrCallback)(manager);
        }),
    };

    auditService = {
      record: jest.fn().mockResolvedValue({ id: '1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: AccessSessionService,
          useValue: { revokeAllWithin: jest.fn().mockResolvedValue(undefined) },
        },
        {
          provide: getRepositoryToken(AppUser),
          useValue: {
            findOne: jest.fn(),
            createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
            find: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
          },
        },
        {
          provide: DataSource,
          useValue: dataSource,
        },
        {
          provide: AuditService,
          useValue: auditService,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    usersRepository = module.get(getRepositoryToken(AppUser));
  });

  const creationDto = () => ({
    username: '  created_user  ',
    email: 'CREATED@example.test',
    password: randomBytes(24).toString('hex'),
    role: Role.ADMIN,
  });

  it('creates with Argon2id and an actor-attributed safe CREATE audit in the same transaction', async () => {
    usersRepository.findOne.mockResolvedValue(null);
    const dto = creationDto();
    const result = await service.createUser(dto, '2');
    expect(result).toMatchObject({
      id: '9',
      username: 'created_user',
      email: 'created@example.test',
      role: Role.ADMIN,
      enabled: true,
    });
    expect(result).not.toHaveProperty('passwordHash');
    const persisted = queryBuilder.values.mock.calls[0][0];
    expect(persisted.passwordHash).toMatch(/^\$argon2id\$/);
    const policy = (hash: string) => {
      const [, algorithm, version, parameters, , digest] = hash.split('$');
      return {
        algorithm,
        version,
        parameters: Object.fromEntries(
          parameters.split(',').map((value) => value.split('=')),
        ),
        hashBytes: Buffer.from(digest, 'base64').length,
      };
    };
    // Compare the dummy to the actual UsersService output, not a duplicated policy.
    expect(policy(DUMMY_PASSWORD_HASH)).toEqual(policy(persisted.passwordHash));
    expect(await argon2.verify(persisted.passwordHash, dto.password)).toBe(
      true,
    );
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(transactionManager.getRepository).toHaveBeenCalledWith(AppUser);
    expect(auditService.record).toHaveBeenCalledWith(transactionManager, {
      userId: '2',
      entityType: 'AppUser',
      entityId: '9',
      action: AuditAction.CREATE,
      oldValue: null,
      newValue: { role: Role.ADMIN, enabled: true },
    });
    expect(queryBuilder.execute.mock.invocationCallOrder[0]).toBeLessThan(
      auditService.record.mock.invocationCallOrder[0],
    );
    expect(JSON.stringify(auditService.record.mock.calls)).not.toContain(
      dto.password,
    );
    expect(JSON.stringify(auditService.record.mock.calls)).not.toContain(
      persisted.passwordHash,
    );
  });

  it('preserves duplicate-user rejection before starting a transaction', async () => {
    usersRepository.findOne.mockResolvedValue({ id: '9' });
    await expect(service.createUser(creationDto(), '2')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('propagates creation audit failure out of the transaction', async () => {
    usersRepository.findOne.mockResolvedValue(null);
    auditService.record.mockRejectedValue(new Error('Audit insert failed'));
    await expect(service.createUser(creationDto(), '2')).rejects.toThrow(
      'Audit insert failed',
    );
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(auditService.record).toHaveBeenCalledTimes(1);
  });

  it('preserves unique-constraint conflict handling without creating an audit', async () => {
    usersRepository.findOne.mockResolvedValue(null);
    queryBuilder.execute.mockRejectedValue({ code: '23505' });
    await expect(service.createUser(creationDto(), '2')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('rejects a missing/invalid acting identity before creating anything', async () => {
    await expect(
      service.createUser(creationDto(), undefined as unknown as string),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('prevents an admin from changing their own role', async () => {
    await expect(
      service.updateRole('2', Role.VIEWER, '2'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('prevents an admin from disabling their own account', async () => {
    await expect(service.updateStatus('2', false, '2')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('rejects an invalid role', async () => {
    await expect(
      service.updateRole('1', 'INVALID' as Role, '2'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects a non-boolean account status', async () => {
    await expect(
      service.updateStatus('1', 'false' as unknown as boolean, '2'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('returns 404 when the user does not exist', async () => {
    queryBuilder.getOne.mockResolvedValue(null);

    await expect(
      service.updateRole('999', Role.EDITOR, '2'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(transactionRepository.update).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('updates a role and records the change in audit log', async () => {
    const user = {
      id: '1',
      role: Role.EDITOR,
      enabled: true,
    };

    queryBuilder.getOne.mockResolvedValue(user);

    const result = await service.updateRole('1', Role.VIEWER, '2');

    expect(result.role).toBe(Role.VIEWER);

    expect(queryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write');

    expect(transactionRepository.update).toHaveBeenCalledWith('1', {
      role: Role.VIEWER,
    });

    expect(auditService.record).toHaveBeenCalledWith(expect.anything(), {
      userId: '2',
      entityType: 'AppUser',
      entityId: '1',
      action: AuditAction.UPDATE,
      oldValue: {
        role: Role.EDITOR,
      },
      newValue: {
        role: Role.VIEWER,
      },
    });
  });

  it('updates account status and records the change', async () => {
    const user = {
      id: '1',
      role: Role.VIEWER,
      enabled: true,
    };

    queryBuilder.getOne.mockResolvedValue(user);

    const result = await service.updateStatus('1', false, '2');

    expect(result.enabled).toBe(false);

    expect(auditService.record).toHaveBeenCalledWith(expect.anything(), {
      userId: '2',
      entityType: 'AppUser',
      entityId: '1',
      action: AuditAction.UPDATE,
      oldValue: {
        enabled: true,
      },
      newValue: {
        enabled: false,
      },
    });
  });

  it('propagates audit failures from the transaction', async () => {
    queryBuilder.getOne.mockResolvedValue({
      id: '1',
      role: Role.EDITOR,
      enabled: true,
    });

    auditService.record.mockRejectedValue(new Error('Audit insert failed'));

    await expect(service.updateRole('1', Role.VIEWER, '2')).rejects.toThrow(
      'Audit insert failed',
    );

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(auditService.record).toHaveBeenCalledTimes(1);
  });
  it.each(['02', '0002'])(
    'blocks self updates through alternate ID %s',
    async (id) => {
      await expect(
        service.updateRole(id, Role.VIEWER, '2'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.updateStatus(id, false, '2')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(auditService.record).not.toHaveBeenCalled();
    },
  );

  it.each([
    'abc',
    '0',
    '-1',
    '1.5',
    '+2',
    ' 2',
    '9223372036854775808',
    '99999999999999999999',
  ])('rejects invalid user ID %s before querying or writing', async (id) => {
    await expect(service.findOne(id)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.updateRole(id, Role.EDITOR, '2'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateStatus(id, false, '2')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('keeps large IDs distinct without Number rounding', async () => {
    queryBuilder.getOne.mockResolvedValue({
      id: '9007199254740993',
      role: Role.VIEWER,
    });
    await service.updateRole(
      '9007199254740993',
      Role.EDITOR,
      '9007199254740992',
    );
    expect(queryBuilder.where).toHaveBeenCalledWith('user.id = :id', {
      id: '9007199254740993',
    });
  });

  it.each(['   ', ' ab '])(
    'rejects a short trimmed username %j in direct service calls',
    async (username) => {
      await expect(
        service.createUser(
          {
            username,
            email: 'valid@example.test',
            password: 'ValidPassword123!',
            role: Role.VIEWER,
          },
          '2',
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );
  it.each(['9007199254740992', '9007199254740993'])(
    'projects identifier %s as SQL text for authentication and user reads',
    async (id) => {
      const user = { id, role: Role.VIEWER };
      queryBuilder.getOne.mockResolvedValue(user);
      queryBuilder.getMany.mockResolvedValue([user]);
      expect(await service.findById(id)).toBe(user);
      expect(queryBuilder.where).toHaveBeenCalledWith('user.id = :id', { id });
      expect(await service.findByEmail('viewer@example.test')).toBe(user);
      expect(await service.findByEmailWithPassword('viewer@example.test')).toBe(
        user,
      );
      expect(await service.findAll()).toEqual([user]);
      expect(queryBuilder.addSelect).toHaveBeenCalledWith(
        '"user"."id"::text',
        'user_id',
      );
      expect(queryBuilder.addSelect).toHaveBeenCalledWith('user.passwordHash');
    },
  );
  it('uses the exact generated ID before recording creation audit', async () => {
    const id = '9007199254740993';
    usersRepository.findOne.mockResolvedValue(null);
    queryBuilder.execute.mockResolvedValue({ raw: [{ id }] });
    queryBuilder.getOneOrFail.mockResolvedValue({
      id,
      role: Role.ADMIN,
      enabled: true,
    });
    expect(
      (await service.createUser(creationDto(), '9007199254740992')).id,
    ).toBe(id);
    expect(queryBuilder.returning).toHaveBeenCalledWith('"id"::text AS "id"');
    expect(queryBuilder.where).toHaveBeenCalledWith('user.id = :id', { id });
    expect(auditService.record).toHaveBeenCalledWith(
      transactionManager,
      expect.objectContaining({
        userId: '9007199254740992',
        entityId: id,
      }),
    );
  });
});
