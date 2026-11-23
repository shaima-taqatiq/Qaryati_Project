import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { AuditAction } from '../../audit/entities/audit-log.entity';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { PageResponse } from '../../common/dto/page-response.dto';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { SourceFacade } from '../../source/facades/source.facade';
import { VillageFacade } from '../../village/facades/village.facade';
import { CreatePopulationDto } from '../dto/create-population.dto';
import { UpdatePopulationDto } from '../dto/update-population.dto';
import { PopulationRecord } from '../entities/population-record.entity';
import { PopulationRecordMapper } from '../mappers/population-record.mapper';
import { PopulationPolicy } from '../policies/population.policy';
import { PopulationGroupService } from './population-group.service';

@Injectable()
export class PopulationService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(PopulationRecord)
    private readonly repository: Repository<PopulationRecord>,
    private readonly groups: PopulationGroupService,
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

      const group = await this.groups.openForYear(
        manager,
        villageId,
        dto.referenceYear,
      );
      const active = PopulationGroupService.active(group);
      PopulationPolicy.assertNoDuplicate(
        { sourceId: String(dto.sourceId) },
        active,
      );

      const candidate = repo.create({
        villageId: String(villageId),
        populationValue: dto.populationValue,
        referenceYear: dto.referenceYear,
        referenceDate: dto.referenceDate ?? null,
        sourceId: String(dto.sourceId),
        note: dto.note ?? null,
        dataStatus: DataStatus.PENDING,
        createdBy: actorId,
        updatedBy: null,
        verifiedBy: null,
        verifiedAt: null,
        reviewedBy: null,
        reviewedAt: null,
        reviewReason: null,
      });

      const derived = PopulationPolicy.deriveStatuses([...active, candidate]);
      candidate.dataStatus =
        derived.find((d) => d.record === candidate)?.status ??
        DataStatus.PENDING;

      const saved = await repo.save(candidate);

      await this.groups.audit(
        manager,
        actorId,
        saved.id,
        AuditAction.CREATE,
        null,
        saved,
        { operation: 'CREATE' },
      );
      await this.groups.applyStatuses(
        manager,
        actorId,
        PopulationGroupService.changes(derived, candidate),
        { entityId: saved.id, operation: 'CREATE' },
      );

      return PopulationRecordMapper.toResponse(saved);
    });
  }

  // sourceId and referenceYear are immutable, so an update never leaves the
  // (village, year) group it locked.
  async update(
    villageId: number,
    id: number,
    dto: UpdatePopulationDto,
    actorId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PopulationRecord);
      const { target, group } = await this.groups.openForRecord(
        manager,
        villageId,
        id,
      );

      PopulationPolicy.assertEditable(target);
      PopulationPolicy.assertVersionMatches(target.version, dto.version);

      const next = {
        populationValue: dto.populationValue ?? target.populationValue,
        referenceDate:
          dto.referenceDate !== undefined
            ? dto.referenceDate
            : target.referenceDate,
        note: dto.note !== undefined ? dto.note : target.note,
      };
      PopulationPolicy.assertReferenceDateMatchesYear(
        next.referenceDate,
        target.referenceYear,
      );

      // A no-op changes nothing: no version, timestamps, editor or audit row.
      if (
        next.populationValue === target.populationValue &&
        (next.referenceDate ?? null) === (target.referenceDate ?? null) &&
        (next.note ?? null) === (target.note ?? null)
      ) {
        return PopulationRecordMapper.toResponse(target);
      }

      const edited = Object.assign(new PopulationRecord(), target, next);
      const derived = PopulationPolicy.deriveStatuses(
        PopulationGroupService.active(group).map((r) =>
          String(r.id) === String(id) ? edited : r,
        ),
      );
      const status =
        derived.find((d) => d.record === edited)?.status ?? target.dataStatus;

      const result = await repo.update(
        { id, villageId: String(villageId), version: dto.version },
        {
          ...next,
          dataStatus: status,
          updatedBy: actorId,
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
        { operation: 'EDIT' },
      );
      await this.groups.applyStatuses(
        manager,
        actorId,
        PopulationGroupService.changes(derived, edited),
        { entityId: id, operation: 'EDIT' },
      );

      return PopulationRecordMapper.toResponse(updated);
    });
  }

  async delete(
    villageId: number,
    id: number,
    version: number,
    actorId: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { target, group } = await this.groups.openForRecord(
        manager,
        villageId,
        id,
      );
      PopulationPolicy.assertDeletable(target);
      PopulationPolicy.assertVersionMatches(target.version, version);

      await manager
        .getRepository(PopulationRecord)
        .delete({ id, villageId: String(villageId) });

      await this.groups.audit(
        manager,
        actorId,
        id,
        AuditAction.DELETE,
        target,
        null,
      );

      // The deleted record may have been the only conflicting claim.
      const remaining = PopulationGroupService.active(group).filter(
        (r) => String(r.id) !== String(id),
      );
      await this.groups.applyStatuses(
        manager,
        actorId,
        PopulationGroupService.changes(
          PopulationPolicy.deriveStatuses(remaining),
          target,
        ),
        { entityId: id, operation: 'DELETE' },
      );
    });
  }

  private async assertSourceExists(sourceId: number): Promise<void> {
    if (!(await this.sourceFacade.exists(sourceId))) {
      throw new BusinessRuleViolationException('Source does not exist');
    }
  }
}
