import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { CreateSourceDto } from '../dto/create-source.dto';
import { UpdateSourceDto } from '../dto/update-source.dto';

import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { SourceResponseDto } from '../dto/source-response.dto';
import { Source } from '../entities/source.entity';
import { SourceMapper } from '../mappers/source.mapper';
import { ListSourcesQueryDto } from '../dto/list-sources-query.dto';
import { PageResponse } from '../../common/dto/page-response.dto';

@Injectable()
export class SourceService {
  constructor(
    @InjectRepository(Source)
    private readonly repository: Repository<Source>,
    private readonly audit: AuditService,
  ) {}

  private auditRequestId() {
    const requestId = requestContext.getStore()?.requestId;
    if (requestId && requestId.length > 64) {
      throw new BadRequestException('X-Request-Id must be at most 64 characters');
    }
    return requestId;
  }

  private metadata(dto: CreateSourceDto) {
    return {
      title: dto.title,
      sourceType: dto.sourceType,
      author: dto.author ?? null,
      publisher: dto.publisher ?? null,
      publicationYear: dto.publicationYear ?? null,
      url: dto.url ?? null,
    };
  }

  private auditSnapshot(response: SourceResponseDto) {
    return {
      id: response.id,
      title: response.title,
      sourceType: response.sourceType,
      author: response.author,
      publisher: response.publisher,
      publicationYear: response.publicationYear,
      url: response.url,
      createdAt: response.createdAt,
      updatedAt: response.updatedAt,
      version: response.version,
    };
  }

  async create(dto: CreateSourceDto, userId: string): Promise<SourceResponseDto> {
    const requestId = this.auditRequestId();
    return this.repository.manager.transaction(async (manager) => {
      const source = manager.create(Source, {
        ...this.metadata(dto),
        createdBy: userId,
      });
      const saved = await manager.save(source);
      const response = SourceMapper.toResponse(saved);
      await this.audit.record(manager, {
        action: AuditAction.CREATE,
        entityType: 'Source',
        entityId: String(saved.id),
        userId,
        newValue: this.auditSnapshot(response),
        requestId,
      });
      return response;
    });
  }

  async update(id: number, dto: UpdateSourceDto, userId: string): Promise<SourceResponseDto> {
    const requestId = this.auditRequestId();
    return this.repository.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Source);
      const current = await repo.findOneBy({ id });
      if (!current) throw new ResourceNotFoundException('Source not found');
      if (dto.version !== current.version) {
        throw new ConflictException('Source was modified; reload and retry');
      }
      if (current.version === Number.MAX_SAFE_INTEGER) {
        throw new ConflictException('Source version cannot be incremented safely');
      }

      const result = await repo.update({ id, version: dto.version }, {
        ...this.metadata(dto),
        version: dto.version + 1,
        updatedAt: () => 'CURRENT_TIMESTAMP',
      });
      if (result.affected !== 1) {
        throw new ConflictException('Source was modified; reload and retry');
      }

      const updated = SourceMapper.toResponse(await repo.findOneByOrFail({ id }));
      await this.audit.record(manager, {
        action: AuditAction.UPDATE,
        entityType: 'Source',
        entityId: String(id),
        userId,
        oldValue: this.auditSnapshot(SourceMapper.toResponse(current)),
        newValue: this.auditSnapshot(updated),
        requestId,
      });
      return updated;
    });
  }

  async findAll(query: ListSourcesQueryDto): Promise<PageResponse<SourceResponseDto>> {
    const { page, size, sourceType, sort = 'id,asc' } = query;
    const [field, rawDirection = 'asc', extra] = sort.split(',');
    const direction = rawDirection.toUpperCase();
    if (!['id', 'title', 'publicationYear'].includes(field) ||
        (direction !== 'ASC' && direction !== 'DESC') || extra !== undefined) {
      throw new BadRequestException('Invalid sort field or direction');
    }

    const skip = (page - 1) * size;
    if (!Number.isSafeInteger(skip)) {
      throw new BadRequestException('Page offset exceeds the supported range');
    }
    const [sources, totalElements] = await this.repository.findAndCount({
      where: sourceType ? { sourceType } : {},
      order: field === 'id' ? { id: direction } : { [field]: direction, id: 'ASC' },
      skip,
      take: size,
    });
    return {
      content: sources.map((source) => SourceMapper.toResponse(source)),
      page,
      size,
      totalElements,
      totalPages: Math.ceil(totalElements / size),
    };
  }

  async findOne(id: number): Promise<SourceResponseDto> {
    const source = await this.repository.findOneBy({ id });
    if (!source) {
      throw new ResourceNotFoundException('Source not found');
    }
    return SourceMapper.toResponse(source);
  }
}
