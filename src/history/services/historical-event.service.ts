import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { PageResponse } from '../../common/dto/page-response.dto';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { SourceFacade } from '../../source/facades/source.facade';
import { VillageFacade } from '../../village/facades/village.facade';
import {
  CreateHistoricalEventDto,
  HistoricalEventContentDto,
  HistoricalEventResponseDto,
  ListHistoricalEventsQueryDto,
  UpdateHistoricalEventDto,
  UpdateHistoryStatusDto,
} from '../dto/history.dto';
import { HistoricalEvent } from '../entities/historical-event.entity';
import { HistoryMapper, auditValue } from '../mappers/history.mapper';
import { HistoryPolicy } from '../policies/history.policy';

const ENTITY_TYPE = 'HistoricalEvent';
const CONTENT_FIELDS = ['title', 'description', 'yearFrom', 'yearTo'] as const;

// The timeline page and its total in one statement. The count subquery
// always yields one row, so the total survives a page past the end (the
// LATERAL page then contributes a single all-NULL row, filtered out above).
// Values are bound as $1..$3, never interpolated.
export const TIMELINE_SQL = `
  SELECT t.total, e.id, e.village_id, e.year_from, e.year_to, e.title,
         e.description, e.source_id, e.data_status, e.created_by, e.created_at,
         e.updated_at, e.updated_by, e.verified_by, e.verified_at, e.version
    FROM (SELECT count(*) AS total FROM historical_event WHERE village_id = $1) t
    LEFT JOIN LATERAL (
      SELECT * FROM historical_event
       WHERE village_id = $1
       ORDER BY year_from ASC NULLS LAST, year_to ASC NULLS LAST, id ASC
       LIMIT $2 OFFSET $3
    ) e ON true`;

type TimelineRow = {
  total: number | string;
  id: number | null;
  village_id: number | string;
  year_from: number | null;
  year_to: number | null;
  title: string;
  description: string | null;
  source_id: number | string;
  data_status: DataStatus;
  created_by: number | string | null;
  updated_by: number | string | null;
  created_at: Date;
  updated_at: Date;
  verified_by: number | string | null;
  verified_at: Date | null;
  version: number | string;
};

const toEvent = (row: TimelineRow): HistoricalEvent =>
  Object.assign(new HistoricalEvent(), {
    id: Number(row.id),
    villageId: String(row.village_id),
    yearFrom: row.year_from,
    yearTo: row.year_to,
    title: row.title,
    description: row.description,
    sourceId: String(row.source_id),
    dataStatus: row.data_status,
    createdBy: row.created_by == null ? null : String(row.created_by),
    updatedBy: row.updated_by == null ? null : String(row.updated_by),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    verifiedBy: row.verified_by == null ? null : String(row.verified_by),
    verifiedAt: row.verified_at,
    version: Number(row.version),
  });

