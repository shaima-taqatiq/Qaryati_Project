import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { VerificationService } from './verification.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { DataStatus } from '../common/verification/data-status.enum';
import { VillageName } from '../village/entities/names/village-name.entity';
import { NameOrigin } from '../village/entities/name-origins/name-origin.entity';

describe('VerificationService', () => {
  let service: VerificationService;

  let dataSource: {
    transaction: jest.Mock;
  };

  let auditService: {
    record: jest.Mock;
  };

  let repository: {
    createQueryBuilder: jest.Mock;
    save: jest.Mock;
  };

  let queryBuilder: {
    select: jest.Mock;
    update: jest.Mock;
    set: jest.Mock;
    returning: jest.Mock;
    execute: jest.Mock;
    setLock: jest.Mock;
    where: jest.Mock;
    getRawOne: jest.Mock;
  };

  let manager: {
    getRepository: jest.Mock;
    query: jest.Mock;
  };

  beforeEach(async () => {
    queryBuilder = {
      select: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({
        raw: [{ version: 1, updatedAt: new Date() }],
        affected: 1,
      }),
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getRawOne: jest.fn(),
    };

    repository = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      save: jest.fn().mockImplementation(async (record) => record),
    };

    manager = {
      getRepository: jest.fn().mockReturnValue(repository),
      // No audited content edit unless a test says otherwise.
      query: jest.fn().mockResolvedValue([]),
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
        VerificationService,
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

    service = module.get<VerificationService>(VerificationService);
  });

  it('rejects an invalid village name ID', async () => {
    await expect(
      service.verifyVillageName('abc', DataStatus.VERIFIED, '3'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects PENDING as a review decision', async () => {
    await expect(
      service.verifyVillageName('1', DataStatus.PENDING, '3'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('returns 404 when the village name does not exist', async () => {
    queryBuilder.getRawOne.mockResolvedValue(null);

    await expect(
      service.verifyVillageName('999', DataStatus.VERIFIED, '3'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(manager.getRepository).toHaveBeenCalledWith(VillageName);
    expect(repository.save).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('prevents reviewing an already verified village name', async () => {
    queryBuilder.getRawOne.mockResolvedValue({
      id: '1',
      dataStatus: DataStatus.VERIFIED,
    });

    await expect(
      service.verifyVillageName('1', DataStatus.REJECTED, '3'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(repository.save).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('verifies a pending village name and records audit', async () => {
    queryBuilder.getRawOne.mockResolvedValue({
      id: '1',
      dataStatus: DataStatus.PENDING,
      verifiedBy: null,
      verifiedAt: null,
    });

    const result = await service.verifyVillageName(
      '1',
      DataStatus.VERIFIED,
      '3',
    );

    expect(result.dataStatus).toBe(DataStatus.VERIFIED);
    expect(result.verifiedBy).toBe('3');
    expect(result.verifiedAt).toBeInstanceOf(Date);
    expect(queryBuilder.where).toHaveBeenLastCalledWith('id = :id', {
      id: '1',
    });
    expect(repository.save).not.toHaveBeenCalled();
    expect(queryBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        dataStatus: DataStatus.VERIFIED,
        verifiedBy: '3',
        verifiedAt: expect.any(Date),
      }),
    );

    expect(queryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write');

    expect(auditService.record).toHaveBeenCalledWith(manager, {
      userId: '3',
      entityType: 'VillageName',
      entityId: '1',
      action: AuditAction.VERIFY,
      oldValue: {
        dataStatus: DataStatus.PENDING,
      },
      newValue: {
        dataStatus: DataStatus.VERIFIED,
        verifiedBy: '3',
        verifiedAt: expect.any(String),
      },
    });
  });

  it('rejects a pending village name and records REJECT', async () => {
    queryBuilder.getRawOne.mockResolvedValue({
      id: '2',
      dataStatus: DataStatus.PENDING,
      verifiedBy: null,
      verifiedAt: null,
    });

    const result = await service.verifyVillageName(
      '2',
      DataStatus.REJECTED,
      '3',
    );

    expect(result.dataStatus).toBe(DataStatus.REJECTED);

    expect(auditService.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        entityType: 'VillageName',
        entityId: '2',
        action: AuditAction.REJECT,
      }),
    );
  });

  it('verifies a pending name origin and records audit', async () => {
    queryBuilder.getRawOne.mockResolvedValue({
      id: '5',
      dataStatus: DataStatus.PENDING,
      verifiedBy: null,
      verifiedAt: null,
    });

    const result = await service.verifyNameOrigin(
      '5',
      DataStatus.VERIFIED,
      '3',
    );

    expect(result.dataStatus).toBe(DataStatus.VERIFIED);

    expect(manager.getRepository).toHaveBeenCalledWith(NameOrigin);

    expect(auditService.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        userId: '3',
        entityType: 'NameOrigin',
        entityId: '5',
        action: AuditAction.VERIFY,
        oldValue: {
          dataStatus: DataStatus.PENDING,
        },
      }),
    );
  });

  it('allows marking a pending name origin as DISPUTED', async () => {
    queryBuilder.getRawOne.mockResolvedValue({
      id: '6',
      dataStatus: DataStatus.PENDING,
      verifiedBy: null,
      verifiedAt: null,
    });

    const result = await service.verifyNameOrigin(
      '6',
      DataStatus.DISPUTED,
      '3',
    );

    expect(result.dataStatus).toBe(DataStatus.DISPUTED);

    expect(auditService.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        entityType: 'NameOrigin',
        action: AuditAction.VERIFY,
        newValue: expect.objectContaining({
          dataStatus: DataStatus.DISPUTED,
        }),
      }),
    );
  });

  it('prevents reviewing a rejected name origin again', async () => {
    queryBuilder.getRawOne.mockResolvedValue({
      id: '7',
      dataStatus: DataStatus.REJECTED,
    });

    await expect(
      service.verifyNameOrigin('7', DataStatus.VERIFIED, '3'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(repository.save).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('propagates audit failures from the transaction', async () => {
    queryBuilder.getRawOne.mockResolvedValue({
      id: '8',
      dataStatus: DataStatus.PENDING,
      verifiedBy: null,
      verifiedAt: null,
    });

    auditService.record.mockRejectedValue(new Error('Audit insert failed'));

    await expect(
      service.verifyNameOrigin('8', DataStatus.VERIFIED, '3'),
    ).rejects.toThrow('Audit insert failed');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(auditService.record).toHaveBeenCalledTimes(1);
  });

  it.each(['verifyVillageName', 'verifyNameOrigin'] as const)(
    '%s projects precise IDs and updates only review fields using the requested string ID',
    async (method) => {
      const id = '9007199254740993';
      queryBuilder.getRawOne.mockResolvedValue({
        id,
        dataStatus: DataStatus.PENDING,
        verifiedBy: null,
        verifiedAt: null,
      });
      const result = await service[method](id, DataStatus.VERIFIED, '3');
      const alias =
        method === 'verifyVillageName' ? 'villageName' : 'nameOrigin';
      expect(queryBuilder.select).toHaveBeenCalledWith(
        expect.arrayContaining([
          `CAST(${alias}.id AS text) AS "id"`,
          `CAST(${alias}.villageId AS text) AS "villageId"`,
          `CAST(${alias}.sourceId AS text) AS "sourceId"`,
        ]),
      );
      expect(queryBuilder.where).toHaveBeenLastCalledWith('id = :id', { id });
      const fields = queryBuilder.set.mock.calls[0][0];
      expect(Object.keys(fields).sort()).toEqual(
        [
          'dataStatus',
          'verifiedAt',
          'verifiedBy',
          'updatedAt',
          'version',
        ].sort(),
      );
      expect(fields.version()).toBe('"version" + 1');
      expect(repository.save).not.toHaveBeenCalled();
      expect(result.id).toBe(id);
      expect(auditService.record).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ entityId: id }),
      );
    },
  );

  describe.each(['verifyVillageName', 'verifyNameOrigin'] as const)(
    '%s record ID boundaries',
    (method) => {
      it.each([
        'abc',
        '0',
        '-1',
        '1.5',
        '01',
        ' 1',
        '9223372036854775808',
        '9999999999999999999',
        '10000000000000000000',
      ])('rejects invalid ID %s before opening a transaction', async (id) => {
        await expect(
          service[method](id, DataStatus.VERIFIED, '3'),
        ).rejects.toMatchObject({ status: 400 });
        expect(dataSource.transaction).not.toHaveBeenCalled();
        expect(repository.createQueryBuilder).not.toHaveBeenCalled();
        expect(repository.save).not.toHaveBeenCalled();
        expect(auditService.record).not.toHaveBeenCalled();
      });

      it.each(['1', '9007199254740993', '9223372036854775807'])(
        'keeps valid ID %s exact and preserves 404 for missing records',
        async (id) => {
          queryBuilder.getRawOne.mockResolvedValue(null);
          await expect(
            service[method](id, DataStatus.VERIFIED, '3'),
          ).rejects.toBeInstanceOf(NotFoundException);
          const alias =
            method === 'verifyVillageName' ? 'villageName' : 'nameOrigin';
          expect(queryBuilder.where).toHaveBeenCalledWith(alias + '.id = :id', {
            id,
          });
          expect(dataSource.transaction).toHaveBeenCalledTimes(1);
          expect(repository.save).not.toHaveBeenCalled();
          expect(auditService.record).not.toHaveBeenCalled();
        },
      );
    },
  );

  describe.each([
    ['verifyVillageName', 'VillageName'],
    ['verifyNameOrigin', 'NameOrigin'],
  ] as const)('%s reviewer independence', (method, entityType) => {
    const pending = (createdBy: string | null) => ({
      id: '1',
      createdBy,
      dataStatus: DataStatus.PENDING,
      verifiedBy: null,
      verifiedAt: null,
    });

    it('rejects the creator as reviewer with 422 and writes nothing', async () => {
      queryBuilder.getRawOne.mockResolvedValue(pending('3'));

      await expect(
        service[method]('1', DataStatus.VERIFIED, '3'),
      ).rejects.toMatchObject({
        status: 422,
        response: { code: 'BUSINESS_RULE_VIOLATION' },
      });
      expect(queryBuilder.execute).not.toHaveBeenCalled();
      expect(auditService.record).not.toHaveBeenCalled();
    });

    it('rejects the latest content editor as reviewer with 422 and writes nothing', async () => {
      queryBuilder.getRawOne.mockResolvedValue(pending('5'));
      manager.query.mockResolvedValue([{ user_id: '3' }]);

      await expect(
        service[method]('1', DataStatus.REJECTED, '3'),
      ).rejects.toMatchObject({
        status: 422,
        response: { code: 'BUSINESS_RULE_VIOLATION' },
      });
      expect(queryBuilder.execute).not.toHaveBeenCalled();
      expect(auditService.record).not.toHaveBeenCalled();
    });

    it('accepts a reviewer who neither created nor last edited the record', async () => {
      queryBuilder.getRawOne.mockResolvedValue(pending('5'));
      manager.query.mockResolvedValue([{ user_id: '6' }]);

      const result = await service[method]('1', DataStatus.VERIFIED, '3');

      expect(result.dataStatus).toBe(DataStatus.VERIFIED);
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [
        entityType,
        '1',
      ]);
    });
  });
});
