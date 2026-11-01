import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { PageResponse } from '../../common/dto/page-response.dto';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { VillageFacade } from '../../village/facades/village.facade';
import { uniqueViolation } from '../../common/errors/db-errors';
import {
  CreateNearbyPlaceDto,
  UpdateNearbyPlaceDto,
} from '../dto/nearby-place.dto';
import { NearbyPlaceResponseDto } from '../dto/geography-response.dto';
import { NearbyPlace } from '../entities/nearby-place.entity';
import { NearbyPlaceMapper } from '../mappers/nearby-place.mapper';
import { GeographyPolicy } from '../policies/geography.policy';

const ENTITY_TYPE = 'NearbyPlace';
const CONTENT_FIELDS = [
  'name',
  'placeType',
  'nearbyVillageId',
  'distanceKm',
  'direction',
] as const;

// Constraint name (see V4 migration) -> message.
const DUPLICATE_MESSAGES: Record<string, string> = {
  ux_nearby_place_village_nearby:
    'This village is already listed as a nearby place',
  ux_nearby_place_village_name_type:
    'A nearby place with this name and type already exists for this village',
};

@Injectable()
export class NearbyPlaceService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(NearbyPlace)
    private readonly repository: Repository<NearbyPlace>,
    private readonly auditService: AuditService,
    private readonly villageFacade: VillageFacade,
  ) {}

  async findAll(
    villageId: number,
    query: PageQueryDto,
  ): Promise<PageResponse<NearbyPlaceResponseDto>> {
    await this.villageFacade.assertExists(villageId);

    const page = query.page ?? 1;
    const size = query.size ?? 20;

    const [entities, totalElements] = await this.repository
      .createQueryBuilder('p')
      .where('p.villageId = :villageId', { villageId: String(villageId) })
      .orderBy('p.distanceKm', 'ASC', 'NULLS LAST')
      .addOrderBy('p.name', 'ASC')
      .addOrderBy('p.id', 'ASC')
      .skip((page - 1) * size)
      .take(size)
      .getManyAndCount();

    return {
      content: entities.map((e) => NearbyPlaceMapper.toResponse(e)),
      page,
      size,
      totalElements,
      totalPages: Math.ceil(totalElements / size),
    };
  }

  async findOne(villageId: number, id: number) {
    await this.villageFacade.assertExists(villageId);

    const place = await this.repository.findOne({
      where: { id, villageId: String(villageId) },
    });
    if (!place) {
      throw new ResourceNotFoundException('Nearby place not found');
    }

    return NearbyPlaceMapper.toResponse(place);
  }

  async create(villageId: number, dto: CreateNearbyPlaceDto, actorId: string) {
    await this.villageFacade.assertExists(villageId);
    await this.assertValidLink(villageId, dto);

    return this.writing(() =>
      this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(NearbyPlace);
        const saved = await repo.save(
          repo.create({ villageId: String(villageId), ...this.content(dto) }),
        );
        await this.audit(manager, actorId, saved.id, AuditAction.CREATE, null, saved);

        return NearbyPlaceMapper.toResponse(saved);
      }),
    );
  }

  // Full replacement of the editable fields; the version is required.
  async replace(
    villageId: number,
    id: number,
    dto: UpdateNearbyPlaceDto,
    actorId: string,
  ) {
    await this.villageFacade.assertExists(villageId);
    await this.assertValidLink(villageId, dto);

    return this.writing(() =>
      this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(NearbyPlace);
        const current = await this.lockOwned(manager, villageId, id);

        GeographyPolicy.assertVersionMatches(current.version, dto.version);

        const next = this.content(dto);
        // A no-op changes nothing: no version, timestamp or audit row.
        if (GeographyPolicy.isUnchanged(current, next, [...CONTENT_FIELDS])) {
          return NearbyPlaceMapper.toResponse(current);
        }

        const result = await repo.update(
          { id, villageId: String(villageId), version: dto.version },
          {
            ...next,
            version: () => '"version" + 1',
            updatedAt: () => 'now()',
          },
        );
        if (result.affected !== 1) {
          throw new ConflictException('Record was modified; reload and retry');
        }

        const updated = await repo.findOneByOrFail({ id });
        await this.audit(manager, actorId, id, AuditAction.UPDATE, current, updated);

        return NearbyPlaceMapper.toResponse(updated);
      }),
    );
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
      GeographyPolicy.assertVersionMatches(current.version, version);

      await manager.getRepository(NearbyPlace).delete({ id });
      await this.audit(manager, actorId, id, AuditAction.DELETE, current, null);
    });
  }

  private content(dto: CreateNearbyPlaceDto) {
    return {
      name: dto.name,
      placeType: dto.placeType,
      nearbyVillageId:
        dto.nearbyVillageId == null ? null : String(dto.nearbyVillageId),
      distanceKm: dto.distanceKm ?? null,
      direction: dto.direction ?? null,
    };
  }

  private async assertValidLink(villageId: number, dto: CreateNearbyPlaceDto) {
    GeographyPolicy.assertNotSelf(villageId, dto.nearbyVillageId);
    GeographyPolicy.assertVillageLink(dto.placeType, dto.nearbyVillageId);

    if (
      dto.nearbyVillageId != null &&
      !(await this.villageFacade.exists(dto.nearbyVillageId))
    ) {
      throw new BusinessRuleViolationException('Nearby village does not exist');
    }
  }

  private async lockOwned(manager: EntityManager, villageId: number, id: number) {
    const place = await manager.getRepository(NearbyPlace).findOne({
      where: { id, villageId: String(villageId) },
      lock: { mode: 'pessimistic_write' },
    });
    if (!place) {
      throw new ResourceNotFoundException('Nearby place not found');
    }
    return place;
  }

  // Duplicates are rejected by the unique indexes, so a concurrent writer
  // cannot slip past; only the message is chosen here.
  private async writing<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const violation = uniqueViolation(error);
      if (violation) {
        throw new ConflictException(
          DUPLICATE_MESSAGES[violation.constraint ?? ''] ??
            'A conflicting nearby place already exists',
        );
      }
      throw error;
    }
  }

  private audit(
    manager: EntityManager,
    actorId: string,
    id: number,
    action: AuditAction,
    before: NearbyPlace | null,
    after: NearbyPlace | null,
  ) {
    return this.auditService.record(manager, {
      userId: String(actorId),
      entityType: ENTITY_TYPE,
      entityId: String(id),
      action,
      oldValue: before && Object.fromEntries(Object.entries(NearbyPlaceMapper.toResponse(before))),
      newValue: after && Object.fromEntries(Object.entries(NearbyPlaceMapper.toResponse(after))),
      requestId: requestContext.getStore()?.requestId ?? null,
    });
  }
}
