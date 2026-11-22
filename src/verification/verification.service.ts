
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
  ): Promise<VillageName> {
    this.validateReviewRequest(id, status);

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(VillageName);

      const record = await repository
        .createQueryBuilder('villageName')
        .setLock('pessimistic_write')
        .where('villageName.id = :id', { id })
        .getOne();

      if (!record) {
        throw new NotFoundException('Village name not found');
      }

      if (record.dataStatus !== DataStatus.PENDING) {
        throw new ConflictException(
          'Only pending records can be reviewed',
        );
      }

      const oldStatus = record.dataStatus;

      record.dataStatus = status;
      record.verifiedBy = String(reviewerId);
      record.verifiedAt = new Date();

      const savedRecord = await repository.save(record);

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
  ): Promise<NameOrigin> {
    this.validateReviewRequest(id, status);

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(NameOrigin);

      const record = await repository
        .createQueryBuilder('nameOrigin')
        .setLock('pessimistic_write')
        .where('nameOrigin.id = :id', { id })
        .getOne();

      if (!record) {
        throw new NotFoundException('Name origin not found');
      }

      if (record.dataStatus !== DataStatus.PENDING) {
        throw new ConflictException(
          'Only pending records can be reviewed',
        );
      }

      const oldStatus = record.dataStatus;

      record.dataStatus = status;
      record.verifiedBy = String(reviewerId);
      record.verifiedAt = new Date();

      const savedRecord = await repository.save(record);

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

  private validateReviewRequest(
    id: string,
    status: DataStatus,
  ): void {
    if (
      !/^[1-9]\d{0,18}$/.test(id) ||
      BigInt(id) > 9223372036854775807n
    ) {
      throw new BadRequestException('Invalid record ID');
    }

    if (
      ![
        DataStatus.VERIFIED,
        DataStatus.DISPUTED,
        DataStatus.REJECTED,
      ].includes(status)
    ) {
      throw new BadRequestException(
        'Review decision must be VERIFIED, DISPUTED, or REJECTED',
      );
    }
  }
}
