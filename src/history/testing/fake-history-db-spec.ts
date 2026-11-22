import { NotFoundException } from '@nestjs/common';

import { DataStatus } from '../../common/verification/data-status.enum';
import { HistoricalEvent } from '../entities/historical-event.entity';
import { HistoricalOverview } from '../entities/historical-overview.entity';

// In-memory stand-in for the two history tables, the entity manager, the
// audit service and the village/source facades. It mimics only what the
// services use (criteria matching, "version + 1" / "now()" patches,
// transaction rollback). Real constraint and locking behavior is covered by
// the PostgreSQL integration test.
type Row = HistoricalOverview | HistoricalEvent;
type EntityClass = typeof HistoricalOverview | typeof HistoricalEvent;

export interface FakeAudit {
  userId: string;
  entityType: string;
  entityId: string;
  action: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  requestId: string | null;
}

export const uniqueViolationError = (constraint?: string) =>
  Object.assign(new Error('duplicate key value'), {
    driverError: { code: '23505', constraint },
  });

export class FakeHistoryDb {
  overviews: HistoricalOverview[] = [];
  events: HistoricalEvent[] = [];
  audits: FakeAudit[] = [];
  villages = new Set<number>([1, 2]);
  sources = new Set<number>([10, 11]);
  failAudit = false;
  // error thrown by the next insert()
  failNextInsert: Error | null = null;
  private nextEventId = 1;

  private rows(entity: EntityClass): Row[] {
    return entity === HistoricalOverview ? this.overviews : this.events;
  }

  private matches(row: Row, where: Record<string, unknown>) {
    return Object.entries(where).every(
      ([key, value]) =>
        String((row as unknown as Record<string, unknown>)[key]) ===
        String(value),
    );
  }

  private clone<T extends Row>(row: T): T {
    return Object.assign(Object.create(Object.getPrototypeOf(row)), row);
  }

  private stamp(row: Row) {
    row.version = 1;
    row.createdAt = row.updatedAt = new Date();
  }

  repo(entity: EntityClass) {
    const rows = () => this.rows(entity);
    return {
      findOne: jest.fn(async (opts: { where: Record<string, unknown> }) => {
        const row = rows().find((r) => this.matches(r, opts.where));
        return row ? this.clone(row) : null;
      }),
      findOneByOrFail: jest.fn(async (where: Record<string, unknown>) => {
        const row = rows().find((r) => this.matches(r, where));
        if (!row) throw new Error('not found');
        return this.clone(row);
      }),
      create: jest.fn((v: Partial<Row>) =>
        Object.assign(new (entity as new () => Row)(), v),
      ),
      insert: jest.fn(async (values: Partial<HistoricalOverview>) => {
        if (this.failNextInsert) {
          const error = this.failNextInsert;
          this.failNextInsert = null;
          throw error;
        }
        if (this.overviews.some((r) => r.villageId === values.villageId)) {
          throw uniqueViolationError('historical_overview_pkey');
        }
        const row = Object.assign(new HistoricalOverview(), values);
        this.stamp(row);
        this.overviews.push(row);
        return { identifiers: [], generatedMaps: [], raw: [] };
      }),
      save: jest.fn(async (row: HistoricalEvent) => {
        row.id = this.nextEventId++;
        this.stamp(row);
        this.events.push(this.clone(row));
        return row;
      }),
      update: jest.fn(
        async (
          criteria: Record<string, unknown>,
          patch: Record<string, unknown>,
        ) => {
          const row = rows().find((r) => this.matches(r, criteria));
          if (!row) return { affected: 0 };
          for (const [key, value] of Object.entries(patch)) {
            if (typeof value === 'function') {
              if (key === 'version') row.version = Number(row.version) + 1;
              else (row as unknown as Record<string, unknown>)[key] = new Date();
            } else {
              (row as unknown as Record<string, unknown>)[key] = value;
            }
          }
          return { affected: 1 };
        },
      ),
      delete: jest.fn(async (criteria: Record<string, unknown>) => {
        const before = this.events.length;
        this.events = this.events.filter((r) => !this.matches(r, criteria));
        return { affected: before - this.events.length };
      }),
    };
  }

  readonly overviewRepo = this.repo(HistoricalOverview);
  readonly eventRepo = this.repo(HistoricalEvent);

  readonly manager = {
    getRepository: jest.fn((entity: EntityClass) =>
      entity === HistoricalOverview ? this.overviewRepo : this.eventRepo,
    ),
  };

  readonly auditService = {
    record: jest.fn(async (_manager: unknown, input: FakeAudit) => {
      if (this.failAudit) throw new Error('audit write failed');
      this.audits.push(input);
      return {};
    }),
  };

  // A transaction that rolls the fake tables and audit trail back on error.
  readonly dataSource = {
    transaction: jest.fn(
      async <T>(work: (manager: unknown) => Promise<T>): Promise<T> => {
        const overviews = this.overviews.map((r) => this.clone(r));
        const events = this.events.map((r) => this.clone(r));
        const audits = [...this.audits];
        try {
          return await work(this.manager);
        } catch (error) {
          this.overviews = overviews;
          this.events = events;
          this.audits = audits;
          throw error;
        }
      },
    ),
  };

  readonly villageFacade = {
    exists: jest.fn(async (id: number) => this.villages.has(Number(id))),
    assertExists: jest.fn(async (id: number) => {
      if (!this.villages.has(Number(id))) {
        throw new NotFoundException('Village not found');
      }
    }),
  };

  readonly sourceFacade = {
    exists: jest.fn(async (id: number) => this.sources.has(Number(id))),
  };

  seedOverview(over: Partial<HistoricalOverview> = {}): HistoricalOverview {
    const row = Object.assign(new HistoricalOverview(), {
      villageId: '1',
      overview: 'Founded in the Mamluk period.',
      sourceId: '10',
      dataStatus: DataStatus.PENDING,
      createdBy: '5',
      updatedBy: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      verifiedBy: null,
      verifiedAt: null,
      version: 1,
      ...over,
    });
    this.overviews.push(row);
    return this.clone(row);
  }

  seedEvent(over: Partial<HistoricalEvent> = {}): HistoricalEvent {
    const row = Object.assign(new HistoricalEvent(), {
      id: this.nextEventId++,
      villageId: '1',
      yearFrom: 1917,
      yearTo: 1918,
      title: 'Battle nearby',
      description: null,
      sourceId: '10',
      dataStatus: DataStatus.PENDING,
      createdBy: '5',
      updatedBy: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      verifiedBy: null,
      verifiedAt: null,
      version: 1,
      ...over,
    });
    this.events.push(row);
    return this.clone(row);
  }
}
