import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { requestContext } from '../common/context/request-context';
import { CreateEconomicActivityDto } from './dto/create-economic-activity.dto';
import { UpdateEconomicActivityDto } from './dto/update-economic-activity.dto';
import { PageResponse } from '../common/dto/page-response.dto';
import { EconomicActivityResponseDto } from './dto/economic-activity-response.dto';
import { ListEconomicActivitiesQueryDto } from './dto/list-economic-activities-query.dto';
import { VillageFacade } from '../village/facades/village.facade';
import { EconomicActivity } from './entities/economic-activity.entity';
import { EconomicActivityMapper } from './mappers/economic-activity.mapper';

@Injectable()
export class EconomicActivityService {
  constructor(
    @InjectRepository(EconomicActivity) private readonly activities: Repository<EconomicActivity>,
    private readonly villages: VillageFacade,
    private readonly audit: AuditService,
  ) {}

  private writeRequestId() {
    const requestId = requestContext.getStore()?.requestId ?? null;
    if (requestId !== null && Array.from(requestId).length > 64) {
      throw new BadRequestException('X-Request-Id must be at most 64 characters');
    }
    return requestId;
  }

  async create(villageId: number, dto: CreateEconomicActivityDto, actorId: string) {
    const requestId = this.writeRequestId();
    const createdBy = Number(actorId);
    if (!Number.isSafeInteger(createdBy) || createdBy < 1) {
      throw new InternalServerErrorException('Unrepresentable creator ID');
    }
    await this.villages.assertExists(villageId);
    return this.activities.manager.transaction(async manager => {
      const repo = manager.getRepository(EconomicActivity);
      const saved = await repo.save(repo.create({
        villageId, category: dto.category, name: dto.name, description: dto.description ?? null,
        createdBy,
      }));
      const activity = EconomicActivityMapper.toResponse(saved);
      await this.recordAudit(manager, actorId, requestId, AuditAction.CREATE, activity.id, null, activity);
      return activity;
    });
  }

  private async lockCurrent(repo: Repository<EconomicActivity>, villageId: number, id: number, version: number) {
    const row = await repo.findOne({ where: { villageId, id }, lock: { mode: 'pessimistic_write' } });
    if (!row) throw new NotFoundException('Economic activity not found');
    const current = EconomicActivityMapper.toResponse(row);
    if (current.version !== version) throw new ConflictException('Economic activity was modified; reload and retry');
    return current;
  }

  async replace(villageId: number, id: number, dto: UpdateEconomicActivityDto, actorId: string) {
    const requestId = this.writeRequestId();
    await this.villages.assertExists(villageId);
    return this.activities.manager.transaction(async manager => {
      const repo = manager.getRepository(EconomicActivity);
      const before = await this.lockCurrent(repo, villageId, id, dto.version);
      const description = dto.description ?? null;
      if (dto.category === before.category && dto.name === before.name && description === before.description) {
        return before;
      }
      if (before.version === Number.MAX_SAFE_INTEGER) throw new ConflictException('Activity version cannot be incremented');
      const update = await repo.update({ villageId, id, version: dto.version }, {
        category: dto.category, name: dto.name, description, version: before.version + 1,
      });
      if (update.affected !== 1) throw new ConflictException('Economic activity was modified; reload and retry');
      const after = EconomicActivityMapper.toResponse(await repo.findOneByOrFail({ villageId, id }));
      await this.recordAudit(manager, actorId, requestId, AuditAction.UPDATE, id, before, after);
      return after;
    });
  }

  async remove(villageId: number, id: number, version: number, actorId: string) {
    const requestId = this.writeRequestId();
    await this.villages.assertExists(villageId);
    await this.activities.manager.transaction(async manager => {
      const repo = manager.getRepository(EconomicActivity);
      const before = await this.lockCurrent(repo, villageId, id, version);
      const deletion = await repo.delete({ villageId, id, version });
      if (deletion.affected !== 1) throw new ConflictException('Economic activity was modified; reload and retry');
      await this.recordAudit(manager, actorId, requestId, AuditAction.DELETE, id, before, null);
    });
  }

  private recordAudit(manager: EntityManager, actorId: string, requestId: string | null, action: AuditAction,
    id: number, before: EconomicActivityResponseDto | null, after: EconomicActivityResponseDto | null) {
    return this.audit.record(manager, {
      userId: String(actorId), entityType: 'EconomicActivity', entityId: String(id), action,
      oldValue: before && { ...before }, newValue: after && { ...after }, requestId,
    });
  }

  async findAll(villageId: number, query: ListEconomicActivitiesQueryDto): Promise<PageResponse<EconomicActivityResponseDto>> {
    const { page, size, category, sort } = query;
    const skip = (page - 1) * size;
    if (!Number.isSafeInteger(skip)) throw new BadRequestException('Pagination offset exceeds the safe integer range');
    await this.villages.assertExists(villageId);

    const [field, direction] = sort.split(',');
    const order = direction === 'desc' ? 'DESC' : 'ASC';
    const [rows, totalElements] = await this.activities.findAndCount({
      where: category === undefined ? { villageId } : { villageId, category },
      order: field === 'id' ? { id: order } : { [field]: order, id: 'ASC' },
      skip, take: size,
    });
    return { content: rows.map(EconomicActivityMapper.toResponse), page, size, totalElements,
      totalPages: Math.ceil(totalElements / size) };
  }

  async findOne(villageId: number, id: number) {
    await this.villages.assertExists(villageId);
    const activity = await this.activities.findOneBy({ villageId, id });
    if (!activity) throw new NotFoundException('Economic activity not found');
    return EconomicActivityMapper.toResponse(activity);
  }
}
