import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { VillageService } from './village.service';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { Village } from '../entities/village.entity';
import { Governorate } from '../entities/governorate.entity';

describe('VillageService', () => {
  let service: VillageService;
  let dataSource: { transaction: jest.Mock };
  let auditService: { record: jest.Mock };
  let villageRepository: Partial<Record<keyof Repository<Village>, jest.Mock>>;

  beforeEach(async () => {
    dataSource = {
      transaction: jest.fn(),
    };
    auditService = { record: jest.fn() };

    villageRepository = {
      findOne: jest.fn(),
      exists: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VillageService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(Village), useValue: villageRepository },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<VillageService>(VillageService);
  });

  it('throws 422 when the governorate does not exist during creation', async () => {
    const governorateRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === Governorate) return governorateRepository;
        throw new Error('Unexpected repository');
      }),
    };

    dataSource.transaction.mockImplementation((callback) => callback(manager));

    await expect(
      service.create({
        slug: 'beit-wazan',
        nameAr: 'بيت وزن',
        governorateId: 999,
      }, 'admin-1'),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('throws 409 when the version is stale during update', async () => {
    const villageRepositoryForTransaction = {
      findOne: jest.fn()
        .mockResolvedValueOnce({ id: 1, version: 2 })
        .mockResolvedValueOnce(null),
      exists: jest.fn().mockResolvedValue(true),
      createQueryBuilder: jest.fn(() => ({
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 0 }),
      })),
    };

    const governorateRepository = {
      findOne: jest.fn().mockResolvedValue({ id: 3 }),
    };

    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === Village) return villageRepositoryForTransaction;
        if (entity === Governorate) return governorateRepository;
        throw new Error('Unexpected repository');
      }),
    };

    dataSource.transaction.mockImplementation((callback) => callback(manager));

    await expect(
      service.update(1, {
        nameAr: 'بيت وزن',
        governorateId: 3,
        version: 1,
      }, 'admin-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('deletes a village and records the audit', async () => {
    const village = {
      id: 1,
      slug: 'beit-wazan',
      nameAr: 'بيت وزن',
      nameEn: 'Beit Wazan',
      governorateId: 3,
      localAuthorityId: 4,
      version: 2,
    };

    const villageRepositoryForTransaction = {
      findOne: jest.fn().mockResolvedValue(village),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === Village) return villageRepositoryForTransaction;
        throw new Error('Unexpected repository');
      }),
    };

    dataSource.transaction.mockImplementation((callback) => callback(manager));

    await service.delete(1, 'admin-1');

    expect(villageRepositoryForTransaction.delete).toHaveBeenCalledWith(1);
    expect(auditService.record).toHaveBeenCalledWith(manager, {
      action: AuditAction.DELETE,
      entityType: 'Village',
      entityId: '1',
      userId: 'admin-1',
      oldValue: {
        id: 1,
        slug: 'beit-wazan',
        nameAr: 'بيت وزن',
        nameEn: 'Beit Wazan',
        governorateId: 3,
        localAuthorityId: 4,
        version: 2,
      },
      newValue: null,
    });
  });

  it('propagates audit failure during village deletion', async () => {
    const villageRepositoryForTransaction = {
      findOne: jest.fn().mockResolvedValue({
        id: 1,
        slug: 'beit-wazan',
        nameAr: 'بيت وزن',
        nameEn: 'Beit Wazan',
        governorateId: 3,
        localAuthorityId: 4,
        version: 2,
      }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === Village) return villageRepositoryForTransaction;
        throw new Error('Unexpected repository');
      }),
    };

    const auditError = new Error('Audit database failure');
    auditService.record.mockRejectedValue(auditError);
    dataSource.transaction.mockImplementation((callback) => callback(manager));

    await expect(service.delete(1, 'admin-1')).rejects.toThrow('Audit database failure');

    expect(villageRepositoryForTransaction.delete).toHaveBeenCalledWith(1);
    expect(auditService.record).toHaveBeenCalled();
  });
});
