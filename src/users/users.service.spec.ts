import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { UsersService } from './users.service';
import { AppUser } from './entities/app-user.entity';
import { Role } from '../common/auth/role.enum';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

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
    save: jest.Mock;
  };

  let queryBuilder: {
    setLock: jest.Mock;
    where: jest.Mock;
    getOne: jest.Mock;
  };

  beforeEach(async () => {
    queryBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    transactionRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      save: jest.fn().mockImplementation(async (user) => user),
    };

    const manager = {
      getRepository: jest.fn().mockReturnValue(transactionRepository),
    };

    dataSource = {
      transaction: jest.fn().mockImplementation(async (callback) => {
        return callback(manager);
      }),
    };

    auditService = {
      record: jest.fn().mockResolvedValue({ id: '1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(AppUser),
          useValue: {
            findOne: jest.fn(),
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

    expect(transactionRepository.save).not.toHaveBeenCalled();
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

    expect(transactionRepository.save).toHaveBeenCalled();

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
        service.createUser({
          username,
          email: 'valid@example.test',
          password: 'ValidPassword123!',
          role: Role.VIEWER,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );
});
