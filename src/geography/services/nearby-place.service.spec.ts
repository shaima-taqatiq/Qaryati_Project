import { NotFoundException } from '@nestjs/common';

import { AuditAction } from '../../audit/entities/audit-log.entity';
import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';
import {
  CompassDirection,
  NearbyPlaceType,
} from '../entities/nearby-place.entity';
import {
  FakeGeographyDb,
  uniqueViolationError,
} from '../testing/fake-geography-db-spec';
import { NearbyPlaceService } from './nearby-place.service';

const ACTOR = '2';

describe('NearbyPlaceService', () => {
  let db: FakeGeographyDb;
  let service: NearbyPlaceService;

  beforeEach(() => {
    db = new FakeGeographyDb();
    service = new NearbyPlaceService(
      db.dataSource as never,
      db.placeRepo as never,
      db.auditService as never,
      db.villageFacade as never,
    );
  });

  const body = (over: Record<string, unknown> = {}) => ({
    name: 'Nablus',
    placeType: NearbyPlaceType.CITY,
    distanceKm: 12.5,
    direction: CompassDirection.NE,
    ...over,
  });

  describe('create', () => {
    it('creates a place with numeric distance and version 1', async () => {
      const created = await service.create(1, body() as never, ACTOR);

      expect(created).toMatchObject({
        villageId: '1',
        name: 'Nablus',
        placeType: 'CITY',
        distanceKm: 12.5,
        direction: 'NE',
        nearbyVillageId: null,
        version: 1,
      });
    });

    it('stores omitted optional fields as null', async () => {
      const created = await service.create(
        1,
        { name: 'Ramallah', placeType: NearbyPlaceType.CITY } as never,
        ACTOR,
      );

      expect(created).toMatchObject({ distanceKm: null, direction: null });
    });

    it('links an existing village', async () => {
      const created = await service.create(
        1,
        body({ placeType: NearbyPlaceType.VILLAGE, nearbyVillageId: 2 }) as never,
        ACTOR,
      );

      expect(created.nearbyVillageId).toBe('2');
    });

    it('returns 404 for an unknown village', async () => {
      await expect(service.create(99, body() as never, ACTOR)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects listing a village as its own nearby place (422)', async () => {
      await expect(
        service.create(
          1,
          body({ placeType: NearbyPlaceType.VILLAGE, nearbyVillageId: 1 }) as never,
          ACTOR,
        ),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
      expect(db.places).toHaveLength(0);
    });

    it('rejects a CITY with a linked village (422)', async () => {
      await expect(
        service.create(1, body({ nearbyVillageId: 2 }) as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('rejects a linked village that does not exist (422)', async () => {
      await expect(
        service.create(
          1,
          body({ placeType: NearbyPlaceType.VILLAGE, nearbyVillageId: 99 }) as never,
          ACTOR,
        ),
      ).rejects.toThrow('Nearby village does not exist');
    });

    it.each([
      [
        'ux_nearby_place_village_nearby',
        'This village is already listed as a nearby place',
      ],
      [
        'ux_nearby_place_village_name_type',
        'A nearby place with this name and type already exists for this village',
      ],
      [undefined, 'A conflicting nearby place already exists'],
    ])('maps a duplicate (%s) to a specific 409', async (constraint, message) => {
      db.failNextSave = uniqueViolationError(constraint);

      await expect(service.create(1, body() as never, ACTOR)).rejects.toMatchObject({
        constructor: ConflictException,
        response: expect.objectContaining({ message }),
      });
    });

    it('lets other database errors through untouched', async () => {
      db.failNextSave = new Error('connection lost');

      await expect(service.create(1, body() as never, ACTOR)).rejects.toThrow(
        'connection lost',
      );
    });

    it('audits a CREATE', async () => {
      await service.create(1, body() as never, ACTOR);

      expect(db.audits).toEqual([
        expect.objectContaining({
          userId: ACTOR,
          entityType: 'NearbyPlace',
          entityId: '1',
          action: AuditAction.CREATE,
          oldValue: null,
          newValue: expect.objectContaining({ name: 'Nablus' }),
        }),
      ]);
    });

    it('rolls back when the audit write fails', async () => {
      db.failAudit = true;

      await expect(service.create(1, body() as never, ACTOR)).rejects.toThrow(
        'audit write failed',
      );
      expect(db.places).toHaveLength(0);
    });
  });

  describe('findOne / findAll', () => {
    it('returns a place of the village', async () => {
      const place = db.seedPlace();

      expect(await service.findOne(1, place.id)).toMatchObject({ name: 'Nablus' });
    });

    it('returns 404 for an unknown place and for another village place', async () => {
      const other = db.seedPlace({ villageId: '2' });

      await expect(service.findOne(1, 99)).rejects.toBeInstanceOf(ResourceNotFoundException);
      await expect(service.findOne(1, other.id)).rejects.toBeInstanceOf(
        ResourceNotFoundException,
      );
    });

    it('paginates, orders by distance with unknown distances last, and maps the page', async () => {
      const qb = {
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[db.seedPlace()], 45]),
      };
      (db.placeRepo as unknown as { createQueryBuilder: jest.Mock }).createQueryBuilder =
        jest.fn().mockReturnValue(qb);

      const page = await service.findAll(1, { page: 2, size: 20 });

      expect(qb.orderBy).toHaveBeenCalledWith('p.distanceKm', 'ASC', 'NULLS LAST');
      expect(qb.skip).toHaveBeenCalledWith(20);
      expect(qb.take).toHaveBeenCalledWith(20);
      expect(page).toMatchObject({ page: 2, size: 20, totalElements: 45, totalPages: 3 });
      expect(page.content).toHaveLength(1);
    });

    it('returns 404 listing the places of an unknown village', async () => {
      await expect(service.findAll(99, { page: 1, size: 20 })).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('replace', () => {
    it('returns 404 for an unknown place and for another village place', async () => {
      const other = db.seedPlace({ villageId: '2' });

      await expect(
        service.replace(1, 99, { ...body(), version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
      await expect(
        service.replace(1, other.id, { ...body(), version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);
    });

    it('rejects a stale version (409) and writes nothing', async () => {
      const place = db.seedPlace({ version: 3 });

      await expect(
        service.replace(1, place.id, { ...body(), version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.placeRepo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('replaces every editable field and bumps the version', async () => {
      const place = db.seedPlace({ name: 'Old', distanceKm: 3, direction: CompassDirection.S });

      const updated = await service.replace(
        1,
        place.id,
        { ...body({ name: 'New' }), version: 1 } as never,
        ACTOR,
      );

      expect(updated).toMatchObject({ name: 'New', distanceKm: 12.5, direction: 'NE', version: 2 });
    });

    it('full replacement: an omitted optional field is cleared', async () => {
      const place = db.seedPlace({ distanceKm: 3, direction: CompassDirection.S });

      const updated = await service.replace(
        1,
        place.id,
        { name: 'Nablus', placeType: NearbyPlaceType.CITY, version: 1 } as never,
        ACTOR,
      );

      expect(updated).toMatchObject({ distanceKm: null, direction: null });
    });

    it('a no-op changes nothing: no version bump, update or audit row', async () => {
      const place = db.seedPlace({
        name: 'Nablus',
        placeType: NearbyPlaceType.CITY,
        distanceKm: 12.5,
        direction: CompassDirection.NE,
      });

      const result = await service.replace(
        1,
        place.id,
        { ...body(), version: 1 } as never,
        ACTOR,
      );

      expect(result.version).toBe(1);
      expect(db.placeRepo.update).not.toHaveBeenCalled();
      expect(db.audits).toHaveLength(0);
    });

    it('treats a numeric runtime village id as unchanged against the string request id', async () => {
      const place = db.seedPlace({
        nearbyVillageId: 2 as unknown as string,
        placeType: NearbyPlaceType.VILLAGE,
        name: 'Beita',
        distanceKm: 12.5,
        direction: CompassDirection.NE,
      });

      const result = await service.replace(
        1,
        place.id,
        {
          ...body({ name: 'Beita', placeType: NearbyPlaceType.VILLAGE, nearbyVillageId: 2 }),
          version: 1,
        } as never,
        ACTOR,
      );

      expect(result.version).toBe(1);
    });

    it('validates the link rules on replacement too', async () => {
      const place = db.seedPlace();

      await expect(
        service.replace(1, place.id, { ...body({ nearbyVillageId: 2 }), version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(BusinessRuleViolationException);
    });

    it('maps a duplicate on update to a specific 409', async () => {
      const place = db.seedPlace();
      db.placeRepo.update.mockRejectedValueOnce(
        uniqueViolationError('ux_nearby_place_village_name_type'),
      );

      await expect(
        service.replace(1, place.id, { ...body({ name: 'Taken' }), version: 1 } as never, ACTOR),
      ).rejects.toThrow('name and type already exists');
    });

    it('losing the race on the conditional update returns 409', async () => {
      const place = db.seedPlace();
      db.placeRepo.update.mockResolvedValueOnce({ affected: 0 });

      await expect(
        service.replace(1, place.id, { ...body({ name: 'X' }), version: 1 } as never, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.audits).toHaveLength(0);
    });

    it('audits an UPDATE with the old and new values', async () => {
      const place = db.seedPlace({ name: 'Old' });

      await service.replace(1, place.id, { ...body({ name: 'New' }), version: 1 } as never, ACTOR);

      expect(db.audits).toEqual([
        expect.objectContaining({
          userId: ACTOR,
          entityType: 'NearbyPlace',
          entityId: String(place.id),
          action: AuditAction.UPDATE,
          oldValue: expect.objectContaining({ name: 'Old', version: 1 }),
          newValue: expect.objectContaining({ name: 'New', version: 2 }),
        }),
      ]);
    });

    it('rolls back when the audit write fails', async () => {
      const place = db.seedPlace({ name: 'Old' });
      db.failAudit = true;

      await expect(
        service.replace(1, place.id, { ...body({ name: 'New' }), version: 1 } as never, ACTOR),
      ).rejects.toThrow('audit write failed');
      expect(db.places[0]).toMatchObject({ name: 'Old', version: 1 });
    });
  });

  describe('delete', () => {
    it('returns 404 for an unknown place', async () => {
      await expect(service.delete(1, 99, 1, ACTOR)).rejects.toBeInstanceOf(
        ResourceNotFoundException,
      );
    });

    it('rejects a stale version (409) and keeps the place', async () => {
      const place = db.seedPlace({ version: 3 });

      await expect(service.delete(1, place.id, 1, ACTOR)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(db.places).toHaveLength(1);
      expect(db.audits).toHaveLength(0);
    });

    it('deletes the place and audits the old snapshot', async () => {
      const place = db.seedPlace({ name: 'Gone' });

      await service.delete(1, place.id, 1, ACTOR);

      expect(db.places).toHaveLength(0);
      expect(db.audits).toEqual([
        expect.objectContaining({
          userId: ACTOR,
          entityType: 'NearbyPlace',
          entityId: String(place.id),
          action: AuditAction.DELETE,
          oldValue: expect.objectContaining({ name: 'Gone' }),
          newValue: null,
        }),
      ]);
    });

    it('rolls the delete back when the audit write fails', async () => {
      const place = db.seedPlace();
      db.failAudit = true;

      await expect(service.delete(1, place.id, 1, ACTOR)).rejects.toThrow('audit write failed');
      expect(db.places).toHaveLength(1);
    });
  });
});
