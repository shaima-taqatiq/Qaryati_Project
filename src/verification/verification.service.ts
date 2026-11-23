import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { DataStatus } from '../common/verification/data-status.enum';
import { VillageName } from '../village/entities/names/village-name.entity';
import { NameOrigin } from '../village/entities/name-origins/name-origin.entity';

type VerificationResponse<T> = Omit<T, 'id'> & { id: string };

@Injectable()
export class VerificationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
  ) {}

  async verifyVillageName(
    id: string,
    status: DataStatus,
    reviewerId: string,
  ): Promise<VerificationResponse<VillageName>> {
    this.validateReviewRequest(id, status);

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(VillageName);

      const record = await repository
        .createQueryBuilder('villageName')
        .select([
          'CAST(villageName.id AS text) AS "id"',
          'CAST(villageName.villageId AS text) AS "villageId"',
          'CAST(villageName.sourceId AS text) AS "sourceId"',
          'CAST(villageName.createdBy AS text) AS "createdBy"',
          'CAST(villageName.verifiedBy AS text) AS "verifiedBy"',
          'villageName.name AS "name"',
          'villageName.language AS "language"',
          'villageName.nameType AS "nameType"',
          'villageName.periodFrom AS "periodFrom"',
          'villageName.periodTo AS "periodTo"',
          'villageName.dataStatus AS "dataStatus"',
          'villageName.createdAt AS "createdAt"',
          'villageName.updatedAt AS "updatedAt"',
          'villageName.verifiedAt AS "verifiedAt"',
          'villageName.version AS "version"',
        ])
        .setLock('pessimistic_write')
        .where('villageName.id = :id', { id })
        .getRawOne<VerificationResponse<VillageName>>();

      if (!record) {
        throw new NotFoundException('Village name not found');
      }

      if (record.dataStatus !== DataStatus.PENDING) {
        throw new ConflictException('Only pending records can be reviewed');
      }

      const oldStatus = record.dataStatus;

      record.dataStatus = status;
      record.verifiedBy = String(reviewerId);
      record.verifiedAt = new Date();

      // Never use a hydrated/rounded entity identity in a persistence operation.
      const update = await repository
        .createQueryBuilder()
        .update(VillageName)
        .set({
          dataStatus: status,
          verifiedBy: reviewerId,
          verifiedAt: record.verifiedAt,
          updatedAt: () => 'CURRENT_TIMESTAMP',
          version: () => '"version" + 1',
        })
        .where('id = :id', { id })
        .returning('"updated_at" AS "updatedAt", "version"')
        .execute();
      const savedRecord = {
        ...record,
        ...update.raw[0],
      } as VerificationResponse<VillageName>;

      await this.auditService.record(manager, {
        userId: String(reviewerId),
        entityType: 'VillageName',
        entityId: id,
        action:
          status === DataStatus.REJECTED
            ? AuditAction.REJECT
            : AuditAction.VERIFY,
        oldValue: {
          dataStatus: oldStatus,
        },
        newValue: {
          dataStatus: savedRecord.dataStatus,
          verifiedBy: savedRecord.verifiedBy,
          verifiedAt: savedRecord.verifiedAt?.toISOString() ?? null,
        },
      });

      return savedRecord;
    });
  }

  async verifyNameOrigin(
    id: string,
    status: DataStatus,
    reviewerId: string,
  ): Promise<VerificationResponse<NameOrigin>> {
    this.validateReviewRequest(id, status);

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(NameOrigin);

      const record = await repository
        .createQueryBuilder('nameOrigin')
        .select([
          'CAST(nameOrigin.id AS text) AS "id"',
          'CAST(nameOrigin.villageId AS text) AS "villageId"',
          'CAST(nameOrigin.sourceId AS text) AS "sourceId"',
          'CAST(nameOrigin.createdBy AS text) AS "createdBy"',
          'CAST(nameOrigin.verifiedBy AS text) AS "verifiedBy"',
          'nameOrigin.meaning AS "meaning"',
          'nameOrigin.explanation AS "explanation"',
          'nameOrigin.dataStatus AS "dataStatus"',
          'nameOrigin.createdAt AS "createdAt"',
          'nameOrigin.updatedAt AS "updatedAt"',
          'nameOrigin.verifiedAt AS "verifiedAt"',
          'nameOrigin.version AS "version"',
        ])
        .setLock('pessimistic_write')
        .where('nameOrigin.id = :id', { id })
        .getRawOne<VerificationResponse<NameOrigin>>();

      if (!record) {
        throw new NotFoundException('Name origin not found');
      }

      if (record.dataStatus !== DataStatus.PENDING) {
        throw new ConflictException('Only pending records can be reviewed');
      }

      const oldStatus = record.dataStatus;

      record.dataStatus = status;
      record.verifiedBy = String(reviewerId);
      record.verifiedAt = new Date();

      const update = await repository
        .createQueryBuilder()
        .update(NameOrigin)
        .set({
          dataStatus: status,
          verifiedBy: reviewerId,
          verifiedAt: record.verifiedAt,
          updatedAt: () => 'CURRENT_TIMESTAMP',
          version: () => '"version" + 1',
        })
        .where('id = :id', { id })
        .returning('"updated_at" AS "updatedAt", "version"')
        .execute();
      const savedRecord = {
        ...record,
        ...update.raw[0],
      } as VerificationResponse<NameOrigin>;

      await this.auditService.record(manager, {
        userId: String(reviewerId),
        entityType: 'NameOrigin',
        entityId: id,
        action:
          status === DataStatus.REJECTED
            ? AuditAction.REJECT
            : AuditAction.VERIFY,
        oldValue: {
          dataStatus: oldStatus,
        },
        newValue: {
          dataStatus: savedRecord.dataStatus,
          verifiedBy: savedRecord.verifiedBy,
          verifiedAt: savedRecord.verifiedAt?.toISOString() ?? null,
        },
      });

      return savedRecord;
    });
  }

  private validateReviewRequest(id: string, status: DataStatus): void {
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
      throw new BadRequestException('Invalid record ID');
    }

    if (
      ![DataStatus.VERIFIED, DataStatus.DISPUTED, DataStatus.REJECTED].includes(
        status,
      )
    ) {
      throw new BadRequestException(
        'Review decision must be VERIFIED, DISPUTED, or REJECTED',
      );
    }
  }
}
