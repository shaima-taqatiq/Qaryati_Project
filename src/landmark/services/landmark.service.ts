import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from '../../common/auth/role.enum';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PageResponse } from '../../common/dto/page-response.dto';
import { VillageFacade } from '../../village/facades/village.facade';
import { LandmarkResponseDto } from '../dto/landmark-response.dto';
import { ListLandmarksQueryDto } from '../dto/list-landmarks-query.dto';
import { Landmark } from '../entities/landmark.entity';
import { LandmarkMapper } from '../mappers/landmark.mapper';

@Injectable()
export class LandmarkService {
  constructor(
    @InjectRepository(Landmark) private readonly repository: Repository<Landmark>,
    private readonly villages: VillageFacade,
  ) {}

  async findAll(villageId: number, query: ListLandmarksQueryDto, role: Role): Promise<PageResponse<LandmarkResponseDto>> {
    const { page, size, landmarkType, dataStatus, sort = 'id,asc' } = query;
    const [field, rawDirection = 'asc', extra] = sort.split(',');
    const direction = rawDirection.toUpperCase();
    if (!['id', 'name', 'createdAt'].includes(field) || extra !== undefined ||
        (direction !== 'ASC' && direction !== 'DESC')) {
      throw new BadRequestException('Invalid sort field or direction');
    }

    const skip = (page - 1) * size;
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(skip)) {
      throw new BadRequestException('Page exceeds the supported range');
    }

    await this.villages.assertExists(villageId);
    const viewer = role === Role.VIEWER;
    if (viewer && dataStatus && dataStatus !== DataStatus.VERIFIED) {
      return { content: [], page, size, totalElements: 0, totalPages: 0 };
    }
    const [rows, totalElements] = await this.repository.findAndCount({
      where: {
        villageId,
        ...(landmarkType && { landmarkType }),
        ...((viewer || dataStatus) && { dataStatus: viewer ? DataStatus.VERIFIED : dataStatus }),
      },
      order: field === 'id' ? { id: direction } : { [field]: direction, id: 'ASC' },
      skip,
      take: size,
    });
    return { content: rows.map(LandmarkMapper.toResponse), page, size, totalElements, totalPages: Math.ceil(totalElements / size) };
  }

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
