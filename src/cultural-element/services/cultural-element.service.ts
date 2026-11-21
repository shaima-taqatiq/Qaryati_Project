import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from '../../common/auth/role.enum';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PageResponse } from '../../common/dto/page-response.dto';
import { VillageFacade } from '../../village/facades/village.facade';
import { CulturalElementResponseDto } from '../dto/cultural-element-response.dto';
import { ListCulturalElementsQueryDto } from '../dto/list-cultural-elements-query.dto';
import { CulturalElement } from '../entities/cultural-element.entity';
import { CulturalElementMapper } from '../mappers/cultural-element.mapper';

@Injectable()
export class CulturalElementService {
  constructor(
    @InjectRepository(CulturalElement) private readonly repository: Repository<CulturalElement>,
    private readonly villages: VillageFacade,
  ) {}

  async findAll(villageId: number, query: ListCulturalElementsQueryDto, role: Role): Promise<PageResponse<CulturalElementResponseDto>> {
    const { page, size, category, dataStatus, sort = 'id,asc' } = query;
    const [field, direction = 'asc', extra] = sort.split(',');
    const order = direction.toUpperCase();
    if (!['id', 'name', 'createdAt'].includes(field) || extra !== undefined || (order !== 'ASC' && order !== 'DESC')) {
      throw new BadRequestException('Invalid sort field or direction');
    }
    const skip = (page - 1) * size;
    if (!Number.isSafeInteger(skip)) throw new BadRequestException('Page exceeds the supported range');

    await this.villages.assertExists(villageId);
    const visibleStatus = role === Role.VIEWER ? DataStatus.VERIFIED : dataStatus;
    if (dataStatus && dataStatus !== visibleStatus) {
      return { content: [], page, size, totalElements: 0, totalPages: 0 };
    }
    const [rows, totalElements] = await this.repository.findAndCount({
      where: { villageId, ...(category && { category }), ...(visibleStatus && { dataStatus: visibleStatus }) },
      order: field === 'id' ? { id: order } : { [field]: order, id: 'ASC' },
      skip,
      take: size,
    });
    return { content: rows.map(CulturalElementMapper.toResponse), page, size, totalElements,
      totalPages: Math.ceil(totalElements / size) };
  }

  async findOne(villageId: number, id: number, role: Role) {
    const row = await this.repository.findOneBy({
      villageId, id,
      ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }),
    });
    if (!row) throw new ResourceNotFoundException('Cultural element not found');
    return CulturalElementMapper.toResponse(row);
  }
}
