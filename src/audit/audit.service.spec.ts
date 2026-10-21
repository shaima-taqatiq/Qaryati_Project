
import { Test, TestingModule } from '@nestjs/testing';
import { EntityManager } from 'typeorm';

import { AuditService } from './audit.service';
import {
  AuditAction,
  AuditLog,
} from './entities/audit-log.entity';

describe('AuditService', () => {
  let service: AuditService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AuditService],
    }).compile();

    service = module.get<AuditService>(AuditService);
  });

  it('records a verification action using the transaction manager', async () => {
    const savedLog = {
      id: '1',
      userId: '3',
      entityType: 'NameOrigin',
      entityId: '2',
      action: AuditAction.VERIFY,
    };

    const repository = {
      create: jest.fn().mockReturnValue(savedLog),
      save: jest.fn().mockResolvedValue(savedLog),
    };

    const manager = {
      getRepository: jest.fn().mockReturnValue(repository),
    } as unknown as EntityManager;

    const result = await service.record(manager, {
      userId: '3',
      entityType: 'NameOrigin',
      entityId: '2',
      action: AuditAction.VERIFY,
      oldValue: { dataStatus: 'PENDING' },
      newValue: { dataStatus: 'VERIFIED' },
    });

    expect(manager.getRepository).toHaveBeenCalledWith(AuditLog);

    expect(repository.create).toHaveBeenCalledWith({
      userId: '3',
      entityType: 'NameOrigin',
      entityId: '2',
      action: AuditAction.VERIFY,
      oldValue: { dataStatus: 'PENDING' },
      newValue: { dataStatus: 'VERIFIED' },
      requestId: null,
    });

    expect(repository.save).toHaveBeenCalledWith(savedLog);
    expect(result).toEqual(savedLog);
  });

  it('uses null for optional audit fields', async () => {
    const repository = {
      create: jest.fn().mockImplementation((data) => data),
      save: jest.fn().mockImplementation(async (data) => data),
    };

    const manager = {
      getRepository: jest.fn().mockReturnValue(repository),
    } as unknown as EntityManager;

    await service.record(manager, {
      userId: null,
      entityType: 'AppUser',
      entityId: null,
      action: AuditAction.LOGIN_FAILED,
    });

    expect(repository.create).toHaveBeenCalledWith({
      userId: null,
      entityType: 'AppUser',
      entityId: null,
      action: AuditAction.LOGIN_FAILED,
      oldValue: null,
      newValue: null,
      requestId: null,
    });
  });

  it('propagates database errors to the caller', async () => {
    const repository = {
      create: jest.fn().mockReturnValue({}),
      save: jest.fn().mockRejectedValue(
        new Error('Database write failed'),
      ),
    };

    const manager = {
      getRepository: jest.fn().mockReturnValue(repository),
    } as unknown as EntityManager;

    await expect(
      service.record(manager, {
        userId: '2',
        entityType: 'AppUser',
        entityId: '1',
        action: AuditAction.UPDATE,
      }),
    ).rejects.toThrow('Database write failed');
  });
});
