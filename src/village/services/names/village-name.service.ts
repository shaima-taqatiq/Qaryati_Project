import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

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
    @InjectRepository(VillageName)
    private readonly nameRepository: Repository<VillageName>,
    @InjectRepository(Village)
    private readonly villageRepository: Repository<Village>,
  ) {}

  async create(villageId: number, dto: CreateVillageNameDto) {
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
        createdBy: null,
        verifiedBy: null,
        verifiedAt: null,
      });

      const saved = await repo.save(entity);
      return VillageNameMapper.toResponse(saved);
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
  ) {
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

      return VillageNameMapper.toResponse(updated);
    });
  }
  async delete(villageId: number, nameId: number): Promise<void> {
    const result = await this.nameRepository.delete({
      id: nameId,
      villageId: String(villageId),
    });

    if (result.affected !== 1) {
      throw new NotFoundException('Village name not found');
    }
  }}
