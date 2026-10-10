import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { Village } from '../../entities/village.entity';
import { NameOrigin } from '../../entities/name-origins/name-origin.entity';
import { DataStatus } from '../../../common/verification/data-status.enum';
import { CreateNameOriginDto } from '../../dto/name-origins/create-name-origin.dto';
import { UpdateNameOriginDto } from '../../dto/name-origins/update-name-origin.dto';
import { NameOriginMapper } from '../../mappers/name-origins/name-origin.mapper';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { PageResponse } from '../../../common/dto/page-response.dto';
import { SourceFacade } from '../../../source/facades/source.facade';

@Injectable()
export class NameOriginService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sourceFacade: SourceFacade,
    @InjectRepository(NameOrigin)
    private readonly originRepository: Repository<NameOrigin>,
    @InjectRepository(Village)
    private readonly villageRepository: Repository<Village>,
  ) {}

  async create(villageId: number, dto: CreateNameOriginDto) {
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

      const repo = manager.getRepository(NameOrigin);
      const entity = repo.create({
        villageId: String(villageId),
        meaning: dto.meaning,
        explanation: dto.explanation ?? null,
        sourceId: String(dto.sourceId),
        dataStatus: DataStatus.PENDING,
        createdBy: null,
        verifiedBy: null,
        verifiedAt: null,
      });

      return NameOriginMapper.toResponse(await repo.save(entity));
    });
  }

  async findAll(
    villageId: number,
    query: PageQueryDto,
    dataStatus?: DataStatus,
  ): Promise<PageResponse<ReturnType<typeof NameOriginMapper.toResponse>>> {
    if (!(await this.villageRepository.exists({ where: { id: villageId } }))) {
      throw new NotFoundException('Village not found');
    }

    const page = query.page ?? 1;
    const size = query.size ?? 20;

    const qb = this.originRepository
      .createQueryBuilder('origin')
      .where('origin.villageId = :villageId', {
        villageId: String(villageId),
      });

    if (dataStatus) {
      qb.andWhere('origin.dataStatus = :dataStatus', { dataStatus });
    }

    const [entities, totalElements] = await qb
      .orderBy('origin.id', 'ASC')
      .skip((page - 1) * size)
      .take(size)
      .getManyAndCount();

    return {
      content: entities.map((entity) => NameOriginMapper.toResponse(entity)),
      page,
      size,
      totalElements,
      totalPages: Math.ceil(totalElements / size),
    };
  }

  async update(
    villageId: number,
    originId: number,
    dto: UpdateNameOriginDto,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(NameOrigin);
      const current = await repo.findOne({
        where: {
          id: originId,
          villageId: String(villageId),
        },
      });

      if (!current) {
        throw new NotFoundException('Name origin not found');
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
        .update(NameOrigin)
        .set({
          ...(dto.meaning !== undefined && { meaning: dto.meaning }),
          ...(dto.explanation !== undefined && {
            explanation: dto.explanation,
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
          '"id" = :originId AND "village_id" = :villageId AND "version" = :version',
          {
            originId,
            villageId: String(villageId),
            version: dto.version,
          },
        )
        .execute();

      if (result.affected !== 1) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Name origin was modified; reload and retry',
        });
      }

      const updated = await repo.findOne({
        where: {
          id: originId,
          villageId: String(villageId),
        },
      });

      if (!updated) {
        throw new NotFoundException('Name origin not found');
      }

      return NameOriginMapper.toResponse(updated);
    });
  }
}
