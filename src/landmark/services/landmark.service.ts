import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from '../../common/auth/role.enum';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { Landmark } from '../entities/landmark.entity';
import { LandmarkMapper } from '../mappers/landmark.mapper';

@Injectable()
export class LandmarkService {
  constructor(@InjectRepository(Landmark) private readonly repository: Repository<Landmark>) {}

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
