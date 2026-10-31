import { DataSource } from 'typeorm';

import { AuditService } from '../../src/audit/audit.service';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { ConflictException } from '../../src/common/errors/exceptions/conflict.exception';
import { NearbyPlace } from '../../src/geography/entities/nearby-place.entity';
import { VillageLocation } from '../../src/geography/entities/village-location.entity';
import { NearbyPlaceService } from '../../src/geography/services/nearby-place.service';
import { VillageLocationService } from '../../src/geography/services/village-location.service';
import { createTestDataSource } from '../population/helpers/test-database';

// Real-PostgreSQL checks for the V4 indexes and version column, the PUT
// creation race and the audit trail. Runs only against the *_test database.
describe('geography (PostgreSQL)', () => {
  const PREFIX = 'int-geo';
  let ds: DataSource;
  let audit: AuditService;
  let places: NearbyPlaceService;
  let locations: VillageLocationService;
  let actor: string;
  let hostId: number;
  let otherId: number;
  let thirdId: number;

  const villageFacade = () => ({
    exists: async (id: number) =>
      (await ds.query('SELECT 1 FROM village WHERE id = $1', [id])).length > 0,
    assertExists: async () => undefined,
  });

  const insertVillage = async (suffix: string): Promise<number> =>
    Number(
      (
        await ds.query(
          `INSERT INTO village (slug, name_ar, name_en, governorate_id)
           VALUES ($1, 'قرية', 'Village', 4) RETURNING id`,
          [`${PREFIX}-${suffix}`],
        )
      )[0].id,
    );

  const cleanup = async () => {
    await ds.query(`DELETE FROM audit_log WHERE entity_type IN ('NearbyPlace','VillageLocation')
                     AND user_id IN (SELECT id FROM app_user WHERE username LIKE $1)`, [`${PREFIX}-%`]);
    await ds.query('DELETE FROM village WHERE slug LIKE $1', [`${PREFIX}-%`]);
    await ds.query('DELETE FROM app_user WHERE username LIKE $1', [`${PREFIX}-%`]);
  };

  const body = (over: Record<string, unknown> = {}) => ({
    name: 'Nablus',
    placeType: 'CITY',
    ...over,
  });

  beforeAll(async () => {
    ds = await createTestDataSource([NearbyPlace, VillageLocation, AuditLog]);
    await ds.runMigrations();
    await cleanup();

    actor = String(
      (
        await ds.query(
          `INSERT INTO app_user (username, email, password_hash, role)
           VALUES ($1, $2, 'not-a-real-hash', 'EDITOR') RETURNING id`,
          [`${PREFIX}-editor`, `${PREFIX}-editor@test.local`],
        )
      )[0].id,
    );
    hostId = await insertVillage('host');
    otherId = await insertVillage('other');
    thirdId = await insertVillage('third');

    audit = new AuditService();
    places = new NearbyPlaceService(
      ds,
      ds.getRepository(NearbyPlace),
      audit,
      villageFacade() as never,
    );
    locations = new VillageLocationService(
      ds,
      ds.getRepository(VillageLocation),
      audit,
      villageFacade() as never,
    );
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await cleanup();
      await ds.destroy();
    }
  });

  it('runs against the dedicated test database', async () => {
    const [{ current_database: name }] = await ds.query('SELECT current_database()');
    expect(name).toMatch(/_test$/);
  });

  describe('unique indexes (backstop for duplicates)', () => {
    it('rejects the same linked village twice, in raw SQL too', async () => {
      await places.create(
        hostId,
        body({ name: 'Other village', placeType: 'VILLAGE', nearbyVillageId: otherId }) as never,
        actor,
      );

      await expect(
        places.create(
          hostId,
          body({ name: 'Another name', placeType: 'VILLAGE', nearbyVillageId: otherId }) as never,
          actor,
        ),
      ).rejects.toThrow(/already listed/);

      await expect(
        ds.query(
          `INSERT INTO nearby_place (village_id, nearby_village_id, name, place_type)
           VALUES ($1, $2, 'raw insert', 'VILLAGE')`,
          [hostId, otherId],
        ),
      ).rejects.toMatchObject({
        driverError: { code: '23505', constraint: 'ux_nearby_place_village_nearby' },
      });
    });

    it('rejects the same name and type ignoring case, but allows another type', async () => {
      await places.create(hostId, body({ name: 'Ramallah' }) as never, actor);

      await expect(
        places.create(hostId, body({ name: 'ramallah' }) as never, actor),
      ).rejects.toThrow(/name and type already exists/);

      await expect(
        places.create(
          hostId,
          body({ name: 'Ramallah', placeType: 'VILLAGE' }) as never,
          actor,
        ),
      ).resolves.toMatchObject({ placeType: 'VILLAGE' });
    });

    it('lets two parallel creates through only once', async () => {
      const results = await Promise.allSettled([
        places.create(hostId, body({ name: 'Race', placeType: 'VILLAGE', nearbyVillageId: thirdId }) as never, actor),
        places.create(hostId, body({ name: 'Race two', placeType: 'VILLAGE', nearbyVillageId: thirdId }) as never, actor),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(ConflictException);
    });

    it('allows the same name for a different village', async () => {
      await expect(
        places.create(otherId, body({ name: 'Ramallah' }) as never, actor),
      ).resolves.toBeDefined();
    });
  });

  describe('version column (ADR 003) and audit rows', () => {
    it('conflicts on a stale version and records every change in the audit log', async () => {
      const created = await places.create(
        hostId,
        body({ name: 'Audit target', distanceKm: 7.25 }) as never,
        actor,
      );
      const id = Number(created.id);
      expect(created).toMatchObject({ version: 1, distanceKm: 7.25 });

      const updated = await places.replace(
        hostId,
        id,
        { ...body({ name: 'Audit target', distanceKm: 8 }), version: 1 } as never,
        actor,
      );
      expect(updated).toMatchObject({ version: 2, distanceKm: 8 });

      // second writer still holds version 1
      await expect(
        places.replace(
          hostId,
          id,
          { ...body({ name: 'Audit target', distanceKm: 9 }), version: 1 } as never,
          actor,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(places.delete(hostId, id, 1, actor)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(
        (await ds.query('SELECT version, distance_km FROM nearby_place WHERE id = $1', [id]))[0],
      ).toMatchObject({ version: 2, distance_km: '8.00' });

      await places.delete(hostId, id, 2, actor);

      const rows = await ds.query(
        `SELECT action, user_id, old_value, new_value FROM audit_log
          WHERE entity_type = 'NearbyPlace' AND entity_id = $1 ORDER BY id`,
        [id],
      );
      expect(rows.map((r: { action: string }) => r.action)).toEqual([
        'CREATE',
        'UPDATE',
        'DELETE',
      ]);
      expect(rows.every((r: { user_id: string }) => String(r.user_id) === actor)).toBe(true);
      expect(rows[1].old_value).toMatchObject({ version: 1, distanceKm: 7.25 });
      expect(rows[1].new_value).toMatchObject({ version: 2, distanceKm: 8 });
      expect(rows[2].new_value).toBeNull();
    });

    it('rolls the change back when the audit write fails', async () => {
      const before = (await ds.query('SELECT count(*)::int AS n FROM nearby_place'))[0].n;
      const spy = jest
        .spyOn(audit, 'record')
        .mockRejectedValueOnce(new Error('audit write failed'));

      await expect(
        places.create(hostId, body({ name: 'Never stored' }) as never, actor),
      ).rejects.toThrow('audit write failed');
      spy.mockRestore();

      expect((await ds.query('SELECT count(*)::int AS n FROM nearby_place'))[0].n).toBe(before);
    });
  });

  describe('village location', () => {
    it('returns NUMERIC columns as numbers and rejects a stale version', async () => {
      const first = await locations.put(
        hostId,
        { latitude: 31.904123, longitude: 35.204456, elevationM: 550.5, areaKm2: 12.345 } as never,
        actor,
      );
      expect(first.created).toBe(true);
      expect(first.location).toMatchObject({
        latitude: 31.904123,
        longitude: 35.204456,
        elevationM: 550.5,
        areaKm2: 12.345,
        version: 1,
      });
      expect(await locations.get(hostId)).toMatchObject({ latitude: 31.904123 });

      await locations.put(hostId, { version: 1, description: 'second' } as never, actor);
      await expect(
        locations.put(hostId, { version: 1, description: 'third' } as never, actor),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('lets only one of two first PUTs create the row', async () => {
      const results = await Promise.allSettled([
        locations.put(otherId, { description: 'a' } as never, actor),
        locations.put(otherId, { description: 'b' } as never, actor),
      ]);

      const created = results.filter(
        (r) => r.status === 'fulfilled' && r.value.created,
      );
      expect(created).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
      expect(
        (await ds.query('SELECT count(*)::int AS n FROM village_location WHERE village_id = $1', [otherId]))[0].n,
      ).toBe(1);
    });
  });
});
