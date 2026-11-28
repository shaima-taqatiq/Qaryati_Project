import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { AuditService } from '../../../audit/audit.service';
import { AuditAction } from '../../../audit/entities/audit-log.entity';
import { requestContext } from '../../../common/context/request-context';
import { Village } from '../../entities/village.entity';
import { VillageName } from '../../entities/names/village-name.entity';
import { NameType } from '../../entities/names/name-type.enum';
import { DataStatus } from '../../../common/verification/data-status.enum';
import { CreateVillageNameDto } from '../../dto/names/create-village-name.dto';
import { UpdateVillageNameDto } from '../../dto/names/update-village-name.dto';
import { VillageNameMapper } from '../../mappers/names/village-name.mapper';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { PageResponse } from '../../../common/dto/page-response.dto';
import { SourceFacade } from '../../../source/facades/source.facade';

@Injectable()
export class VillageNameService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sourceFacade: SourceFacade,
    private readonly audit: AuditService,
    @InjectRepository(VillageName)
    private readonly nameRepository: Repository<VillageName>,
    @InjectRepository(Village)
    private readonly villageRepository: Repository<Village>,
  ) {}

  private auditRequestId() {
    const requestId = requestContext.getStore()?.requestId;
    if (requestId && requestId.length > 64) {
      throw new BadRequestException('X-Request-Id must be at most 64 characters');
    }
    return requestId;
  }

  async create(villageId: number, dto: CreateVillageNameDto, userId: string) {
    const requestId = this.auditRequestId();
    const createdBy = userId;
    if (
      dto.periodFrom != null &&
      dto.periodTo != null &&
      dto.periodTo < dto.periodFrom
    ) {
      throw new UnprocessableEntityException({
        code: 'BUSINESS_RULE_VIOLATION',
        message: 'periodTo cannot be earlier than periodFrom',
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const village = await manager.getRepository(Village).findOne({
        where: { id: villageId },
      });

      if (!village) {
        throw new NotFoundException('Village not found');
      }

      if (!(await this.sourceFacade.exists(dto.sourceId))) {
        throw new UnprocessableEntityException({
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'Source does not exist',
        });
      }

      const repo = manager.getRepository(VillageName);
      const duplicate = await repo.exists({
        where: {
          villageId: String(villageId),
          name: dto.name,
          nameType: dto.nameType,
        },
      });

      if (duplicate) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'This village name and type already exist',
        });
      }

      const entity = repo.create({
        villageId: String(villageId),
        name: dto.name,
        language: dto.language ?? 'ar',
        nameType: dto.nameType,
        periodFrom: dto.periodFrom ?? null,
        periodTo: dto.periodTo ?? null,
        sourceId: String(dto.sourceId),
        dataStatus: DataStatus.PENDING,
        createdBy,
        verifiedBy: null,
        verifiedAt: null,
      });

      const saved = await repo.save(entity);
      const created = VillageNameMapper.toResponse(saved);

      await this.audit.record(manager, {
        action: AuditAction.CREATE,
        entityType: 'VillageName',
        entityId: String(created.id),
        userId,
        requestId,
        newValue: {
          id: created.id,
          villageId: created.villageId,
          name: created.name,
          language: created.language,
          nameType: created.nameType,
          periodFrom: created.periodFrom,
          periodTo: created.periodTo,
          sourceId: created.sourceId,
          dataStatus: created.dataStatus,
          createdBy: created.createdBy,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
          verifiedBy: created.verifiedBy,
          verifiedAt: created.verifiedAt,
          version: created.version,
        },
      });

      return created;
    });
  }

  async findAll(
    villageId: number,
    query: PageQueryDto,
    nameType?: NameType,
    dataStatus?: DataStatus,
  ): Promise<PageResponse<ReturnType<typeof VillageNameMapper.toResponse>>> {
    if (!(await this.villageRepository.exists({ where: { id: villageId } }))) {
      throw new NotFoundException('Village not found');
    }

    const page = query.page ?? 1;
    const size = query.size ?? 20;

    const qb = this.nameRepository
      .createQueryBuilder('name')
      .where('name.villageId = :villageId', { villageId: String(villageId) });

    if (nameType) {
      qb.andWhere('name.nameType = :nameType', { nameType });
    }

    if (dataStatus) {
      qb.andWhere('name.dataStatus = :dataStatus', { dataStatus });
    }

    const [entities, totalElements] = await qb
      .orderBy('name.id', 'ASC')
      .skip((page - 1) * size)
      .take(size)
      .getManyAndCount();

    return {
      content: entities.map((entity) => VillageNameMapper.toResponse(entity)),
      page,
      size,
      totalElements,
      totalPages: Math.ceil(totalElements / size),
    };
  }

  async update(
    villageId: number,
    nameId: number,
    dto: UpdateVillageNameDto,
    userId: string,
  ) {
    const requestId = this.auditRequestId();
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(VillageName);

      const current = await repo.findOne({
        where: {
          id: nameId,
          villageId: String(villageId),
        },
      });

      if (!current) {
        throw new NotFoundException('Village name not found');
      }

      const before = VillageNameMapper.toResponse(current);

      const effectivePeriodFrom =
        dto.periodFrom !== undefined ? dto.periodFrom : current.periodFrom;

      const effectivePeriodTo =
        dto.periodTo !== undefined ? dto.periodTo : current.periodTo;

      if (
        effectivePeriodFrom != null &&
        effectivePeriodTo != null &&
        effectivePeriodTo < effectivePeriodFrom
      ) {
        throw new UnprocessableEntityException({
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'periodTo cannot be earlier than periodFrom',
        });
      }

      if (dto.sourceId !== undefined) {
        if (!(await this.sourceFacade.exists(dto.sourceId))) {
          throw new UnprocessableEntityException({
            code: 'BUSINESS_RULE_VIOLATION',
            message: 'Source does not exist',
          });
        }
      }

      const result = await repo
        .createQueryBuilder()
        .update(VillageName)
        .set({
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.language !== undefined && { language: dto.language }),
          ...(dto.nameType !== undefined && { nameType: dto.nameType }),
          ...(dto.periodFrom !== undefined && {
            periodFrom: dto.periodFrom,
          }),
          ...(dto.periodTo !== undefined && {
            periodTo: dto.periodTo,
          }),
          ...(dto.sourceId !== undefined && {
            sourceId: String(dto.sourceId),
          }),
          ...(current.dataStatus === DataStatus.VERIFIED && {
            dataStatus: DataStatus.PENDING,
            verifiedBy: null,
            verifiedAt: null,
          }),
          version: () => '"version" + 1',
          updatedAt: () => 'now()',
        })
        .where(
          '"id" = :nameId AND "village_id" = :villageId AND "version" = :version',
          {
            nameId,
            villageId: String(villageId),
            version: dto.version,
          },
        )
        .execute();

      if (result.affected !== 1) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Village name was modified; reload and retry',
        });
      }

      const updated = await repo.findOne({
        where: {
          id: nameId,
          villageId: String(villageId),
        },
      });

      if (!updated) {
        throw new NotFoundException('Village name not found');
      }

      const after = VillageNameMapper.toResponse(updated);
      await this.audit.record(manager, {
        action: AuditAction.UPDATE,
        entityType: 'VillageName',
        entityId: String(nameId),
        userId,
        requestId,
        oldValue: {
          id: before.id, villageId: before.villageId, name: before.name,
          language: before.language, nameType: before.nameType,
          periodFrom: before.periodFrom, periodTo: before.periodTo,
          sourceId: before.sourceId, dataStatus: before.dataStatus,
          createdBy: before.createdBy, createdAt: before.createdAt,
          updatedAt: before.updatedAt, verifiedBy: before.verifiedBy,
          verifiedAt: before.verifiedAt, version: before.version,
        },
        newValue: {
          id: after.id, villageId: after.villageId, name: after.name,
          language: after.language, nameType: after.nameType,
          periodFrom: after.periodFrom, periodTo: after.periodTo,
          sourceId: after.sourceId, dataStatus: after.dataStatus,
          createdBy: after.createdBy, createdAt: after.createdAt,
          updatedAt: after.updatedAt, verifiedBy: after.verifiedBy,
          verifiedAt: after.verifiedAt, version: after.version,
        },
      });
      return after;
    });
  }

  async delete(
    villageId: number,
    nameId: number,
    version: number,
    userId: string,
  ): Promise<void> {
    const requestId = this.auditRequestId();

    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(VillageName);
      const scope = {
        id: nameId,
        villageId: String(villageId),
      };

      const current = await repo.findOne({ where: scope });

      if (!current) {
        throw new NotFoundException('Village name not found');
      }

      if (String(current.version) !== String(version)) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Village name was modified; reload and retry',
        });
      }

      const before = VillageNameMapper.toResponse(current);
      const result = await repo.delete({ ...scope, version });

      if (result.affected !== 1) {
        if (!(await repo.existsBy(scope))) {
          throw new NotFoundException('Village name not found');
        }

        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Village name was modified; reload and retry',
        });
      }

      await this.audit.record(manager, {
        action: AuditAction.DELETE,
        entityType: 'VillageName',
        entityId: String(nameId),
        userId,
        requestId,
        oldValue: {
          id: before.id,
          villageId: before.villageId,
          name: before.name,
          language: before.language,
          nameType: before.nameType,
          periodFrom: before.periodFrom,
          periodTo: before.periodTo,
          sourceId: before.sourceId,
          dataStatus: before.dataStatus,
          createdBy: before.createdBy,
          createdAt: before.createdAt,
          updatedAt: before.updatedAt,
          verifiedBy: before.verifiedBy,
          verifiedAt: before.verifiedAt,
          version: before.version,
        },
        newValue: null,
      });
    });
  }
}
