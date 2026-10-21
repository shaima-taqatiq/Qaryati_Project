
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import {
  AuditAction,
  AuditLog,
} from './entities/audit-log.entity';

export interface CreateAuditLogInput {
  userId: string | null;
  entityType: string;
  entityId: string | null;
  action: AuditAction;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  requestId?: string | null;
}

@Injectable()
export class AuditService {
  async record(
    manager: EntityManager,
    input: CreateAuditLogInput,
  ): Promise<AuditLog> {
    const repository = manager.getRepository(AuditLog);

    const log = repository.create({
      userId: input.userId,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      oldValue: input.oldValue ?? null,
      newValue: input.newValue ?? null,
      requestId: input.requestId ?? null,
    });

    return repository.save(log);
  }
}
