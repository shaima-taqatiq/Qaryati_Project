import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  requestContext,
  validatedRequestId,
} from '../common/context/request-context';

import { AuditAction, AuditLog } from './entities/audit-log.entity';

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
      // The active HTTP context is authoritative: caller input cannot break correlation.
      // Background/service callers may supply an explicit safe ID when no context exists.
      requestId:
        validatedRequestId(requestContext.getStore()?.requestId) ??
        validatedRequestId(input.requestId),
    });

    return repository.save(log);
  }
}
