import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { CreateSourceDto } from '../dto/create-source.dto';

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

  async create(dto: CreateSourceDto, userId: string): Promise<SourceResponseDto> {
    const requestId = requestContext.getStore()?.requestId;
    if (requestId && requestId.length > 64) {
      throw new BadRequestException('X-Request-Id must be at most 64 characters');
    }
    return this.repository.manager.transaction(async (manager) => {
      const source = manager.create(Source, {
        title: dto.title,
        sourceType: dto.sourceType,
        author: dto.author ?? null,
        publisher: dto.publisher ?? null,
        publicationYear: dto.publicationYear ?? null,
        url: dto.url ?? null,
        createdBy: userId,
      });
      const saved = await manager.save(source);
      const response = SourceMapper.toResponse(saved);
      await this.audit.record(manager, {
        action: AuditAction.CREATE,
        entityType: 'Source',
        entityId: String(saved.id),
        userId,
        newValue: { ...response },
        requestId,
      });
      return response;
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
      content: sources.map(SourceMapper.toResponse),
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
