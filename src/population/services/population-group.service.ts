import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '../../audit/entities/audit-log.entity';
import { requestContext } from '../../common/context/request-context';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationRecord } from '../entities/population-record.entity';

const ENTITY_TYPE = 'PopulationRecord';

export interface StatusTrigger {
  entityId: number | string;
  operation: string;
}

export interface AuditMeta {
  operation: string;
  reason?: string | null;
  [key: string]: unknown;
}

const asId = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined ? null : String(value);

const asIso = (value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : new Date(value as string | Date).toISOString();

// Everything that mutates population records of one (village, year) goes
// through here, so that locking, status recalculation and auditing are
// implemented once.
//
// Locking protocol (every mutation, in this order):
//   1. read the record's immutable (village, year) key without a lock
//      (id-addressed operations only; safe because both never change),
//   2. take the transaction-scoped advisory lock on (village, year),
//   3. read the whole group with row locks and re-find the target in it,
//   4. policy checks and writes, 5. audit rows, all in the same transaction.
@Injectable()
export class PopulationGroupService {
  constructor(private readonly auditService: AuditService) {}

  // Lock + load for an operation that has no record yet (create).
  async openForYear(
    manager: EntityManager,
    villageId: number,
    year: number,
  ): Promise<PopulationRecord[]> {
    // ponytail: village.id is BIGINT but this lock takes int4 keys, so ids are
    // folded into int4 (unchanged below 2^31). Folded ids may share a lock:
    // that only adds waiting, never lost exclusion. Use a single bigint key
    // (e.g. hashtextextended) if villages above 2^31 become common.
    await manager.query(
      'SELECT pg_advisory_xact_lock(($1::bigint % 2147483648)::int, $2)',
      [villageId, year],
    );

    // All statuses, REJECTED included: a rejected target must still be found.
    return manager.getRepository(PopulationRecord).find({
      where: { villageId: String(villageId), referenceYear: year },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  // Lock + load for an id-addressed operation. The record is re-read under
  // the lock, so a record deleted in the meantime is a 404.
  async openForRecord(
    manager: EntityManager,
    villageId: number,
    id: number,
  ): Promise<{ target: PopulationRecord; group: PopulationRecord[] }> {
    const key = await manager.getRepository(PopulationRecord).findOne({
      where: { id, villageId: String(villageId) },
      select: { id: true, referenceYear: true },
    });
    if (!key) {
      throw new ResourceNotFoundException('Population record not found');
    }

    const group = await this.openForYear(
      manager,
      villageId,
      key.referenceYear,
    );
    const target = group.find((r) => String(r.id) === String(id));
    if (!target) {
      throw new ResourceNotFoundException('Population record not found');
    }

    return { target, group };
  }

  // Fresh copy of a record this transaction has just written.
  async reload(
    manager: EntityManager,
    villageId: number,
    id: number,
  ): Promise<PopulationRecord> {
    const record = await manager.getRepository(PopulationRecord).findOne({
      where: { id, villageId: String(villageId) },
    });
    if (!record) {
      throw new ResourceNotFoundException('Population record not found');
    }
    return record;
  }

  // The records that take part in conflict detection.
  static active(group: PopulationRecord[]): PopulationRecord[] {
    return group.filter((r) => r.dataStatus !== DataStatus.REJECTED);
  }

  // Derived statuses that differ from the stored ones, minus the record the
  // caller writes itself (matched by reference, or by id once it has one).
  static changes<T extends { id: number; dataStatus: DataStatus }>(
    derived: { record: T; status: DataStatus }[],
    except: T,
  ): { record: T; status: DataStatus }[] {
    return derived.filter(
      ({ record, status }) =>
        record.dataStatus !== status &&
        record !== except &&
        !(except.id != null && String(record.id) === String(except.id)),
    );
  }

  // Writes automated PENDING <-> DISPUTED changes. They never touch
  // updated_by, reviewer fields or VERIFIED/REJECTED records.
  async applyStatuses(
    manager: EntityManager,
    actorId: string,
    changes: { record: PopulationRecord; status: DataStatus }[],
    trigger: StatusTrigger,
  ): Promise<void> {
    const repo = manager.getRepository(PopulationRecord);

    for (const { record, status } of changes) {
      await repo.update(
        { id: record.id },
        {
          dataStatus: status,
          version: () => '"version" + 1',
          updatedAt: () => 'now()',
        },
      );

      await this.audit(
        manager,
        actorId,
        record.id,
        AuditAction.UPDATE,
        record,
        Object.assign(new PopulationRecord(), record, {
          dataStatus: status,
          version: Number(record.version) + 1,
        }),
        { operation: 'RECOMPUTE', trigger },
      );
    }
  }

  audit(
    manager: EntityManager,
    actorId: string,
    entityId: number | string,
    action: AuditAction,
    before: PopulationRecord | null,
    after: PopulationRecord | null,
    meta?: AuditMeta,
  ) {
    return this.auditService.record(manager, {
      userId: String(actorId),
      entityType: ENTITY_TYPE,
      entityId: String(entityId),
      action,
      oldValue: before && PopulationGroupService.snapshot(before),
      newValue:
        after && {
          ...PopulationGroupService.snapshot(after),
          ...(meta && { _meta: meta }),
        },
      requestId: requestContext.getStore()?.requestId ?? null,
    });
  }

  // Full audit snapshot: content, provenance, people and timestamps.
  static snapshot(r: PopulationRecord): Record<string, unknown> {
    return {
      villageId: asId(r.villageId),
      populationValue: r.populationValue,
      referenceYear: r.referenceYear,
      referenceDate: r.referenceDate ?? null,
      sourceId: asId(r.sourceId),
      note: r.note ?? null,
      dataStatus: r.dataStatus,
      createdBy: asId(r.createdBy),
      updatedBy: asId(r.updatedBy),
      verifiedBy: asId(r.verifiedBy),
      verifiedAt: asIso(r.verifiedAt),
      reviewedBy: asId(r.reviewedBy),
      reviewedAt: asIso(r.reviewedAt),
      reviewReason: r.reviewReason ?? null,
      version: Number(r.version),
    };
  }
}
