
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { DataStatus } from '../common/verification/data-status.enum';
import { VillageName } from '../village/entities/names/village-name.entity';

@Injectable()
export class VerificationService {
  constructor(
    @InjectRepository(VillageName)
    private readonly villageNameRepository: Repository<VillageName>,
    private readonly dataSource: DataSource,
  ) {}

  async verifyVillageName(
    id: string,
    status: DataStatus,
    reviewerId: string,
  ): Promise<VillageName> {
    if (!/^[1-9]\d*$/.test(id)) {
      throw new BadRequestException('Invalid village name ID');
    }

    if (
      ![
        DataStatus.VERIFIED,
        DataStatus.DISPUTED,
        DataStatus.REJECTED,
      ].includes(status)
    ) {
      throw new BadRequestException(
        'Review decision must be VERIFIED, DISPUTED, or REJECTED',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(VillageName);

      const record = await repository
        .createQueryBuilder('villageName')
        .setLock('pessimistic_write')
        .where('villageName.id = :id', { id })
        .getOne();

      if (!record) {
        throw new NotFoundException('Village name not found');
      }

      if (record.dataStatus !== DataStatus.PENDING) {
        throw new ConflictException(
          'Only pending records can be reviewed',
        );
      }

      record.dataStatus = status;
      record.verifiedBy = String(reviewerId);
      record.verifiedAt = new Date();

      return repository.save(record);
    });
  }
}
