import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { SourceFacade } from '../../source/facades/source.facade';
import { CreateCulturalElementDto } from '../dto/create-cultural-element.dto';
import { UpdateCulturalElementDto } from '../dto/update-cultural-element.dto';
import { Role } from '../../common/auth/role.enum';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PageResponse } from '../../common/dto/page-response.dto';
import { VillageFacade } from '../../village/facades/village.facade';
import { CulturalElementResponseDto } from '../dto/cultural-element-response.dto';
import { ListCulturalElementsQueryDto } from '../dto/list-cultural-elements-query.dto';
import { CulturalElement } from '../entities/cultural-element.entity';
import { CulturalElementMapper } from '../mappers/cultural-element.mapper';

@Injectable()
export class CulturalElementService {
  constructor(
    @InjectRepository(CulturalElement) private readonly repository: Repository<CulturalElement>,
    private readonly villages: VillageFacade,
    private readonly sources: SourceFacade,
    private readonly audit: AuditService,
  ) {}

  private auditRequestId() {
    const requestId = requestContext.getStore()?.requestId;
    if (requestId && requestId.length > 64) {
      throw new BadRequestException('X-Request-Id must be at most 64 characters');
    }
    return requestId;
  }

  async create(villageId: number, dto: CreateCulturalElementDto, userId: string): Promise<CulturalElementResponseDto> {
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
      const entity = manager.create(CulturalElement, {
        villageId, category: dto.category, name: dto.name, sourceId: dto.sourceId,
        description: dto.description ?? null, dataStatus: DataStatus.PENDING,
        createdBy, verifiedBy: null, verifiedAt: null,
      });
      const saved = await manager.save(entity);
      // TypeORM can return a generated BIGINT as a decimal string on insert.
      const id = Number(saved.id);
      if (!Number.isSafeInteger(id) || id < 1) throw new RangeError('Invalid generated cultural element ID');
      const result = CulturalElementMapper.toResponse({ ...saved, id });
      await this.audit.record(manager, {
        action: AuditAction.CREATE, entityType: 'CulturalElement', entityId: String(id),
        userId, requestId, oldValue: null, newValue: { ...result },
      });
      return result;
    });
  }

  async update(villageId: number, id: number, dto: UpdateCulturalElementDto, userId: string): Promise<CulturalElementResponseDto> {
    const requestId = this.auditRequestId();
    await this.villages.assertExists(villageId);
    const sourceExists = await this.sources.exists(dto.sourceId);

    return this.repository.manager.transaction(async manager => {
      const repo = manager.getRepository(CulturalElement);
      const scope = { villageId, id };
      const current = await repo.findOneBy(scope);
      if (!current) throw new ResourceNotFoundException('Cultural element not found');
      if (String(current.version) !== String(dto.version)) throw new ConflictException('Cultural element was modified; reload and retry');
      if (Number(current.version) === Number.MAX_SAFE_INTEGER) throw new ConflictException('Version cannot be incremented safely');
      if (!sourceExists) throw new BusinessRuleViolationException('Source does not exist');

      const before = CulturalElementMapper.toResponse(current);
      const write = await repo.update({ ...scope, version: dto.version }, {
        name: dto.name, category: dto.category, sourceId: dto.sourceId, description: dto.description ?? null,
        ...(current.dataStatus === DataStatus.VERIFIED && {
          dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null,
        }),
        version: dto.version + 1,
        updatedAt: () => 'CURRENT_TIMESTAMP',
      });
      if (write.affected !== 1) {
        if (!(await repo.existsBy(scope))) throw new ResourceNotFoundException('Cultural element not found');
        throw new ConflictException('Cultural element was modified; reload and retry');
      }

      const after = CulturalElementMapper.toResponse(await repo.findOneByOrFail(scope));
      await this.audit.record(manager, {
        action: AuditAction.UPDATE, entityType: 'CulturalElement', entityId: String(id),
        userId, requestId, oldValue: { ...before }, newValue: { ...after },
      });
      return after;
    });
  }

  async delete(villageId: number, id: number, version: number, userId: string): Promise<void> {
    const requestId = this.auditRequestId();
    await this.villages.assertExists(villageId);

    await this.repository.manager.transaction(async manager => {
      const repo = manager.getRepository(CulturalElement);
      const scope = { villageId, id };
      const current = await repo.findOneBy(scope);
      if (!current) throw new ResourceNotFoundException('Cultural element not found');
      if (String(current.version) !== String(version)) throw new ConflictException('Cultural element was modified; reload and retry');

      const before = CulturalElementMapper.toResponse(current);
      const result = await repo.delete({ ...scope, version });
      if (result.affected !== 1) {
        if (!(await repo.existsBy(scope))) throw new ResourceNotFoundException('Cultural element not found');
        throw new ConflictException('Cultural element was modified; reload and retry');
      }
      await this.audit.record(manager, {
        action: AuditAction.DELETE, entityType: 'CulturalElement', entityId: String(id),
        userId, requestId, oldValue: { ...before }, newValue: null,
      });
    });
  }

  async findAll(villageId: number, query: ListCulturalElementsQueryDto, role: Role): Promise<PageResponse<CulturalElementResponseDto>> {
    const { page, size, category, dataStatus, sort = 'id,asc' } = query;
    const [field, direction = 'asc', extra] = sort.split(',');
    const order = direction.toUpperCase();
    if (!['id', 'name', 'createdAt'].includes(field) || extra !== undefined || (order !== 'ASC' && order !== 'DESC')) {
      throw new BadRequestException('Invalid sort field or direction');
    }
    const skip = (page - 1) * size;
    if (!Number.isSafeInteger(skip)) throw new BadRequestException('Page exceeds the supported range');

    await this.villages.assertExists(villageId);
    const visibleStatus = role === Role.VIEWER ? DataStatus.VERIFIED : dataStatus;
    if (dataStatus && dataStatus !== visibleStatus) {
      return { content: [], page, size, totalElements: 0, totalPages: 0 };
    }
    const [rows, totalElements] = await this.repository.findAndCount({
      where: { villageId, ...(category && { category }), ...(visibleStatus && { dataStatus: visibleStatus }) },
      order: field === 'id' ? { id: order } : { [field]: order, id: 'ASC' },
      skip,
      take: size,
    });
    return { content: rows.map(CulturalElementMapper.toResponse), page, size, totalElements,
      totalPages: Math.ceil(totalElements / size) };
  }

  async findOne(villageId: number, id: number, role: Role) {
    const row = await this.repository.findOneBy({
      villageId, id,
      ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }),
    });
    if (!row) throw new ResourceNotFoundException('Cultural element not found');
    return CulturalElementMapper.toResponse(row);
  }
}
