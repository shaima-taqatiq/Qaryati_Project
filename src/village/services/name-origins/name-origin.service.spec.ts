import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { NameOriginService } from './name-origin.service';
import { NameOrigin } from '../../entities/name-origins/name-origin.entity';
import { Village } from '../../entities/village.entity';
import { SourceFacade } from '../../../source/facades/source.facade';
import { AuditService } from '../../../audit/audit.service';
import { AuditAction } from '../../../audit/entities/audit-log.entity';
import { DataStatus } from '../../../common/verification/data-status.enum';
import { requestContext } from '../../../common/context/request-context';

describe('NameOriginService', () => {
  let service: NameOriginService;
  let dataSource: { transaction: jest.Mock };
  let auditService: { record: jest.Mock };
  let sourceFacade: { exists: jest.Mock };

  const now = new Date('2026-01-02T10:00:00.000Z');

  const origin = {
    id: 7,
    villageId: '2',
    meaning: 'Original meaning',
    explanation: 'Original explanation',
    sourceId: '12',
    dataStatus: DataStatus.PENDING,
    createdBy: '5',
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: now,
    verifiedBy: null,
    verifiedAt: null,
    version: 3,
  };

  const createManager = (
    repositories: Map<unknown, Record<string, jest.Mock>>,
  ) => ({
    getRepository: jest.fn((entity) => {
      const repository = repositories.get(entity);

      if (!repository) {
        throw new Error('Unexpected repository');
      }

      return repository;
    }),
  });

  const runTransaction = (manager: unknown) => {
    dataSource.transaction.mockImplementation(
      (callback: (manager: unknown) => Promise<unknown>) => callback(manager),
    );
  };

  beforeEach(async () => {
    dataSource = { transaction: jest.fn() };
    auditService = { record: jest.fn().mockResolvedValue(undefined) };
    sourceFacade = { exists: jest.fn().mockResolvedValue(true) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NameOriginService,
        { provide: DataSource, useValue: dataSource },
        { provide: SourceFacade, useValue: sourceFacade },
        { provide: AuditService, useValue: auditService },
        {
          provide: getRepositoryToken(NameOrigin),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Village),
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<NameOriginService>(NameOriginService);
  });

  it('creates a name origin and records the audit in the same transaction', async () => {
    const saved = {
      ...origin,
      meaning: 'New meaning',
      explanation: null,
      version: 1,
    };

    const originRepository = {
      create: jest.fn((data) => data),
      save: jest.fn().mockResolvedValue(saved),
    };

    const villageRepository = {
      findOne: jest.fn().mockResolvedValue({ id: 2 }),
    };

    const manager = createManager(
      new Map<unknown, Record<string, jest.Mock>>([
        [NameOrigin, originRepository],
        [Village, villageRepository],
      ]),
    );

    runTransaction(manager);

    await requestContext.run(
      { requestId: 'create-origin' },
      async () => {
        const result = await service.create(
          2,
          {
            meaning: 'New meaning',
            sourceId: 12,
          },
          'admin-1',
        );

        expect(result.id).toBe('7');
        expect(result.villageId).toBe('2');
        expect(result.meaning).toBe('New meaning');
        expect(result.version).toBe(1);
      },
    );

    expect(villageRepository.findOne).toHaveBeenCalledWith({
      where: { id: 2 },
    });

    expect(sourceFacade.exists).toHaveBeenCalledWith(12);
    expect(originRepository.save).toHaveBeenCalled();

    expect(auditService.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: AuditAction.CREATE,
        entityType: 'NameOrigin',
        entityId: '7',
        userId: 'admin-1',
        requestId: 'create-origin',
        newValue: expect.objectContaining({
          meaning: 'New meaning',
          villageId: '2',
        }),
      }),
    );
  });

  it('throws 404 when creating an origin for a missing village', async () => {
    const originRepository = {
      create: jest.fn(),
      save: jest.fn(),
    };

    const villageRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    const manager = createManager(
      new Map<unknown, Record<string, jest.Mock>>([
        [NameOrigin, originRepository],
        [Village, villageRepository],
      ]),
    );

    runTransaction(manager);

    await requestContext.run(
      { requestId: 'missing-village' },
      async () => {
        await expect(
          service.create(
            2,
            { meaning: 'Meaning', sourceId: 12 },
            'admin-1',
          ),
        ).rejects.toBeInstanceOf(NotFoundException);
      },
    );

    expect(originRepository.save).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('rejects creation when the source does not exist', async () => {
    sourceFacade.exists.mockResolvedValue(false);

    const originRepository = {
      create: jest.fn(),
      save: jest.fn(),
    };

    const villageRepository = {
      findOne: jest.fn().mockResolvedValue({ id: 2 }),
    };

    const manager = createManager(
      new Map<unknown, Record<string, jest.Mock>>([
        [NameOrigin, originRepository],
        [Village, villageRepository],
      ]),
    );

    runTransaction(manager);

    await requestContext.run(
      { requestId: 'missing-source' },
      async () => {
        await expect(
          service.create(
            2,
            { meaning: 'Meaning', sourceId: 12 },
            'admin-1',
          ),
        ).rejects.toBeInstanceOf(UnprocessableEntityException);
      },
    );

    expect(originRepository.save).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('updates a name origin and records old and new values', async () => {
    const updated = {
      ...origin,
      meaning: 'Updated meaning',
      version: 4,
      updatedAt: new Date('2026-01-03T10:00:00.000Z'),
    };

    const queryBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const originRepository = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce(origin)
        .mockResolvedValueOnce(updated),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };

    const manager = createManager(
      new Map([[NameOrigin, originRepository]]),
    );

    runTransaction(manager);

    await requestContext.run(
      { requestId: 'update-origin' },
      async () => {
        const result = await service.update(
          2,
          7,
          {
            version: 3,
            meaning: 'Updated meaning',
          },
          'admin-1',
        );

        expect(result.meaning).toBe('Updated meaning');
        expect(result.version).toBe(4);
      },
    );

    expect(queryBuilder.execute).toHaveBeenCalled();
    expect(queryBuilder.where).toHaveBeenCalledWith(
      '"id" = :originId AND "village_id" = :villageId AND "version" = :version',
      {
        originId: 7,
        villageId: '2',
        version: 3,
      },
    );

    expect(auditService.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: AuditAction.UPDATE,
        entityType: 'NameOrigin',
        entityId: '7',
        userId: 'admin-1',
        requestId: 'update-origin',
        oldValue: expect.objectContaining({
          meaning: 'Original meaning',
          version: 3,
        }),
        newValue: expect.objectContaining({
          meaning: 'Updated meaning',
          version: 4,
        }),
      }),
    );
  });

  it('rejects an unknown replacement source before updating or auditing', async () => {
    const repo = { findOne: jest.fn().mockResolvedValue(origin), createQueryBuilder: jest.fn() };
    runTransaction(createManager(new Map([[NameOrigin, repo]])));
    sourceFacade.exists.mockResolvedValue(false);
    await expect(service.update(2, 7, { version: 3, sourceId: 13 }, '5'))
      .rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(sourceFacade.exists).toHaveBeenCalledWith(13);
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('throws 404 when updating a missing name origin', async () => {
    const originRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      createQueryBuilder: jest.fn(),
    };

    const manager = createManager(
      new Map([[NameOrigin, originRepository]]),
    );

    runTransaction(manager);

    await requestContext.run(
      { requestId: 'missing-origin' },
      async () => {
        await expect(
          service.update(
            2,
            7,
            { version: 3, meaning: 'Updated' },
            'admin-1',
          ),
        ).rejects.toBeInstanceOf(NotFoundException);
      },
    );

    expect(originRepository.createQueryBuilder).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('throws 409 when the update loses an optimistic locking race', async () => {
    const queryBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
    };

    const originRepository = {
      findOne: jest.fn().mockResolvedValue(origin),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };

    const manager = createManager(
      new Map([[NameOrigin, originRepository]]),
    );

    runTransaction(manager);

    await requestContext.run(
      { requestId: 'update-conflict' },
      async () => {
        await expect(
          service.update(
            2,
            7,
            { version: 3, meaning: 'Updated' },
            'admin-1',
          ),
        ).rejects.toBeInstanceOf(ConflictException);
      },
    );

    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('rejects an oversized request ID before starting the transaction', async () => {
    await requestContext.run(
      { requestId: 'x'.repeat(65) },
      async () => {
        await expect(
          service.create(
            2,
            { meaning: 'Meaning', sourceId: 12 },
            'admin-1',
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('propagates audit failure during creation', async () => {
    const saved = { ...origin, version: 1 };

    const originRepository = {
      create: jest.fn((data) => data),
      save: jest.fn().mockResolvedValue(saved),
    };

    const villageRepository = {
      findOne: jest.fn().mockResolvedValue({ id: 2 }),
    };

    const manager = createManager(
      new Map<unknown, Record<string, jest.Mock>>([
        [NameOrigin, originRepository],
        [Village, villageRepository],
      ]),
    );

    const auditError = new Error('Audit database failure');
    auditService.record.mockRejectedValue(auditError);

    runTransaction(manager);

    await requestContext.run(
      { requestId: 'audit-failure' },
      async () => {
        await expect(
          service.create(
            2,
            { meaning: 'Meaning', sourceId: 12 },
            'admin-1',
          ),
        ).rejects.toThrow('Audit database failure');
      },
    );

    expect(originRepository.save).toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalled();
  });
});
