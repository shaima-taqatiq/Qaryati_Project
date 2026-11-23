import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { NearbyPlaceType } from '../entities/nearby-place.entity';

type Id = string | number | null | undefined;

export class GeographyPolicy {
  // Mirrors the CHECK on village_location (a violation would otherwise be a 500).
  static assertCoordinatePair(
    latitude: number | null | undefined,
    longitude: number | null | undefined,
  ): void {
    if ((latitude == null) !== (longitude == null)) {
      throw new BusinessRuleViolationException(
        'latitude and longitude must be provided together',
      );
    }
  }

  // PUT creates the location only when none exists.
  static assertCanCreate(version: number | null | undefined): void {
    if (version != null) {
      throw new ConflictException(
        'Village location does not exist yet; omit version to create it',
      );
    }
  }

  // PUT on an existing location needs the current version.
  static assertVersionForUpdate(
    currentVersion: number,
    expectedVersion: number | null | undefined,
  ): void {
    if (expectedVersion == null) {
      throw new ConflictException(
        'Village location already exists; send its current version',
      );
    }
    GeographyPolicy.assertVersionMatches(currentVersion, expectedVersion);
  }

  static assertVersionMatches(
    currentVersion: number,
    expectedVersion: number,
  ): void {
    if (Number(currentVersion) !== Number(expectedVersion)) {
      throw new ConflictException('Record was modified; reload and retry');
    }
  }

  // Mirrors the CHECK on nearby_place (nearby_village_id <> village_id).
  static assertNotSelf(villageId: Id, nearbyVillageId: Id): void {
    if (
      nearbyVillageId != null &&
      villageId != null &&
      String(villageId) === String(nearbyVillageId)
    ) {
      throw new BusinessRuleViolationException(
        'A village cannot be listed as its own nearby place',
      );
    }
  }

  // Not enforced by the database: a linked village is always a VILLAGE.
  static assertVillageLink(
    placeType: NearbyPlaceType,
    nearbyVillageId: Id,
  ): void {
    if (nearbyVillageId != null && placeType !== NearbyPlaceType.VILLAGE) {
      throw new BusinessRuleViolationException(
        'placeType must be VILLAGE when nearbyVillageId is set',
      );
    }
  }

  // True when every listed field already holds the requested value.
  static isUnchanged<T extends object>(
    current: T,
    next: Partial<T>,
    fields: (keyof T)[],
  ): boolean {
    return fields.every((field) => {
      const a = current[field] ?? null;
      const b = next[field] ?? null;
      // bigint ids can be numbers at runtime but strings in the request
      return a === b || (a !== null && b !== null && String(a) === String(b));
    });
  }
}
