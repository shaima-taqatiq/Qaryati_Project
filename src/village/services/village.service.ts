import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Village } from '../entities/village.entity';
import { Governorate } from '../entities/governorate.entity';
import { LocalAuthority } from '../entities/local-authority.entity';
import { CreateVillageDto } from '../dto/create-village.dto';
import { UpdateVillageDto } from '../dto/update-village.dto';
import { ListVillagesQueryDto } from '../dto/list-villages-query.dto';
import { VillageMapper } from '../mappers/village.mapper';
import { VillagePolicy } from '../policies/village.policy';
import { escapeLike } from '../../common/utils/escape-like';
import { PageResponse } from '../../common/dto/page-response.dto';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';

@Injectable()
export class VillageService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Village)
    private readonly villageRepository: Repository<Village>,
    private readonly audit: AuditService,
  ) {}

  private auditSnapshot(village: Village): Record<string, unknown> {
    return {
      id: village.id,
      slug: village.slug,
      nameAr: village.nameAr,
      nameEn: village.nameEn,
      governorateId: village.governorateId,
      localAuthorityId: village.localAuthorityId,
      version: village.version,
    };
  }

  async create(dto: CreateVillageDto, userId: string) {
    return this.dataSource.transaction(async (manager) => {
      const governorate = await manager
        .getRepository(Governorate)
        .findOne({ where: { id: dto.governorateId } });

      if (!governorate) {
        throw new UnprocessableEntityException({
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'Governorate does not exist',
        });
      }

      let authority: LocalAuthority | null = null;

      if (dto.localAuthorityId !== undefined) {
        authority = await manager
          .getRepository(LocalAuthority)
          .findOne({ where: { id: dto.localAuthorityId } });

        if (!authority) {
          throw new UnprocessableEntityException({
            code: 'BUSINESS_RULE_VIOLATION',
            message: 'Local authority does not exist',
          });
        }
      }

      VillagePolicy.assertAuthorityMatchesGovernorate(
        dto.governorateId,
        authority,
      );

      const repo = manager.getRepository(Village);
      const village = repo.create({
        slug: dto.slug,
        nameAr: dto.nameAr,
        nameEn: dto.nameEn ?? null,
        governorateId: dto.governorateId,
        localAuthorityId: dto.localAuthorityId ?? null,
        createdBy: Number(userId),
      });

      const saved = await repo.save(village);
      const result = await repo.findOne({
        where: { id: saved.id },
        relations: { governorate: true, localAuthority: true },
      });

      if (!result) {
        throw new NotFoundException('Village not found');
      }

      await this.audit.record(manager, {
        action: AuditAction.CREATE,
        entityType: 'Village',
        entityId: String(result.id),
        userId,
        oldValue: null,
        newValue: this.auditSnapshot(result),
      });

      return VillageMapper.toResponse(result);
    });
  }

  async findOne(id: number) {
    const village = await this.villageRepository.findOne({
      where: { id },
      relations: { governorate: true, localAuthority: true },
    });

    if (!village) {
      throw new NotFoundException('Village not found');
    }

    return VillageMapper.toResponse(village);
  }

  async findAll(
    query: ListVillagesQueryDto,
  ): Promise<PageResponse<ReturnType<typeof VillageMapper.toResponse>>> {
    const page = query.page ?? 1;
    const size = query.size ?? 20;
    const sortParts = (query.sort ?? 'createdAt,desc').split(',');

    if (sortParts.length > 2) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid sort field or direction',
      });
    }

    const field = sortParts[0];
    const direction = (sortParts[1] ?? 'asc').toUpperCase();

    const sortFields: Record<string, string> = {
      nameAr: 'v.nameAr',
      nameEn: 'v.nameEn',
      createdAt: 'v.createdAt',
    };

    if (!sortFields[field] || !['ASC', 'DESC'].includes(direction)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid sort field or direction',
      });
    }

    const qb = this.villageRepository
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.governorate', 'governorate')
      .leftJoinAndSelect('v.localAuthority', 'localAuthority');

    if (query.search) {
      const search = `%${escapeLike(query.search)}%`;

      qb.andWhere(
        `(
          v.nameAr ILIKE :search ESCAPE E'\\\\'
          OR v.nameEn ILIKE :search ESCAPE E'\\\\'
          OR EXISTS (
            SELECT 1
            FROM village_name vn
            WHERE vn.village_id = v.id
              AND vn.name ILIKE :search ESCAPE E'\\\\'
              AND vn.data_status <> :rejectedStatus
          )
        )`,
        {
          search,
          rejectedStatus: 'REJECTED',
        },
      );
    }

    if (query.governorateId !== undefined) {
      qb.andWhere('v.governorateId = :governorateId', {
        governorateId: query.governorateId,
      });
    }

    if (query.localAuthorityId !== undefined) {
      qb.andWhere('v.localAuthorityId = :localAuthorityId', {
        localAuthorityId: query.localAuthorityId,
      });
    }

    const [villages, totalElements] = await qb
      .orderBy(sortFields[field], direction as 'ASC' | 'DESC')
      .addOrderBy('v.id', 'ASC')
      .skip((page - 1) * size)
      .take(size)
      .getManyAndCount();

    return {
      content: villages.map((village) => VillageMapper.toResponse(village)),
      page,
      size,
      totalElements,
      totalPages: Math.ceil(totalElements / size),
    };
  }

  async update(id: number, dto: UpdateVillageDto, userId: string) {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Village);
      const current = await repo.findOne({ where: { id } });

      if (!current) {
        throw new NotFoundException('Village not found');
      }

      const governorate = await manager
        .getRepository(Governorate)
        .findOne({ where: { id: dto.governorateId } });

      if (!governorate) {
        throw new UnprocessableEntityException({
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'Governorate does not exist',
        });
      }

      let authority: LocalAuthority | null = null;

      if (dto.localAuthorityId != null) {
        authority = await manager
          .getRepository(LocalAuthority)
          .findOne({ where: { id: dto.localAuthorityId } });

        if (!authority) {
          throw new UnprocessableEntityException({
            code: 'BUSINESS_RULE_VIOLATION',
            message: 'Local authority does not exist',
          });
        }
      }

      VillagePolicy.assertAuthorityMatchesGovernorate(
        dto.governorateId,
        authority,
      );

      const values: Record<string, unknown> = {
        nameAr: dto.nameAr,
        governorateId: dto.governorateId,
        localAuthorityId: dto.localAuthorityId ?? null,
        version: () => '"version" + 1',
        updatedAt: () => 'now()',
      };

      if (dto.nameEn !== undefined) {
        values.nameEn = dto.nameEn;
      }

      const result = await repo
        .createQueryBuilder()
        .update(Village)
        .set(values as never)
        .where('"id" = :id AND "version" = :version', {
          id,
          version: dto.version,
        })
        .execute();

      if (result.affected !== 1) {
        const exists = await repo.exists({ where: { id } });

        if (!exists) {
          throw new NotFoundException('Village not found');
        }

        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Village was modified; reload and retry',
        });
      }

      const updated = await repo.findOne({
        where: { id },
        relations: { governorate: true, localAuthority: true },
      });

      if (!updated) {
        throw new NotFoundException('Village not found');
      }

      await this.audit.record(manager, {
        action: AuditAction.UPDATE,
        entityType: 'Village',
        entityId: String(id),
        userId,
        oldValue: this.auditSnapshot(current),
        newValue: this.auditSnapshot(updated),
      });

      return VillageMapper.toResponse(updated);
    });
  }

  async delete(id: number, userId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Village);
      const village = await repo.findOne({ where: { id } });

      if (!village) {
        throw new NotFoundException('Village not found');
      }

      const before = this.auditSnapshot(village);

      await repo.delete(id);

      await this.audit.record(manager, {
        action: AuditAction.DELETE,
        entityType: 'Village',
        entityId: String(id),
        userId,
        oldValue: before,
        newValue: null,
      });
    });
  }

  async exists(id: number): Promise<boolean> {
    return this.villageRepository.exists({ where: { id } });
  }
}
