import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not, Repository } from 'typeorm';

import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { PageResponse } from '../../common/dto/page-response.dto';
import { requestContext } from '../../common/context/request-context';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { SourceFacade } from '../../source/facades/source.facade';
import { VillageFacade } from '../../village/facades/village.facade';
import { CreatePopulationDto } from '../dto/create-population.dto';
import { UpdatePopulationDto } from '../dto/update-population.dto';
import { PopulationRecord } from '../entities/population-record.entity';
import { PopulationRecordMapper } from '../mappers/population-record.mapper';
import { PopulationPolicy } from '../policies/population.policy';

const ENTITY_TYPE = 'PopulationRecord';

@Injectable()
export class PopulationService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(PopulationRecord)
    private readonly repository: Repository<PopulationRecord>,
    private readonly auditService: AuditService,
    private readonly sourceFacade: SourceFacade,
    private readonly villageFacade: VillageFacade,
  ) {}

  async findAll(
    villageId: number,
    query: PageQueryDto,
    dataStatus?: DataStatus,
  ): Promise<
    PageResponse<ReturnType<typeof PopulationRecordMapper.toResponse>>
  > {
    await this.villageFacade.assertExists(villageId);

    const page = query.page ?? 1;
    const size = query.size ?? 20;

    const qb = this.repository
      .createQueryBuilder('p')
      .where('p.villageId = :villageId', { villageId: String(villageId) });

    if (dataStatus) {
      qb.andWhere('p.dataStatus = :dataStatus', { dataStatus });
    }

    const [entities, totalElements] = await qb
      .orderBy('p.referenceYear', 'DESC')
      .addOrderBy('p.id', 'ASC')
      .skip((page - 1) * size)
      .take(size)
      .getManyAndCount();

    return {
      content: entities.map((e) => PopulationRecordMapper.toResponse(e)),
      page,
      size,
      totalElements,
      totalPages: Math.ceil(totalElements / size),
    };
  }

  async create(villageId: number, dto: CreatePopulationDto, actorId: string) {
    PopulationPolicy.assertSourceProvided(dto.sourceId);
    PopulationPolicy.assertYearInRange(dto.referenceYear);
    PopulationPolicy.assertReferenceDateMatchesYear(
      dto.referenceDate,
      dto.referenceYear,
    );
    await this.villageFacade.assertExists(villageId);
    await this.assertSourceExists(dto.sourceId);

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PopulationRecord);
      const candidate = {
        sourceId: String(dto.sourceId),
        populationValue: dto.populationValue,
      };

      const siblings = await this.loadSiblings(
        manager,
        villageId,
        dto.referenceYear,
      );
      PopulationPolicy.assertNoDuplicate(candidate, siblings);
      const conflicting = PopulationPolicy.findConflicting(candidate, siblings);

      const saved = await repo.save(
        repo.create({
          villageId: String(villageId),
          populationValue: dto.populationValue,
          referenceYear: dto.referenceYear,
          referenceDate: dto.referenceDate ?? null,
          sourceId: String(dto.sourceId),
          note: dto.note ?? null,
          dataStatus: conflicting.length
            ? DataStatus.DISPUTED
            : DataStatus.PENDING,
          createdBy: actorId,
          verifiedBy: null,
          verifiedAt: null,
        }),
      );

      await this.markDisputed(
        manager,
        PopulationPolicy.findToDispute(conflicting),
        actorId,
      );
      await this.audit(
        manager,
        actorId,
        saved.id,
        AuditAction.CREATE,
        null,
        saved,
      );

      return PopulationRecordMapper.toResponse(saved);
    });
  }

  async update(
    villageId: number,
    id: number,
    dto: UpdatePopulationDto,
    actorId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PopulationRecord);
      const current = await this.findOwned(manager, villageId, id);

      PopulationPolicy.assertEditable(current);
      PopulationPolicy.assertVersionMatches(current.version, dto.version);

      const sourceId =
        dto.sourceId !== undefined ? dto.sourceId : current.sourceId;
      PopulationPolicy.assertSourceProvided(sourceId);

      const next = {
        populationValue: dto.populationValue ?? current.populationValue,
        referenceYear: dto.referenceYear ?? current.referenceYear,
        referenceDate:
          dto.referenceDate !== undefined
            ? dto.referenceDate
            : current.referenceDate,
        sourceId: String(sourceId),
        note: dto.note !== undefined ? dto.note : current.note,
      };

      PopulationPolicy.assertYearInRange(next.referenceYear);
      PopulationPolicy.assertReferenceDateMatchesYear(
        next.referenceDate,
        next.referenceYear,
      );
      if (next.sourceId !== String(current.sourceId)) {
        await this.assertSourceExists(Number(next.sourceId));
      }

      // Rejected records sit outside the unique indexes and the dispute logic.
      let conflicting: PopulationRecord[] = [];
      if (current.dataStatus !== DataStatus.REJECTED) {
        const siblings = await this.loadSiblings(
          manager,
          villageId,
          next.referenceYear,
          current.id,
        );
        PopulationPolicy.assertNoDuplicate(next, siblings);
        conflicting = PopulationPolicy.findConflicting(next, siblings);
      }

      const result = await repo.update(
        { id, villageId: String(villageId), version: dto.version },
        {
          ...next,
          ...(conflicting.length && { dataStatus: DataStatus.DISPUTED }),
          version: () => '"version" + 1',
          updatedAt: () => 'now()',
        },
      );

      if (result.affected !== 1) {
        throw new ConflictException(
          'Population record was modified; reload and retry',
        );
      }

      await this.markDisputed(
        manager,
        PopulationPolicy.findToDispute(conflicting),
        actorId,
      );

      const updated = await this.findOwned(manager, villageId, id);
      await this.audit(
        manager,
        actorId,
        id,
        AuditAction.UPDATE,
        current,
        updated,
      );

      return PopulationRecordMapper.toResponse(updated);
    });
  }

  async delete(villageId: number, id: number, actorId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const current = await this.findOwned(manager, villageId, id);
      PopulationPolicy.assertDeletable(current);

      await manager
        .getRepository(PopulationRecord)
        .delete({ id, villageId: String(villageId) });

      await this.audit(manager, actorId, id, AuditAction.DELETE, current, null);
    });
  }

  private async findOwned(
    manager: EntityManager,
    villageId: number,
    id: number,
  ): Promise<PopulationRecord> {
    const record = await manager.getRepository(PopulationRecord).findOne({
      where: { id, villageId: String(villageId) },
    });

    if (!record) {
      throw new ResourceNotFoundException('Population record not found');
    }

    return record;
  }

  private async assertSourceExists(sourceId: number): Promise<void> {
    if (!(await this.sourceFacade.exists(sourceId))) {
      throw new BusinessRuleViolationException('Source does not exist');
    }
  }

  // Same village + year, not rejected. The advisory lock is held until the
  // transaction ends, so concurrent writers for the same village + year
  // serialize before running the duplicate/dispute checks.
  private async loadSiblings(
    manager: EntityManager,
    villageId: number,
    year: number,
    excludeId?: number,
  ): Promise<PopulationRecord[]> {
    await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [
      villageId,
      year,
    ]);

    const rows = await manager.getRepository(PopulationRecord).find({
      where: {
        villageId: String(villageId),
        referenceYear: year,
        dataStatus: Not(DataStatus.REJECTED),
      },
      lock: { mode: 'pessimistic_write' },
    });

    return rows.filter((r) => excludeId === undefined || r.id !== excludeId);
  }

  private async markDisputed(
    manager: EntityManager,
    records: PopulationRecord[],
    actorId: string,
  ): Promise<void> {
    if (!records.length) {
      return;
    }

    await manager.getRepository(PopulationRecord).update(
      records.map((r) => r.id),
      {
        dataStatus: DataStatus.DISPUTED,
        // A prior verification no longer holds once the value is disputed.
        verifiedBy: null,
        verifiedAt: null,
        version: () => '"version" + 1',
        updatedAt: () => 'now()',
      },
    );

    for (const record of records) {
      await this.audit(
        manager,
        actorId,
        record.id,
        AuditAction.UPDATE,
        record,
        Object.assign(new PopulationRecord(), record, {
          dataStatus: DataStatus.DISPUTED,
        }),
      );
    }
  }

  private audit(
    manager: EntityManager,
    actorId: string,
    entityId: number,
    action: AuditAction,
    before: PopulationRecord | null,
    after: PopulationRecord | null,
  ) {
    return this.auditService.record(manager, {
      userId: String(actorId),
      entityType: ENTITY_TYPE,
      entityId: String(entityId),
      action,
      oldValue: before && PopulationService.snapshot(before),
      newValue: after && PopulationService.snapshot(after),
      requestId: requestContext.getStore()?.requestId ?? null,
    });
  }

  private static snapshot(r: PopulationRecord): Record<string, unknown> {
    return {
      villageId: String(r.villageId),
      populationValue: r.populationValue,
      referenceYear: r.referenceYear,
      referenceDate: r.referenceDate,
      sourceId: String(r.sourceId),
      note: r.note,
      dataStatus: r.dataStatus,
      version: Number(r.version),
    };
  }
}
