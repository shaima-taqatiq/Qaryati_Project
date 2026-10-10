import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Source } from '../entities/source.entity';

export abstract class SourceFacade {
  abstract exists(id: number): Promise<boolean>;

  async assertExists(id: number): Promise<void> {
    if (!(await this.exists(id))) {
      throw new NotFoundException('Source not found');
    }
  }
}

@Injectable()
export class SourceFacadeService extends SourceFacade {
  constructor(
    @InjectRepository(Source)
    private readonly repository: Repository<Source>,
  ) {
    super();
  }

  exists(id: number): Promise<boolean> {
    return this.repository.exists({ where: { id } });
  }
}
