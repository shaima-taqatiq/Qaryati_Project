import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationRecord } from '../entities/population-record.entity';
import { PopulationGroupService } from '../services/population-group.service';

// In-memory stand-in for the population_record table, the entity manager and
// the audit service, so unit tests can assert the resulting state. It mimics
// only what the services use: id/villageId/version criteria on update,
// "version + 1" and "now()" patches, and transaction rollback on error.
// (The real locking and rollback behavior is covered by the PostgreSQL
// integration tests.)
export interface FakeAudit {
  userId: string;
  entityType: string;
  entityId: string;
  action: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  requestId: string | null;
}

export const DEFAULT_YEAR = 2020;

export class FakePopulationDb {
  rows: PopulationRecord[] = [];
  audits: FakeAudit[] = [];
  log: string[] = [];
  failAudit = false;
  private nextId = 1;

  readonly repo = {
    find: jest.fn(
      async (opts: { where: Partial<PopulationRecord> }): Promise<PopulationRecord[]> => {
        this.log.push('find');
        return this.rows
          .filter((r) => this.matches(r, opts.where))
          .sort((a, b) => a.id - b.id)
          .map((r) => this.clone(r));
      },
    ),
    findOne: jest.fn(
      async (opts: { where: Partial<PopulationRecord> }): Promise<PopulationRecord | null> => {
        this.log.push('findOne');
        const row = this.rows.find((r) => this.matches(r, opts.where));
        return row ? this.clone(row) : null;
      },
    ),
    create: jest.fn((v: Partial<PopulationRecord>) =>
      Object.assign(new PopulationRecord(), v),
    ),
    save: jest.fn(async (entity: PopulationRecord) => {
      entity.id = this.nextId++;
      entity.version = 1;
      entity.createdAt = new Date();
      entity.updatedAt = entity.createdAt;
      this.rows.push(this.clone(entity));
      this.log.push(`save:${entity.id}`);
      return entity;
    }),
    update: jest.fn(
      async (
        criteria: Partial<PopulationRecord>,
        patch: Record<string, unknown>,
      ) => {
        const row = this.rows.find((r) => this.matches(r, criteria));
        if (!row) {
          return { affected: 0 };
        }
        for (const [key, value] of Object.entries(patch)) {
          if (typeof value === 'function') {
            if (key === 'version') row.version = Number(row.version) + 1;
            else (row as unknown as Record<string, unknown>)[key] = new Date();
          } else {
            (row as unknown as Record<string, unknown>)[key] = value;
          }
        }
        this.log.push(`update:${row.id}`);
        return { affected: 1 };
      },
    ),
    delete: jest.fn(async (criteria: Partial<PopulationRecord>) => {
      const before = this.rows.length;
      this.rows = this.rows.filter((r) => !this.matches(r, criteria));
      this.log.push(`delete:${criteria.id}`);
      return { affected: before - this.rows.length };
    }),
  };

  readonly manager = {
    getRepository: jest.fn(() => this.repo),
    query: jest.fn(async (_sql: string, params: (string | number)[]) => {
      this.log.push(`lock:${params[0]}:${params[1]}`);
      return [];
    }),
  };

  readonly auditService = {
    record: jest.fn(async (_manager: unknown, input: FakeAudit) => {
      if (this.failAudit) {
        throw new Error('audit write failed');
      }
      this.audits.push(input);
      this.log.push(`audit:${input.action}:${input.entityId}`);
      return {};
    }),
  };

  // A transaction that rolls the fake table and audit trail back on error.
  readonly dataSource = {
    transaction: jest.fn(
      async <T>(work: (manager: unknown) => Promise<T>): Promise<T> => {
        const rows = this.rows.map((r) => this.clone(r));
        const audits = [...this.audits];
        try {
          return await work(this.manager);
        } catch (error) {
          this.rows = rows;
          this.audits = audits;
          throw error;
        }
      },
    ),
  };

  readonly groups = new PopulationGroupService(this.auditService as never);

  seed(overrides: Partial<PopulationRecord> = {}): PopulationRecord {
    const row = Object.assign(new PopulationRecord(), {
      id: this.nextId++,
      villageId: '1',
      populationValue: 1000,
      referenceYear: DEFAULT_YEAR,
      referenceDate: null,
      sourceId: '10',
      note: null,
      dataStatus: DataStatus.PENDING,
      createdBy: '7',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      updatedBy: null,
      verifiedBy: null,
      verifiedAt: null,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      version: 1,
      ...overrides,
    });
    this.rows.push(row);
    return this.clone(row);
  }

  row(id: number): PopulationRecord {
    const row = this.rows.find((r) => r.id === id);
    if (!row) throw new Error(`no row ${id}`);
    return row;
  }

  statuses(): Record<number, DataStatus> {
    return Object.fromEntries(this.rows.map((r) => [r.id, r.dataStatus]));
  }

  private matches(row: PopulationRecord, where: Partial<PopulationRecord>) {
    return Object.entries(where).every(
      ([key, value]) =>
        String((row as unknown as Record<string, unknown>)[key]) ===
        String(value),
    );
  }

  private clone(row: PopulationRecord): PopulationRecord {
    return Object.assign(new PopulationRecord(), row);
  }
}
