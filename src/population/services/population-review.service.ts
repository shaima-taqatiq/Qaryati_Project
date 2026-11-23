import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AuditAction } from '../../audit/entities/audit-log.entity';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { ReopenPopulationDto } from '../dto/reopen-population.dto';
import { UpdatePopulationStatusDto } from '../dto/update-population-status.dto';
import { PopulationRecord } from '../entities/population-record.entity';
import { PopulationRecordMapper } from '../mappers/population-record.mapper';
import { PopulationPolicy } from '../policies/population.policy';
import { PopulationGroupService } from './population-group.service';

// Verify, reject and reopen. They follow the same lock protocol as the CRUD
// operations (see PopulationGroupService) and never change updated_by.
//
// Error precedence, as for PUT: unknown record (404), transition not allowed
// (422), stale version (409), reviewer not independent (422), another
// VERIFIED record (409).
@Injectable()
export class PopulationReviewService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly groups: PopulationGroupService,
  ) {}

  async changeStatus(
    villageId: number,
    id: number,
    dto: UpdatePopulationStatusDto,
    reviewerId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PopulationRecord);
      const { target, group } = await this.groups.openForRecord(
        manager,
        villageId,
        id,
      );

      PopulationPolicy.assertReviewable(target);
      PopulationPolicy.assertVersionMatches(target.version, dto.version);
      PopulationPolicy.assertIndependentReviewer(target, reviewerId);

      const verifying = dto.status === DataStatus.VERIFIED;
      if (verifying) {
        PopulationPolicy.assertNoOtherVerified(target, group);
      }

      const reason = dto.reason?.trim() || null;
      const result = await repo.update(
        { id, villageId: String(villageId), version: dto.version },
        {
          dataStatus: dto.status,
          // verified_* describe an active approval only
          verifiedBy: verifying ? reviewerId : null,
          verifiedAt: verifying ? () => 'now()' : null,
          reviewedBy: reviewerId,
          reviewedAt: () => 'now()',
          reviewReason: reason,
          version: () => '"version" + 1',
          updatedAt: () => 'now()',
        },
      );
      if (result.affected !== 1) {
        throw new ConflictException(
          'Population record was modified; reload and retry',
        );
      }

      const updated = await this.groups.reload(manager, villageId, id);
      await this.groups.audit(
        manager,
        reviewerId,
        id,
        verifying ? AuditAction.VERIFY : AuditAction.REJECT,
        target,
        updated,
        { operation: verifying ? 'VERIFY' : 'REJECT', reason },
      );

      // Siblings are only recalculated, never reviewed: after a VERIFY the
      // competing claims stay DISPUTED; after a REJECT the ones that no longer
      // conflict with anything return to PENDING.
      const active = PopulationGroupService.active(group).filter(
        (r) => String(r.id) !== String(id),
      );
      const derived = PopulationPolicy.deriveStatuses(
        verifying ? [...active, updated] : active,
      );
      await this.groups.applyStatuses(
        manager,
        reviewerId,
        PopulationGroupService.changes(derived, updated),
        {
          entityId: id,
          operation: verifying ? 'VERIFY' : 'REJECT',
        },
      );

      return PopulationRecordMapper.toResponse(updated);
    });
  }

  // Withdraws an approval. The last completed review (reviewed_*,
  // review_reason) stays on the row; only verified_* are cleared. The
  // reopening actor, reason and time are recorded in the audit log.
  async reopen(
    villageId: number,
    id: number,
    dto: ReopenPopulationDto,
    actorId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PopulationRecord);
      const { target, group } = await this.groups.openForRecord(
        manager,
        villageId,
        id,
      );

      PopulationPolicy.assertReopenable(target);
      PopulationPolicy.assertVersionMatches(target.version, dto.version);

      // DISPUTED when active conflicting values exist, otherwise PENDING.
      const reopened = Object.assign(new PopulationRecord(), target, {
        dataStatus: DataStatus.PENDING,
      });
      const derived = PopulationPolicy.deriveStatuses(
        PopulationGroupService.active(group).map((r) =>
          String(r.id) === String(id) ? reopened : r,
        ),
      );
      const status =
        derived.find((d) => d.record === reopened)?.status ??
        DataStatus.PENDING;

      const reason = dto.reason.trim();
      const result = await repo.update(
        { id, villageId: String(villageId), version: dto.version },
        {
          dataStatus: status,
          verifiedBy: null,
          verifiedAt: null,
          version: () => '"version" + 1',
          updatedAt: () => 'now()',
        },
      );
      if (result.affected !== 1) {
        throw new ConflictException(
          'Population record was modified; reload and retry',
        );
      }

      const updated = await this.groups.reload(manager, villageId, id);
      await this.groups.audit(
        manager,
        actorId,
        id,
        AuditAction.UPDATE,
        target,
        updated,
        {
          operation: 'REOPEN',
          reason,
          reopenedBy: String(actorId),
          reopenedAt: new Date(updated.updatedAt).toISOString(),
        },
      );
      await this.groups.applyStatuses(
        manager,
        actorId,
        PopulationGroupService.changes(derived, reopened),
        { entityId: id, operation: 'REOPEN' },
      );

      return PopulationRecordMapper.toResponse(updated);
    });
  }
}
