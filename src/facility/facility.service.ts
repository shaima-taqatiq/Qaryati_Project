import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { requestContext } from '../common/context/request-context';
import { CreateFacilityDto } from './dto/create-facility.dto';
import { UpdateFacilityDto } from './dto/update-facility.dto';
import { PageResponse } from '../common/dto/page-response.dto';
import { FacilityResponseDto } from './dto/facility-response.dto';
import { ListFacilitiesQueryDto } from './dto/list-facilities-query.dto';
import { VillageFacade } from '../village/facades/village.facade';
import { Facility } from './entities/facility.entity';
import { FacilityMapper } from './mappers/facility.mapper';

@Injectable()
export class FacilityService {
  constructor(
    @InjectRepository(Facility) private readonly facilities: Repository<Facility>,
    private readonly villages: VillageFacade,
    private readonly audit: AuditService,
  ) {}

  private writeRequestId() {
    const requestId = requestContext.getStore()?.requestId ?? null;
    if (requestId !== null && Array.from(requestId).length > 64) {
      throw new BadRequestException('X-Request-Id must be at most 64 characters');
    }
    if (requestId !== null && (!requestId.trim() || /[\u0000-\u001f\u007f-\u009f]/u.test(requestId))) {
      throw new BadRequestException('X-Request-Id must be nonblank and contain no control characters');
    }
    return requestId;
  }

  async create(villageId: number, dto: CreateFacilityDto, actorId: string) {
    const requestId = this.writeRequestId();
    const createdBy = Number(actorId);
    if (!Number.isSafeInteger(createdBy) || createdBy < 1) {
      throw new InternalServerErrorException('Unrepresentable creator ID');
    }
    await this.villages.assertExists(villageId);
    return this.facilities.manager.transaction(async manager => {
      const repo = manager.getRepository(Facility);
      const saved = await repo.save(repo.create({
        villageId, facilityType: dto.facilityType, name: dto.name, description: dto.description ?? null,
        createdBy,
      }));
      const facility = FacilityMapper.toResponse(saved);
      await this.recordAudit(manager, actorId, requestId, AuditAction.CREATE, facility.id, null, facility);
      return facility;
    });
  }

  private async lockCurrent(repo: Repository<Facility>, villageId: number, id: number, version: number) {
    const row = await repo.findOne({ where: { villageId, id }, lock: { mode: 'pessimistic_write' } });
    if (!row) throw new NotFoundException('Facility not found');
    const current = FacilityMapper.toResponse(row);
    if (current.version !== version) throw new ConflictException('Facility was modified; reload and retry');
    return current;
  }

  async replace(villageId: number, id: number, dto: UpdateFacilityDto, actorId: string) {
    const requestId = this.writeRequestId();
    await this.villages.assertExists(villageId);
    return this.facilities.manager.transaction(async manager => {
      const repo = manager.getRepository(Facility);
      const before = await this.lockCurrent(repo, villageId, id, dto.version);
      const description = dto.description ?? null;
      if (dto.facilityType === before.facilityType && dto.name === before.name && description === before.description) {
        return before;
      }
      if (before.version === Number.MAX_SAFE_INTEGER) throw new ConflictException('facility version cannot be incremented');
      const update = await repo.update({ villageId, id, version: dto.version }, {
        facilityType: dto.facilityType, name: dto.name, description, version: before.version + 1,
      });
      if (update.affected !== 1) throw new ConflictException('Facility was modified; reload and retry');
      const after = FacilityMapper.toResponse(await repo.findOneByOrFail({ villageId, id }));
      await this.recordAudit(manager, actorId, requestId, AuditAction.UPDATE, id, before, after);
      return after;
    });
  }

  async remove(villageId: number, id: number, version: number, actorId: string) {
    const requestId = this.writeRequestId();
    await this.villages.assertExists(villageId);
    await this.facilities.manager.transaction(async manager => {
      const repo = manager.getRepository(Facility);
      const before = await this.lockCurrent(repo, villageId, id, version);
      const deletion = await repo.delete({ villageId, id, version });
      if (deletion.affected !== 1) throw new ConflictException('Facility was modified; reload and retry');
      await this.recordAudit(manager, actorId, requestId, AuditAction.DELETE, id, before, null);
    });
  }

  private recordAudit(manager: EntityManager, actorId: string, requestId: string | null, action: AuditAction,
    id: number, before: FacilityResponseDto | null, after: FacilityResponseDto | null) {
    return this.audit.record(manager, {
      userId: String(actorId), entityType: 'Facility', entityId: String(id), action,
      oldValue: before && { ...before }, newValue: after && { ...after }, requestId,
    });
  }

  async findAll(villageId: number, query: ListFacilitiesQueryDto): Promise<PageResponse<FacilityResponseDto>> {
    const { page, size, facilityType, sort } = query;
    const skip = (page - 1) * size;
    if (!Number.isSafeInteger(skip)) throw new BadRequestException('Pagination offset exceeds the safe integer range');
    await this.villages.assertExists(villageId);

    const [field, direction] = sort.split(',');
    const order = direction === 'desc' ? 'DESC' : 'ASC';
    const [rows, totalElements] = await this.facilities.findAndCount({
      where: facilityType === undefined ? { villageId } : { villageId, facilityType },
      order: field === 'id' ? { id: order } : { [field]: order, id: 'ASC' },
      skip, take: size,
    });
    return { content: rows.map(FacilityMapper.toResponse), page, size, totalElements,
      totalPages: Math.ceil(totalElements / size) };
  }

  async findOne(villageId: number, id: number) {
    await this.villages.assertExists(villageId);
    const facility = await this.facilities.findOneBy({ villageId, id });
    if (!facility) throw new NotFoundException('Facility not found');
    return FacilityMapper.toResponse(facility);
  }
}
