import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { VillageFacade } from '../../village/facades/village.facade';
import { uniqueViolation } from '../../common/errors/db-errors';
import { PutVillageLocationDto } from '../dto/put-village-location.dto';
import { VillageLocation } from '../entities/village-location.entity';
import { VillageLocationMapper } from '../mappers/village-location.mapper';
import { GeographyPolicy } from '../policies/geography.policy';

const ENTITY_TYPE = 'VillageLocation';
const CONTENT_FIELDS = [
  'latitude',
  'longitude',
  'description',
  'elevationM',
  'areaKm2',
] as const;

@Injectable()
export class VillageLocationService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(VillageLocation)
    private readonly repository: Repository<VillageLocation>,
    private readonly auditService: AuditService,
    private readonly villageFacade: VillageFacade,
  ) {}

  async get(villageId: number) {
    await this.villageFacade.assertExists(villageId);

    const location = await this.repository.findOne({
      where: { villageId: String(villageId) },
    });
    if (!location) {
      throw new ResourceNotFoundException('Village location not found');
    }

    return VillageLocationMapper.toResponse(location);
  }

  // Creates the location when none exists (no version), otherwise replaces it
  // (version required). Full replacement: omitted fields become null.
  async put(villageId: number, dto: PutVillageLocationDto, actorId: string) {
    await this.villageFacade.assertExists(villageId);

    const next = {
      latitude: dto.latitude ?? null,
      longitude: dto.longitude ?? null,
      description: dto.description ?? null,
      elevationM: dto.elevationM ?? null,
      areaKm2: dto.areaKm2 ?? null,
    };
    GeographyPolicy.assertCoordinatePair(next.latitude, next.longitude);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(VillageLocation);
        const current = await repo.findOne({
          where: { villageId: String(villageId) },
          lock: { mode: 'pessimistic_write' },
        });

        if (!current) {
          GeographyPolicy.assertCanCreate(dto.version);

          // save() can update a row created after our lookup. Insert only:
          // a competing creator must fail with a primary-key conflict.
          await repo.insert({
            villageId: String(villageId),
            ...next,
            geocodeProvider: null,
            geocodedAt: null,
            updatedBy: actorId,
          });
          const saved = await repo.findOneByOrFail({ villageId: String(villageId) });
          await this.audit(manager, actorId, villageId, AuditAction.CREATE, null, saved);

          return { created: true, location: VillageLocationMapper.toResponse(saved) };
        }

        GeographyPolicy.assertVersionForUpdate(current.version, dto.version);

        // A no-op changes nothing: no version, editor, timestamp or audit row.
        if (GeographyPolicy.isUnchanged(current, next, [...CONTENT_FIELDS])) {
          return { created: false, location: VillageLocationMapper.toResponse(current) };
        }

        // Manually changed coordinates no longer come from the geocoder.
        const coordinatesChanged = !GeographyPolicy.isUnchanged(current, next, [
          'latitude',
          'longitude',
        ]);

        const result = await repo.update(
          { villageId: String(villageId), version: dto.version },
          {
            ...next,
            ...(coordinatesChanged && { geocodeProvider: null, geocodedAt: null }),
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

        return { created: false, location: VillageLocationMapper.toResponse(updated) };
      });
    } catch (error) {
      // Two first PUTs racing: the loser hits the primary key.
      if (uniqueViolation(error)) {
        throw new ConflictException(
          'Village location was created concurrently; reload and retry',
        );
      }
      throw error;
    }
  }

  private audit(
    manager: EntityManager,
    actorId: string,
    villageId: number,
    action: AuditAction,
    before: VillageLocation | null,
    after: VillageLocation | null,
  ) {
    return this.auditService.record(manager, {
      userId: String(actorId),
      entityType: ENTITY_TYPE,
      entityId: String(villageId),
      action,
      oldValue: before && Object.fromEntries(Object.entries(VillageLocationMapper.toResponse(before))),
      newValue: after && Object.fromEntries(Object.entries(VillageLocationMapper.toResponse(after))),
      requestId: requestContext.getStore()?.requestId ?? null,
    });
  }
}
