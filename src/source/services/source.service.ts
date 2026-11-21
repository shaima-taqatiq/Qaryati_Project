import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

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
  ) {}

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
