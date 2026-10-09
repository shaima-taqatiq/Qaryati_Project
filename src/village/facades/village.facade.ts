import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Village } from '../entities/village.entity';

export abstract class VillageFacade {
  abstract exists(id: number): Promise<boolean>;

  async assertExists(id: number): Promise<void> {
    if (!(await this.exists(id))) {
      throw new NotFoundException('Village not found');
    }
  }
}

@Injectable()
export class VillageFacadeService extends VillageFacade {
  constructor(
    @InjectRepository(Village)
    private readonly repository: Repository<Village>,
  ) {
    super();
  }

  exists(id: number): Promise<boolean> {
    return this.repository.exists({ where: { id } });
  }
}
