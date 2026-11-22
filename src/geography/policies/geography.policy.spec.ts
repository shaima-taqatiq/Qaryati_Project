import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { NearbyPlaceType } from '../entities/nearby-place.entity';
import { GeographyPolicy } from './geography.policy';

describe('GeographyPolicy', () => {
  describe('coordinate pair (mirrors the CHECK)', () => {
    it.each([
      [null, null],
      [undefined, undefined],
      [31.9, 35.2],
      [0, 0],
    ])('accepts latitude=%s longitude=%s', (latitude, longitude) => {
      expect(() =>
        GeographyPolicy.assertCoordinatePair(latitude, longitude),
      ).not.toThrow();
    });

    it.each([
      [31.9, null],
      [null, 35.2],
      [0, undefined],
    ])('rejects latitude=%s longitude=%s', (latitude, longitude) => {
      expect(() =>
        GeographyPolicy.assertCoordinatePair(latitude, longitude),
      ).toThrow(BusinessRuleViolationException);
    });
  });

  describe('version rules for PUT /location', () => {
    it('creation must not carry a version', () => {
      expect(() => GeographyPolicy.assertCanCreate(undefined)).not.toThrow();
      expect(() => GeographyPolicy.assertCanCreate(null)).not.toThrow();
      expect(() => GeographyPolicy.assertCanCreate(1)).toThrow(ConflictException);
      expect(() => GeographyPolicy.assertCanCreate(0)).toThrow(ConflictException);
    });

    it('an update must carry the current version', () => {
      expect(() =>
        GeographyPolicy.assertVersionForUpdate(2, undefined),
      ).toThrow(/send its current version/);
      expect(() => GeographyPolicy.assertVersionForUpdate(2, 1)).toThrow(
        ConflictException,
      );
      expect(() => GeographyPolicy.assertVersionForUpdate(2, 2)).not.toThrow();
    });

    it('compares versions as numbers (bigint may arrive as a string)', () => {
      expect(() =>
        GeographyPolicy.assertVersionMatches('3' as unknown as number, 3),
      ).not.toThrow();
      expect(() => GeographyPolicy.assertVersionMatches(3, 4)).toThrow(
        ConflictException,
      );
    });
  });

  describe('nearby places', () => {
    it('a village cannot be its own nearby place (compared as strings)', () => {
      expect(() => GeographyPolicy.assertNotSelf(5, '5')).toThrow(
        BusinessRuleViolationException,
      );
      expect(() => GeographyPolicy.assertNotSelf('5', 5)).toThrow(
        BusinessRuleViolationException,
      );
      expect(() => GeographyPolicy.assertNotSelf(5, 6)).not.toThrow();
      expect(() => GeographyPolicy.assertNotSelf(5, null)).not.toThrow();
    });

    it('a linked village must be of type VILLAGE', () => {
      expect(() =>
        GeographyPolicy.assertVillageLink(NearbyPlaceType.VILLAGE, 7),
      ).not.toThrow();
      expect(() =>
        GeographyPolicy.assertVillageLink(NearbyPlaceType.CITY, 7),
      ).toThrow(BusinessRuleViolationException);
    });

    it('a CITY or an unlinked VILLAGE needs no link', () => {
      expect(() =>
        GeographyPolicy.assertVillageLink(NearbyPlaceType.CITY, null),
      ).not.toThrow();
      expect(() =>
        GeographyPolicy.assertVillageLink(NearbyPlaceType.VILLAGE, undefined),
      ).not.toThrow();
    });
  });

  describe('isUnchanged', () => {
    const current = { a: 1, b: null as string | null, c: 5 as number | string };

    it('is true when every listed field is equal, treating undefined as null', () => {
      expect(
        GeographyPolicy.isUnchanged(current, { a: 1 }, ['a']),
      ).toBe(true);
      expect(
        GeographyPolicy.isUnchanged(current, { a: 1 }, ['a', 'b']),
      ).toBe(true);
    });

    it('is false when any listed field differs', () => {
      expect(GeographyPolicy.isUnchanged(current, { a: 2 }, ['a'])).toBe(false);
      expect(GeographyPolicy.isUnchanged(current, { b: 'x' }, ['b'])).toBe(false);
    });

    it('ignores fields that are not listed', () => {
      expect(GeographyPolicy.isUnchanged(current, { a: 1, c: 99 }, ['a'])).toBe(true);
    });

    it('matches a numeric runtime id against its string form', () => {
      expect(GeographyPolicy.isUnchanged(current, { c: '5' }, ['c'])).toBe(true);
    });
  });
});
