import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { VillageNameService } from './village-name.service';
import { VillageName } from '../../entities/names/village-name.entity';
import { Village } from '../../entities/village.entity';
import { SourceFacade } from '../../../source/facades/source.facade';
import { AuditService } from '../../../audit/audit.service';
import { AuditAction } from '../../../audit/entities/audit-log.entity';
import { NameType } from '../../entities/names/name-type.enum';
import { DataStatus } from '../../../common/verification/data-status.enum';
import { requestContext } from '../../../common/context/request-context';

describe('VillageNameService deletion', () => {
  let service: VillageNameService;
  let dataSource: { transaction: jest.Mock };
  let auditService: { record: jest.Mock };

  const villageName = {
    id: 7,
    villageId: '2',
    name: 'Beit Wazan',
    language: 'en',
    nameType: 'OFFICIAL' as NameType,
    periodFrom: 1900,
    periodTo: null,
    sourceId: '12',
    dataStatus: DataStatus.PENDING,
    createdBy: '5',
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-02T10:00:00.000Z'),
    verifiedBy: null,
    verifiedAt: null,
    version: 3,
  };

  const createManager = (repository: Record<string, jest.Mock>) => ({
    getRepository: jest.fn((entity) => {
      if (entity === VillageName) return repository;
      throw new Error('Unexpected repository');
    }),
  });

  beforeEach(async () => {
    dataSource = { transaction: jest.fn() };
    auditService = { record: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VillageNameService,
        { provide: DataSource, useValue: dataSource },
        { provide: SourceFacade, useValue: { exists: jest.fn() } },
        { provide: AuditService, useValue: auditService },
        {
          provide: getRepositoryToken(VillageName),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Village),
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<VillageNameService>(VillageNameService);
  });

  it('deletes a village name and records the audit in the same transaction', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(villageName),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      existsBy: jest.fn(),
    };

    const manager = createManager(repository);
    dataSource.transaction.mockImplementation(
      (callback: (manager: unknown) => Promise<void>) => callback(manager),
    );

    await requestContext.run(
      { requestId: 'delete-test' },
      () => service.delete(2, 7, 3, 'admin-1'),
    );

    expect(repository.findOne).toHaveBeenCalledWith({
      where: { id: 7, villageId: '2' },
    });
    expect(repository.delete).toHaveBeenCalledWith({
      id: 7,
      villageId: '2',
      version: 3,
    });

    expect(auditService.record).toHaveBeenCalledWith(manager, {
      action: AuditAction.DELETE,
      entityType: 'VillageName',
      entityId: '7',
      userId: 'admin-1',
      requestId: 'delete-test',
      oldValue: {
        id: '7',
        villageId: '2',
        name: 'Beit Wazan',
        language: 'en',
        nameType: 'OFFICIAL',
        periodFrom: 1900,
        periodTo: null,
        sourceId: '12',
        dataStatus: DataStatus.PENDING,
        createdBy: '5',
        createdAt: villageName.createdAt,
        updatedAt: villageName.updatedAt,
        verifiedBy: null,
        verifiedAt: null,
        version: 3,
      },
      newValue: null,
    });
  });

  it('throws 404 when the village name does not exist', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(null),
      delete: jest.fn(),
      existsBy: jest.fn(),
    };

    const manager = createManager(repository);
    dataSource.transaction.mockImplementation(
      (callback: (manager: unknown) => Promise<void>) => callback(manager),
    );

    await requestContext.run(
      { requestId: 'missing-name' },
      async () => {
        await expect(service.delete(2, 7, 3, 'admin-1'))
          .rejects.toBeInstanceOf(NotFoundException);
      },
    );

    expect(repository.delete).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('throws 409 when the supplied version is stale', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(villageName),
      delete: jest.fn(),
      existsBy: jest.fn(),
    };

    const manager = createManager(repository);
    dataSource.transaction.mockImplementation(
      (callback: (manager: unknown) => Promise<void>) => callback(manager),
    );

    await requestContext.run(
      { requestId: 'stale-version' },
      async () => {
        await expect(service.delete(2, 7, 2, 'admin-1'))
          .rejects.toBeInstanceOf(ConflictException);
      },
    );

    expect(repository.delete).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('throws 409 when the delete loses a concurrent update race', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(villageName),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
      existsBy: jest.fn().mockResolvedValue(true),
    };

    const manager = createManager(repository);
    dataSource.transaction.mockImplementation(
      (callback: (manager: unknown) => Promise<void>) => callback(manager),
    );

    await requestContext.run(
      { requestId: 'delete-race' },
      async () => {
        await expect(service.delete(2, 7, 3, 'admin-1'))
          .rejects.toBeInstanceOf(ConflictException);
      },
    );

    expect(repository.existsBy).toHaveBeenCalledWith({
      id: 7,
      villageId: '2',
    });
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('throws 404 when the name disappears during the delete race', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(villageName),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
      existsBy: jest.fn().mockResolvedValue(false),
    };

    const manager = createManager(repository);
    dataSource.transaction.mockImplementation(
      (callback: (manager: unknown) => Promise<void>) => callback(manager),
    );

    await requestContext.run(
      { requestId: 'disappeared-name' },
      async () => {
        await expect(service.delete(2, 7, 3, 'admin-1'))
          .rejects.toBeInstanceOf(NotFoundException);
      },
    );

    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('rejects an oversized request ID before starting the transaction', async () => {
    await requestContext.run(
      { requestId: 'x'.repeat(65) },
      async () => {
        await expect(service.delete(2, 7, 3, 'admin-1'))
          .rejects.toBeInstanceOf(BadRequestException);
      },
    );

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('propagates audit failure during village name deletion', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(villageName),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      existsBy: jest.fn(),
    };

    const manager = createManager(repository);
    const auditError = new Error('Audit database failure');

    auditService.record.mockRejectedValue(auditError);
    dataSource.transaction.mockImplementation(
      (callback: (manager: unknown) => Promise<void>) => callback(manager),
    );

    await requestContext.run(
      { requestId: 'audit-failure' },
      async () => {
        await expect(service.delete(2, 7, 3, 'admin-1'))
          .rejects.toThrow('Audit database failure');
      },
    );

    expect(repository.delete).toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalled();
  });
});
