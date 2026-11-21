import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from '../../common/auth/role.enum';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { CulturalElement } from '../entities/cultural-element.entity';
import { CulturalElementMapper } from '../mappers/cultural-element.mapper';

@Injectable()
export class CulturalElementService {
  constructor(@InjectRepository(CulturalElement) private readonly repository: Repository<CulturalElement>) {}

  async findOne(villageId: number, id: number, role: Role) {
    const row = await this.repository.findOneBy({
      villageId, id,
      ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }),
    });
    if (!row) throw new ResourceNotFoundException('Cultural element not found');
    return CulturalElementMapper.toResponse(row);
  }
}
