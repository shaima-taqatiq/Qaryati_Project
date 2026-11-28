import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { uniqueViolation } from '../../common/errors/db-errors';
import { SourceFacade } from '../../source/facades/source.facade';
import { VillageFacade } from '../../village/facades/village.facade';
import { PutHistoricalOverviewDto, UpdateHistoryStatusDto } from '../dto/history.dto';
import { HistoricalOverview } from '../entities/historical-overview.entity';
import { HistoryMapper, auditValue } from '../mappers/history.mapper';
import { HistoryPolicy } from '../policies/history.policy';

const ENTITY_TYPE = 'HistoricalOverview';
const CONTENT_FIELDS = ['overview', 'sourceId'] as const;

@Injectable()
export class HistoricalOverviewService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(HistoricalOverview)
    private readonly repository: Repository<HistoricalOverview>,
    private readonly auditService: AuditService,
    private readonly villageFacade: VillageFacade,
    private readonly sourceFacade: SourceFacade,
  ) {}

  async get(villageId: number) {
    await this.villageFacade.assertExists(villageId);

    const overview = await this.repository.findOne({
      where: { villageId: String(villageId) },
    });
    if (!overview) {
      throw new ResourceNotFoundException('Historical overview not found');
    }

    return HistoryMapper.toOverviewResponse(overview);
  }

  // Creates the overview when none exists (no version), otherwise replaces it
  // (version required).
  async put(villageId: number, dto: PutHistoricalOverviewDto, actorId: string) {
    await this.villageFacade.assertExists(villageId);
    if (!(await this.sourceFacade.exists(dto.sourceId))) {
      throw new BusinessRuleViolationException('Source does not exist');
    }

    const next = { overview: dto.overview, sourceId: String(dto.sourceId) };

    try {
      return await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(HistoricalOverview);
        const current = await repo.findOne({
          where: { villageId: String(villageId) },
          lock: { mode: 'pessimistic_write' },
        });

        if (!current) {
          HistoryPolicy.assertCanCreate(dto.version);

          // Insert only: a competing creator must fail on the primary key
          // instead of being overwritten by save().
          await repo.insert({
            villageId: String(villageId),
            ...next,
            dataStatus: DataStatus.PENDING,
            createdBy: actorId,
            updatedBy: null,
            verifiedBy: null,
            verifiedAt: null,
          });
          const saved = await repo.findOneByOrFail({ villageId: String(villageId) });
          await this.audit(manager, actorId, villageId, AuditAction.CREATE, null, saved);

          return { created: true, overview: HistoryMapper.toOverviewResponse(saved) };
        }

        HistoryPolicy.assertVersionForUpdate(current.version, dto.version);

        // A no-op changes nothing: no version, status, timestamp or audit row.
        if (HistoryPolicy.isUnchanged(current, next, [...CONTENT_FIELDS])) {
          return { created: false, overview: HistoryMapper.toOverviewResponse(current) };
        }

        const result = await repo.update(
          { villageId: String(villageId), version: dto.version },
          {
            ...next,
            ...HistoryPolicy.statusAfterEdit(current.dataStatus, true),
            updatedBy: actorId,
            version: () => '"version" + 1',
            updatedAt: () => 'now()',
          },
        );
        if (result.affected !== 1) {
          throw new ConflictException('Record was modified; reload and retry');
        }

        const updated = await repo.findOneByOrFail({ villageId: String(villageId) });
        await this.audit(manager, actorId, villageId, AuditAction.UPDATE, current, updated);

        return { created: false, overview: HistoryMapper.toOverviewResponse(updated) };
      });
    } catch (error) {
      // Two first PUTs racing: the loser hits the primary key.
      if (uniqueViolation(error)) {
        throw new ConflictException(
          'Historical overview was created concurrently; reload and retry',
        );
      }
      throw error;
    }
  }

  // Review decision (ADR 007): only PENDING/DISPUTED content, by someone
  // other than its creator and latest editor, with the current version.
  async changeStatus(
    villageId: number,
    dto: UpdateHistoryStatusDto,
    reviewerId: string,
  ) {
    await this.villageFacade.assertExists(villageId);

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HistoricalOverview);
      const current = await repo.findOne({
        where: { villageId: String(villageId) },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current) {
        throw new ResourceNotFoundException('Historical overview not found');
      }

      HistoryPolicy.assertReviewable(current.dataStatus, true);
      HistoryPolicy.assertVersionMatches(current.version, dto.version);
      HistoryPolicy.assertIndependentReviewer(
        current.createdBy,
        current.updatedBy,
        reviewerId,
      );

      const verifying = dto.status === DataStatus.VERIFIED;
      const result = await repo.update(
        { villageId: String(villageId), version: dto.version },
        {
          dataStatus: dto.status,
          verifiedBy: verifying ? reviewerId : null,
          verifiedAt: verifying ? () => 'now()' : null,
          version: () => '"version" + 1',
          updatedAt: () => 'now()',
        },
      );
      if (result.affected !== 1) {
        throw new ConflictException('Record was modified; reload and retry');
      }

      const updated = await repo.findOneByOrFail({ villageId: String(villageId) });
      await this.audit(
        manager,
        reviewerId,
        villageId,
        verifying ? AuditAction.VERIFY : AuditAction.REJECT,
        current,
        updated,
        { operation: dto.status, reason: dto.reason ?? null },
      );

      return HistoryMapper.toOverviewResponse(updated);
    });
  }

  private audit(
    manager: EntityManager,
    actorId: string,
    villageId: number,
    action: AuditAction,
    before: HistoricalOverview | null,
    after: HistoricalOverview | null,
    meta?: { operation: string; reason: string | null },
  ) {
    return this.auditService.record(manager, {
      userId: String(actorId),
      entityType: ENTITY_TYPE,
      entityId: String(villageId),
      action,
      oldValue: before && auditValue(HistoryMapper.toOverviewResponse(before)),
      newValue: after && {
        ...auditValue(HistoryMapper.toOverviewResponse(after)),
        ...(meta && { _meta: meta }),
      },
      requestId: requestContext.getStore()?.requestId ?? null,
    });
  }
}