@Injectable()
export class HistoricalEventService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(HistoricalEvent)
    private readonly repository: Repository<HistoricalEvent>,
    private readonly auditService: AuditService,
    private readonly villageFacade: VillageFacade,
    private readonly sourceFacade: SourceFacade,
  ) {}

  // The timeline: dated events by start then end year, undated events last,
  // id as the tie-breaker so pages never overlap. Raw SQL (see
  // TIMELINE_SQL): one round trip returns the page and the exact total.
  async findAll(
    villageId: number,
    query: ListHistoricalEventsQueryDto,
  ): Promise<PageResponse<HistoricalEventResponseDto>> {
    await this.villageFacade.assertExists(villageId);

    const page = query.page ?? 1;
    const size = query.size ?? 20;

    const rows: TimelineRow[] = await this.repository.query(TIMELINE_SQL, [
      String(villageId),
      size,
      (page - 1) * size,
    ]);
    const totalElements = Number(rows[0]?.total ?? 0);

    return {
      content: rows
        .filter((row) => row.id !== null)
        .map((row) => HistoryMapper.toEventResponse(toEvent(row))),
      page,
      size,
      totalElements,
      totalPages: Math.ceil(totalElements / size),
    };
  }

  async findOne(villageId: number, id: number) {
    await this.villageFacade.assertExists(villageId);

    const event = await this.repository.findOne({
      where: { id, villageId: String(villageId) },
    });
    if (!event) {
      throw new ResourceNotFoundException('Historical event not found');
    }

    return HistoryMapper.toEventResponse(event);
  }

  async create(villageId: number, dto: CreateHistoricalEventDto, actorId: string) {
    await this.assertValid(villageId, dto);
    if (!(await this.sourceFacade.exists(dto.sourceId))) {
      throw new BusinessRuleViolationException('Source does not exist');
    }

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HistoricalEvent);
      const saved = await repo.save(
        repo.create({
          villageId: String(villageId),
          ...this.content(dto),
          sourceId: String(dto.sourceId),
          dataStatus: DataStatus.PENDING,
          createdBy: actorId,
          updatedBy: null,
          verifiedBy: null,
          verifiedAt: null,
        }),
      );
      await this.audit(manager, actorId, saved.id, AuditAction.CREATE, null, saved);

      return HistoryMapper.toEventResponse(saved);
    });
  }

  // Full replacement of the editable fields; the version is required.
  async replace(
    villageId: number,
    id: number,
    dto: UpdateHistoricalEventDto,
    actorId: string,
  ) {
    await this.assertValid(villageId, dto);

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HistoricalEvent);
      const current = await this.lockOwned(manager, villageId, id);

      HistoryPolicy.assertEditable(current.dataStatus);
      HistoryPolicy.assertVersionMatches(current.version, dto.version);

      const next = this.content(dto);
      // A no-op changes nothing: no version, status, timestamp or audit row.
      if (HistoryPolicy.isUnchanged(current, next, [...CONTENT_FIELDS])) {
        return HistoryMapper.toEventResponse(current);
      }

      const result = await repo.update(
        { id, villageId: String(villageId), version: dto.version },
        {
          ...next,
          ...HistoryPolicy.statusAfterEdit(current.dataStatus),
          updatedBy: actorId,
          version: () => '"version" + 1',
          updatedAt: () => 'now()',
        },
      );
      if (result.affected !== 1) {
        throw new ConflictException('Record was modified; reload and retry');
      }

      const updated = await repo.findOneByOrFail({ id });
      await this.audit(manager, actorId, id, AuditAction.UPDATE, current, updated);

      return HistoryMapper.toEventResponse(updated);
    });
  }

  // Review decision (ADR 007): only PENDING/DISPUTED events, by someone
  // other than their creator and latest editor, with the current version.
  async changeStatus(
    villageId: number,
    id: number,
    dto: UpdateHistoryStatusDto,
    reviewerId: string,
  ) {
    await this.villageFacade.assertExists(villageId);

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HistoricalEvent);
      const current = await this.lockOwned(manager, villageId, id);

      HistoryPolicy.assertReviewable(current.dataStatus);
      HistoryPolicy.assertVersionMatches(current.version, dto.version);
      HistoryPolicy.assertIndependentReviewer(
        current.createdBy,
        current.updatedBy,
        reviewerId,
      );

      const verifying = dto.status === DataStatus.VERIFIED;
      const result = await repo.update(
        { id, villageId: String(villageId), version: dto.version },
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

      const updated = await repo.findOneByOrFail({ id });
      await this.audit(
        manager,
        reviewerId,
        id,
        verifying ? AuditAction.VERIFY : AuditAction.REJECT,
        current,
        updated,
        { operation: dto.status, reason: dto.reason ?? null },
      );

      return HistoryMapper.toEventResponse(updated);
    });
  }

  async delete(
    villageId: number,
    id: number,
    version: number,
    actorId: string,
  ): Promise<void> {
    await this.villageFacade.assertExists(villageId);

    await this.dataSource.transaction(async (manager) => {
      const current = await this.lockOwned(manager, villageId, id);
      HistoryPolicy.assertVersionMatches(current.version, version);

      await manager.getRepository(HistoricalEvent).delete({ id });
      await this.audit(manager, actorId, id, AuditAction.DELETE, current, null);
    });
  }

  private content(dto: HistoricalEventContentDto) {
    return {
      title: dto.title,
      description: dto.description ?? null,
      yearFrom: dto.yearFrom ?? null,
      yearTo: dto.yearTo ?? null,
    };
  }

  private async assertValid(villageId: number, dto: HistoricalEventContentDto) {
    HistoryPolicy.assertYears(dto.yearFrom, dto.yearTo);
    await this.villageFacade.assertExists(villageId);
  }

  private async lockOwned(manager: EntityManager, villageId: number, id: number) {
    const event = await manager.getRepository(HistoricalEvent).findOne({
      where: { id, villageId: String(villageId) },
      lock: { mode: 'pessimistic_write' },
    });
    if (!event) {
      throw new ResourceNotFoundException('Historical event not found');
    }
    return event;
  }

  private audit(
    manager: EntityManager,
    actorId: string,
    id: number,
    action: AuditAction,
    before: HistoricalEvent | null,
    after: HistoricalEvent | null,
    meta?: { operation: string; reason: string | null },
  ) {
    return this.auditService.record(manager, {
      userId: String(actorId),
      entityType: ENTITY_TYPE,
      entityId: String(id),
      action,
      oldValue: before && auditValue(HistoryMapper.toEventResponse(before)),
      newValue: after && {
        ...auditValue(HistoryMapper.toEventResponse(after)),
        ...(meta && { _meta: meta }),
      },
      requestId: requestContext.getStore()?.requestId ?? null,
    });
  }
}
