import { NotFoundException } from '@nestjs/common';

import { NearbyPlace } from '../entities/nearby-place.entity';
import { VillageLocation } from '../entities/village-location.entity';

// In-memory stand-in for the two geography tables, the entity manager and the
// audit service. It mimics only what the services use (criteria matching,
// "version + 1" / "now()" patches, transaction rollback). Real constraint and
// locking behavior is covered by the PostgreSQL integration test.
type Row = VillageLocation | NearbyPlace;
type EntityClass = typeof VillageLocation | typeof NearbyPlace;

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

export class FakeGeographyDb {
  locations: VillageLocation[] = [];
  places: NearbyPlace[] = [];
  audits: FakeAudit[] = [];
  villages = new Set<number>([1, 2, 3]);
  failAudit = false;
  // error thrown by the next save()
  failNextSave: Error | null = null;
  private nextPlaceId = 1;

  private rows(entity: EntityClass): Row[] {
    return entity === VillageLocation ? this.locations : this.places;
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
      insert: jest.fn(async (values: Partial<Row>) => {
        if (entity !== VillageLocation) throw new Error('Only location inserts are modeled');
        const villageId = (values as Partial<VillageLocation>).villageId;
        if (rows().some((row) => this.matches(row, { villageId }))) {
          throw uniqueViolationError('village_location_pkey');
        }
        rows().push(Object.assign(new VillageLocation(), values, {
          version: 1,
          updatedAt: new Date(),
        }));
        return { identifiers: [{ villageId }], generatedMaps: [], raw: [] };
      }),
      save: jest.fn(async (row: Row) => {
        if (this.failNextSave) {
          const error = this.failNextSave;
          this.failNextSave = null;
          throw error;
        }
        if (entity === NearbyPlace) {
          (row as NearbyPlace).id = this.nextPlaceId++;
        }
        row.version = 1;
        row.updatedAt = new Date();
        if (entity === NearbyPlace) (row as NearbyPlace).createdAt = row.updatedAt;
        rows().push(this.clone(row));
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
        const before = rows().length;
        const kept = rows().filter((r) => !this.matches(r, criteria));
        if (entity === VillageLocation) this.locations = kept as VillageLocation[];
        else this.places = kept as NearbyPlace[];
        return { affected: before - kept.length };
      }),
    };
  }

  readonly locationRepo = this.repo(VillageLocation);
  readonly placeRepo = this.repo(NearbyPlace);

  readonly manager = {
    getRepository: jest.fn((entity: EntityClass) =>
      entity === VillageLocation ? this.locationRepo : this.placeRepo,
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
        const locations = this.locations.map((r) => this.clone(r));
        const places = this.places.map((r) => this.clone(r));
        const audits = [...this.audits];
        try {
          return await work(this.manager);
        } catch (error) {
          this.locations = locations;
          this.places = places;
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

  seedLocation(over: Partial<VillageLocation> = {}): VillageLocation {
    const row = Object.assign(new VillageLocation(), {
      villageId: '1',
      latitude: 31.9,
      longitude: 35.2,
      description: 'on a hill',
      elevationM: 550,
      areaKm2: 12.5,
      geocodeProvider: null,
      geocodedAt: null,
      updatedBy: '5',
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      version: 1,
      ...over,
    });
    this.locations.push(row);
    return this.clone(row);
  }

  seedPlace(over: Partial<NearbyPlace> = {}): NearbyPlace {
    const row = Object.assign(new NearbyPlace(), {
      id: this.nextPlaceId++,
      villageId: '1',
      nearbyVillageId: null,
      name: 'Nablus',
      placeType: 'CITY',
      distanceKm: 10,
      direction: 'N',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      version: 1,
      ...over,
    });
    this.places.push(row);
    return this.clone(row);
  }
}
