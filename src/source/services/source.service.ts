import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { SourceResponseDto } from '../dto/source-response.dto';
import { Source } from '../entities/source.entity';
import { SourceMapper } from '../mappers/source.mapper';

@Injectable()
export class SourceService {
  constructor(
    @InjectRepository(Source)
    private readonly repository: Repository<Source>,
  ) {}

  async findOne(id: number): Promise<SourceResponseDto> {
    const source = await this.repository.findOneBy({ id });
    if (!source) {
      throw new ResourceNotFoundException('Source not found');
    }
    return SourceMapper.toResponse(source);
  }
}
