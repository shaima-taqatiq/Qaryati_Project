import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { AuditQueryDto } from './dto/audit-query.dto';
import { parseAuditTimestamp } from './dto/audit-timestamp';
import { Role } from '../common/auth/role.enum';

const maximumId = 9223372036854775807n;
export function safeAuditDetails(
  entity: string,
  action: string,
  value: unknown,
): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  if (entity === 'AppUser' && ['CREATE', 'UPDATE'].includes(action)) {
    if (Object.values(Role).includes(input.role as Role))
      output.role = input.role;
    if (typeof input.enabled === 'boolean') output.enabled = input.enabled;
  } else if (
    ['VillageName', 'NameOrigin'].includes(entity) &&
    ['VERIFY', 'REJECT'].includes(action)
  ) {
    if (
      ['PENDING', 'VERIFIED', 'DISPUTED', 'REJECTED'].includes(
        input.dataStatus as string,
      )
    )
      output.dataStatus = input.dataStatus;
    if (
      typeof input.verifiedBy === 'string' &&
      /^[1-9][0-9]{0,18}$/.test(input.verifiedBy) &&
      BigInt(input.verifiedBy) <= maximumId
    )
      output.verifiedBy = input.verifiedBy;
    if (
      typeof input.verifiedAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T/.test(input.verifiedAt) &&
      Number.isFinite(Date.parse(input.verifiedAt))
    )
      output.verifiedAt = new Date(input.verifiedAt).toISOString();
  }
  return Object.keys(output).length ? output : null;
}

@Injectable()
export class AuditReaderService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly repository: Repository<AuditLog>,
  ) {}

  async findAll(query: AuditQueryDto) {
    for (const id of [query.actorUserId, query.entityId]) {
      if (
        id !== undefined &&
        (!/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > maximumId)
      )
        throw new BadRequestException('Invalid audit identifier');
    }
    const from =
      query.from === undefined ? undefined : parseAuditTimestamp(query.from);
    const to =
      query.to === undefined ? undefined : parseAuditTimestamp(query.to);
    if ((query.from !== undefined && !from) || (query.to !== undefined && !to))
      throw new BadRequestException('Invalid audit timestamp');
    if (from && to && from.microseconds > to.microseconds)
      throw new BadRequestException('Date range must start before it ends');
    const builder = this.repository.createQueryBuilder('audit');
    const filters = {
      actorUserId: 'user_id',
      entityType: 'entity_type',
      entityId: 'entity_id',
      action: 'action',
      requestId: 'request_id',
    };
    for (const [name, column] of Object.entries(filters)) {
      const value = query[name as keyof AuditQueryDto];
      if (value !== undefined)
        builder.andWhere(`audit.${column} = :${name}`, { [name]: value });
    }
    if (from)
      builder.andWhere('audit.created_at >= :from', { from: from.timestamp });
    if (to) builder.andWhere('audit.created_at <= :to', { to: to.timestamp });
    const totalElements = await builder.getCount();
    // Cast before pg's global BIGINT parser runs; never hydrate numeric IDs.
    const rows = await builder
      .select([
        'audit.id::text AS "id"',
        'audit.user_id::text AS "userId"',
        'audit.entity_type AS "entityType"',
        'audit.entity_id::text AS "entityId"',
        'audit.action AS "action"',
        'audit.old_value AS "oldValue"',
        'audit.new_value AS "newValue"',
        'audit.request_id AS "requestId"',
        'audit.created_at AS "createdAt"',
      ])
      .orderBy('audit.created_at', 'DESC')
      .addOrderBy('audit.id', 'DESC')
      .offset((query.page - 1) * query.size)
      .limit(query.size)
      .getRawMany();
    const content = rows.map((row) => ({
      id: row.id as string,
      userId: row.userId as string | null,
      entityType: row.entityType as string,
      entityId: row.entityId as string | null,
      action: row.action as string,
      requestId: row.requestId as string | null,
      createdAt: row.createdAt,
      oldValue: safeAuditDetails(row.entityType, row.action, row.oldValue),
      newValue: safeAuditDetails(row.entityType, row.action, row.newValue),
    }));
    return {
      content,
      page: query.page,
      size: query.size,
      totalElements,
      totalPages: Math.ceil(totalElements / query.size),
    };
  }
}
