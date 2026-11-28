import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { SourceFacade } from '../../source/facades/source.facade';
import { CreateLandmarkDto } from '../dto/create-landmark.dto';
import { UpdateLandmarkDto } from '../dto/update-landmark.dto';
import { Role } from '../../common/auth/role.enum';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PageResponse } from '../../common/dto/page-response.dto';
import { VillageFacade } from '../../village/facades/village.facade';
import { LandmarkResponseDto } from '../dto/landmark-response.dto';
import { ListLandmarksQueryDto } from '../dto/list-landmarks-query.dto';
import { Landmark } from '../entities/landmark.entity';
import { LandmarkMapper } from '../mappers/landmark.mapper';

@Injectable()
export class LandmarkService {
  constructor(
    @InjectRepository(Landmark) private readonly repository: Repository<Landmark>,
    private readonly villages: VillageFacade,
    private readonly sources: SourceFacade,
    private readonly audit: AuditService,
  ) {}

  private replacementFields(dto: CreateLandmarkDto) {
    const { latitude, longitude } = dto;
    if ((latitude == null) !== (longitude == null)) {
      throw new BadRequestException('Latitude and longitude must be supplied together');
    }
    if ([latitude, longitude].some(value => value != null && Number(value.toFixed(6)) !== value)) {
      throw new BadRequestException('Coordinates must have at most six decimal places');
    }
    return {
      name: dto.name,
      landmarkType: dto.landmarkType,
      sourceId: dto.sourceId,
      description: dto.description ?? null,
      latitude: latitude?.toFixed(6) ?? null,
      longitude: longitude?.toFixed(6) ?? null,
    };
  }

  private auditRequestId() {
    const requestId = requestContext.getStore()?.requestId;
    if (requestId && requestId.length > 64) {
      throw new BadRequestException('X-Request-Id must be at most 64 characters');
    }
    return requestId;
  }

  async create(villageId: number, dto: CreateLandmarkDto, userId: string): Promise<LandmarkResponseDto> {
    const metadata = this.replacementFields(dto);
    const requestId = this.auditRequestId();
    const createdBy = Number(userId);
    if (!Number.isSafeInteger(createdBy) || createdBy < 1) {
      throw new RangeError('Authenticated user ID exceeds the supported range');
    }

    await this.villages.assertExists(villageId);
    if (!(await this.sources.exists(dto.sourceId))) {
      throw new BusinessRuleViolationException('Source does not exist');
    }

    return this.repository.manager.transaction(async manager => {
      const entity = manager.create(Landmark, {
        villageId, ...metadata,
        dataStatus: DataStatus.PENDING, createdBy, verifiedBy: null, verifiedAt: null,
      });
      const landmark = LandmarkMapper.toResponse(await manager.save(entity));
      await this.audit.record(manager, {
        action: AuditAction.CREATE, entityType: 'Landmark', entityId: String(landmark.id),
        userId, requestId, newValue: { ...landmark },
      });
      return landmark;
    });
  }

  async update(villageId: number, id: number, dto: UpdateLandmarkDto, userId: string): Promise<LandmarkResponseDto> {
    const metadata = this.replacementFields(dto);
    const requestId = this.auditRequestId();
    await this.villages.assertExists(villageId);
    const sourceExists = await this.sources.exists(dto.sourceId);

    return this.repository.manager.transaction(async manager => {
      const repo = manager.getRepository(Landmark);
      const scope = { villageId, id };
      const current = await repo.findOneBy(scope);
      if (!current) throw new ResourceNotFoundException('Landmark not found');
      if (String(current.version) !== String(dto.version)) {
        throw new ConflictException('Landmark was modified; reload and retry');
      }
      if (Number(current.version) === Number.MAX_SAFE_INTEGER) {
        throw new ConflictException('Landmark version cannot be incremented safely');
      }
      if (!sourceExists) throw new BusinessRuleViolationException('Source does not exist');

      const before = LandmarkMapper.toResponse(current);
      const result = await repo.update({ ...scope, version: dto.version }, {
        ...metadata,
        ...(current.dataStatus === DataStatus.VERIFIED && {
          dataStatus: DataStatus.PENDING,
          verifiedBy: null,
          verifiedAt: null,
        }),
        version: dto.version + 1,
        updatedAt: () => 'CURRENT_TIMESTAMP',
      });
      if (result.affected !== 1) {
        if (!(await repo.existsBy(scope))) throw new ResourceNotFoundException('Landmark not found');
        throw new ConflictException('Landmark was modified; reload and retry');
      }

      const updated = LandmarkMapper.toResponse(await repo.findOneByOrFail(scope));
      await this.audit.record(manager, {
        action: AuditAction.UPDATE, entityType: 'Landmark', entityId: String(id),
        userId, requestId, oldValue: { ...before }, newValue: { ...updated },
      });
      return updated;
    });
  }

  async delete(villageId: number, id: number, version: number, userId: string): Promise<void> {
    const requestId = this.auditRequestId();
    await this.villages.assertExists(villageId);

    await this.repository.manager.transaction(async manager => {
      const repo = manager.getRepository(Landmark);
      const scope = { villageId, id };
      const current = await repo.findOneBy(scope);
      if (!current) throw new ResourceNotFoundException('Landmark not found');
      if (String(current.version) !== String(version)) {
        throw new ConflictException('Landmark was modified; reload and retry');
      }

      const before = LandmarkMapper.toResponse(current);
      const result = await repo.delete({ ...scope, version });
      if (result.affected !== 1) {
        if (!(await repo.existsBy(scope))) throw new ResourceNotFoundException('Landmark not found');
        throw new ConflictException('Landmark was modified; reload and retry');
      }

      await this.audit.record(manager, {
        action: AuditAction.DELETE, entityType: 'Landmark', entityId: String(id),
        userId, requestId, oldValue: { ...before }, newValue: null,
      });
    });
  }

  async findAll(villageId: number, query: ListLandmarksQueryDto, role: Role): Promise<PageResponse<LandmarkResponseDto>> {
    const { page, size, landmarkType, dataStatus, sort = 'id,asc' } = query;
    const [field, rawDirection = 'asc', extra] = sort.split(',');
    const direction = rawDirection.toUpperCase();
    if (!['id', 'name', 'createdAt'].includes(field) || extra !== undefined ||
        (direction !== 'ASC' && direction !== 'DESC')) {
      throw new BadRequestException('Invalid sort field or direction');
    }

    const skip = (page - 1) * size;
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(skip)) {
      throw new BadRequestException('Page exceeds the supported range');
    }

    await this.villages.assertExists(villageId);
    const viewer = role === Role.VIEWER;
    if (viewer && dataStatus && dataStatus !== DataStatus.VERIFIED) {
      return { content: [], page, size, totalElements: 0, totalPages: 0 };
    }
    const [rows, totalElements] = await this.repository.findAndCount({
      where: {
        villageId,
        ...(landmarkType && { landmarkType }),
        ...((viewer || dataStatus) && { dataStatus: viewer ? DataStatus.VERIFIED : dataStatus }),
      },
      order: field === 'id' ? { id: direction } : { [field]: direction, id: 'ASC' },
      skip,
      take: size,
    });
    return { content: rows.map(LandmarkMapper.toResponse), page, size, totalElements, totalPages: Math.ceil(totalElements / size) };
  }

  async findOne(villageId: number, id: number, role: Role) {
    const landmark = await this.repository.findOneBy({
      villageId,
      id,
      ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }),
    });
    if (!landmark) throw new ResourceNotFoundException('Landmark not found');
    return LandmarkMapper.toResponse(landmark);
  }
}
