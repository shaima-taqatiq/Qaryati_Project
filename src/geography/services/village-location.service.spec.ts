import { NotFoundException } from '@nestjs/common';

import { AuditAction } from '../../audit/entities/audit-log.entity';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import {
  FakeGeographyDb,
  uniqueViolationError,
} from '../testing/fake-geography-db-spec';
import { VillageLocationService } from './village-location.service';

const ACTOR = '2';
const OTHER = '3';

describe('VillageLocationService', () => {
  let db: FakeGeographyDb;
  let service: VillageLocationService;

  beforeEach(() => {
    db = new FakeGeographyDb();
    service = new VillageLocationService(
      db.dataSource as never,
      db.locationRepo as never,
      db.auditService as never,
      db.villageFacade as never,
    );
  });

  const full = {
    latitude: 31.9041,
    longitude: 35.2044,
    description: 'on a ridge',
    elevationM: 550.5,
    areaKm2: 12.345,
  };

  describe('get', () => {
    it('returns 404 for an unknown village', async () => {
      await expect(service.get(99)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns 404 when the village has no location yet', async () => {
      await expect(service.get(1)).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it('returns the location with numeric values', async () => {
      db.seedLocation();

      expect(await service.get(1)).toMatchObject({
        villageId: '1',
        latitude: 31.9,
        longitude: 35.2,
        elevationM: 550,
        areaKm2: 12.5,
        version: 1,
      });
    });
  });

  describe('put: creation', () => {
    it('creates the location and reports created=true', async () => {
      const { created, location } = await service.put(1, full as never, ACTOR);

      expect(created).toBe(true);
      expect(location).toMatchObject({
        villageId: '1',
        ...full,
        updatedBy: ACTOR,
        geocodeProvider: null,
        geocodedAt: null,
        version: 1,
      });
      expect(db.locations).toHaveLength(1);
      expect(db.locationRepo.insert).toHaveBeenCalledTimes(1);
      expect(db.locationRepo.save).not.toHaveBeenCalled();
      expect(db.locationRepo.findOneByOrFail).toHaveBeenCalledWith({ villageId: '1' });
    });

    it('stores omitted fields as null (full replacement semantics)', async () => {
      const { location } = await service.put(1, { latitude: 1, longitude: 2 } as never, ACTOR);

      expect(location).toMatchObject({
        description: null,
        elevationM: null,
        areaKm2: null,
      });
    });

    it('an empty body creates an all-null location', async () => {
      const { location } = await service.put(1, {} as never, ACTOR);

      expect(location).toMatchObject({ latitude: null, longitude: null });
    });

    it('rejects a version when nothing exists yet (409)', async () => {
      await expect(
        service.put(1, { ...full, version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.locations).toHaveLength(0);
    });

    it('returns 404 for an unknown village and writes nothing', async () => {
      await expect(service.put(99, full as never, ACTOR)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(db.dataSource.transaction).not.toHaveBeenCalled();
    });

    it('rejects a half coordinate pair (422) even if the DTO was bypassed', async () => {
      await expect(
        service.put(1, { latitude: 31.9 } as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.locations).toHaveLength(0);
    });

    it('audits a CREATE keyed by the village id', async () => {
      await service.put(1, full as never, ACTOR);

      expect(db.audits).toEqual([
        expect.objectContaining({
          userId: ACTOR,
          entityType: 'VillageLocation',
          entityId: '1',
          action: AuditAction.CREATE,
          oldValue: null,
          newValue: expect.objectContaining({ latitude: 31.9041, version: 1 }),
        }),
      ]);
    });

    it('turns a lost creation race (primary key violation) into 409', async () => {
      db.locationRepo.insert.mockRejectedValueOnce(uniqueViolationError('village_location_pkey'));

      await expect(service.put(1, full as never, ACTOR)).rejects.toThrow(
        /created concurrently/,
      );
      expect(db.audits).toHaveLength(0);
    });

    it('never overwrites a row missed by the initial lookup or audits a failed insert', async () => {
      const winner = db.seedLocation({ description: 'winning request', updatedBy: OTHER });
      // Model a stale initial lookup. This is not a PostgreSQL concurrency test.
      db.locationRepo.findOne.mockResolvedValueOnce(null);

      await expect(service.put(1, full as never, ACTOR)).rejects.toMatchObject({
        status: 409,
        response: { code: 'CONFLICT', message: expect.stringContaining('created concurrently') },
      });
      expect(db.locations).toEqual([winner]);
      expect(db.locationRepo.save).not.toHaveBeenCalled();
      expect(db.locationRepo.update).not.toHaveBeenCalled();
      expect(db.auditService.record).not.toHaveBeenCalled();
    });

    it('audits the reloaded insert through the transaction manager', async () => {
      const result = await service.put(1, full as never, ACTOR);
      expect(db.auditService.record).toHaveBeenCalledWith(db.manager, expect.objectContaining({
        action: AuditAction.CREATE,
        oldValue: null,
        newValue: result.location,
      }));
      expect(db.locationRepo.insert.mock.invocationCallOrder[0]).toBeLessThan(
        db.locationRepo.findOneByOrFail.mock.invocationCallOrder[0],
      );
      expect(db.locationRepo.findOneByOrFail.mock.invocationCallOrder[0]).toBeLessThan(
        db.auditService.record.mock.invocationCallOrder[0],
      );
    });

    it('rolls back an insert when reloading fails and does not audit it', async () => {
      db.locationRepo.findOneByOrFail.mockRejectedValueOnce(new Error('reload failed'));
      await expect(service.put(1, full as never, ACTOR)).rejects.toThrow('reload failed');
      expect(db.locations).toHaveLength(0);
      expect(db.auditService.record).not.toHaveBeenCalled();
    });

    it('rolls back when the audit write fails', async () => {
      db.failAudit = true;

      await expect(service.put(1, full as never, ACTOR)).rejects.toThrow('audit write failed');
      expect(db.locations).toHaveLength(0);
      expect(db.audits).toHaveLength(0);
    });
  });

  describe('put: update', () => {
    it('requires the version once the location exists (409)', async () => {
      db.seedLocation();

      await expect(service.put(1, full as never, ACTOR)).rejects.toThrow(
        /send its current version/,
      );
    });

    it('rejects a stale version (409) and writes nothing', async () => {
      db.seedLocation({ version: 3 });

      await expect(
        service.put(1, { ...full, version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.locationRepo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('replaces the values, bumps the version and records the editor', async () => {
      db.seedLocation({ updatedBy: OTHER });

      const { created, location } = await service.put(
        1,
        { ...full, version: 1 } as never,
        ACTOR,
      );

      expect(created).toBe(false);
      expect(location).toMatchObject({ ...full, updatedBy: ACTOR, version: 2 });
    });

    it('full replacement: an omitted field is cleared', async () => {
      db.seedLocation({ description: 'old text', elevationM: 550 });

      const { location } = await service.put(
        1,
        { version: 1, latitude: 31.9, longitude: 35.2 } as never,
        ACTOR,
      );

      expect(location).toMatchObject({ description: null, elevationM: null });
    });

    it('can clear the coordinates with nulls', async () => {
      db.seedLocation();

      const { location } = await service.put(
        1,
        { version: 1, latitude: null, longitude: null } as never,
        ACTOR,
      );

      expect(location).toMatchObject({ latitude: null, longitude: null });
    });

    it('a no-op changes nothing: no version, editor, update or audit row', async () => {
      db.seedLocation({
        latitude: 31.9,
        longitude: 35.2,
        description: 'on a hill',
        elevationM: 550,
        areaKm2: 12.5,
        updatedBy: OTHER,
      });

      const { created, location } = await service.put(
        1,
        {
          version: 1,
          latitude: 31.9,
          longitude: 35.2,
          description: 'on a hill',
          elevationM: 550,
          areaKm2: 12.5,
        } as never,
        ACTOR,
      );

      expect(created).toBe(false);
      expect(location).toMatchObject({ version: 1, updatedBy: OTHER });
      expect(db.locationRepo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('a no-op still checks the version', async () => {
      db.seedLocation({ version: 4 });

      await expect(
        service.put(
          1,
          { version: 1, latitude: 31.9, longitude: 35.2, description: 'on a hill', elevationM: 550, areaKm2: 12.5 } as never,
          ACTOR,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('changing the coordinates clears the geocoder provenance (D7)', async () => {
      db.seedLocation({ geocodeProvider: 'nominatim', geocodedAt: new Date() });

      const { location } = await service.put(
        1,
        { ...full, version: 1 } as never,
        ACTOR,
      );

      expect(location).toMatchObject({ geocodeProvider: null, geocodedAt: null });
    });

    it('changing only other fields keeps the geocoder provenance', async () => {
      db.seedLocation({ geocodeProvider: 'nominatim', geocodedAt: new Date() });

      const { location } = await service.put(
        1,
        {
          version: 1,
          latitude: 31.9,
          longitude: 35.2,
          description: 'new text',
          elevationM: 550,
          areaKm2: 12.5,
        } as never,
        ACTOR,
      );

      expect(location).toMatchObject({
        description: 'new text',
        geocodeProvider: 'nominatim',
      });
    });

    it('never writes geocoder fields from the request', async () => {
      db.seedLocation();

      await service.put(
        1,
        { ...full, version: 1, geocodeProvider: 'x' } as never,
        ACTOR,
      );

      expect(db.locations[0].geocodeProvider).toBeNull();
    });

    it('losing the race on the conditional update returns 409 without auditing', async () => {
      db.seedLocation();
      db.locationRepo.update.mockResolvedValueOnce({ affected: 0 });

      await expect(
        service.put(1, { ...full, version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.audits).toHaveLength(0);
    });

    it('audits an UPDATE with the old and new values', async () => {
      db.seedLocation({ description: 'before' });

      await service.put(1, { ...full, version: 1 } as never, ACTOR);

      expect(db.audits).toEqual([
        expect.objectContaining({
          userId: ACTOR,
          entityType: 'VillageLocation',
          entityId: '1',
          action: AuditAction.UPDATE,
          oldValue: expect.objectContaining({ description: 'before', version: 1 }),
          newValue: expect.objectContaining({ description: 'on a ridge', version: 2 }),
        }),
      ]);
    });

    it('rolls the update back when the audit write fails', async () => {
      db.seedLocation({ description: 'before' });
      db.failAudit = true;

      await expect(
        service.put(1, { ...full, version: 1 } as never, ACTOR),
      ).rejects.toThrow('audit write failed');
      expect(db.locations[0]).toMatchObject({ description: 'before', version: 1 });
    });

    it('takes a row lock on the existing location', async () => {
      db.seedLocation();

      await service.put(1, { ...full, version: 1 } as never, ACTOR);

      expect(db.locationRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
    });
  });
});
