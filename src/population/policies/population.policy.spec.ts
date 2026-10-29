import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationPolicy } from './population.policy';

const { PENDING, DISPUTED, VERIFIED, REJECTED } = DataStatus;

const claim = (
  id: number,
  sourceId: string,
  populationValue: number,
  dataStatus: DataStatus = PENDING,
) => ({ id, sourceId, populationValue, dataStatus });

// status per record id, as derived by the shared recalculation
const derived = (records: ReturnType<typeof claim>[]) =>
  Object.fromEntries(
    PopulationPolicy.deriveStatuses(records).map((d) => [d.record.id, d.status]),
  );

describe('PopulationPolicy', () => {
  describe('rule 1: source required', () => {
    it('rejects a missing source', () => {
      expect(() => PopulationPolicy.assertSourceProvided(undefined)).toThrow(
        BusinessRuleViolationException,
      );
      expect(() => PopulationPolicy.assertSourceProvided(null)).toThrow(
        BusinessRuleViolationException,
      );
    });

    it('accepts a source id', () => {
      expect(() => PopulationPolicy.assertSourceProvided(3)).not.toThrow();
    });
  });

  describe('rule 2: same village + year + source', () => {
    it('throws a conflict when the source already has a record', () => {
      expect(() =>
        PopulationPolicy.assertNoDuplicate({ sourceId: '10' }, [
          { sourceId: '10' },
        ]),
      ).toThrow(ConflictException);
    });

    it('allows a different source', () => {
      expect(() =>
        PopulationPolicy.assertNoDuplicate({ sourceId: '10' }, [
          { sourceId: '11' },
        ]),
      ).not.toThrow();
    });
  });

  describe('rule 3: conflict = different source and different value', () => {
    it.each([
      ['different source, different value', claim(1, '10', 1000), claim(2, '11', 900), true],
      ['same value from another source', claim(1, '10', 1000), claim(2, '11', 1000), false],
      ['same source', claim(1, '10', 1000), claim(2, '10', 900), false],
    ])('%s', (_name, a, b, expected) => {
      expect(PopulationPolicy.conflicts(a, b)).toBe(expected);
      expect(PopulationPolicy.conflicts(b, a)).toBe(expected);
    });

    it('compares sources as strings (bigint ids can be numbers)', () => {
      expect(
        PopulationPolicy.conflicts(
          claim(1, 10 as unknown as string, 1),
          claim(2, '10', 2),
        ),
      ).toBe(false);
    });
  });

  describe('set-based status derivation (D1/D2/U8)', () => {
    it('a lone record is PENDING', () => {
      expect(derived([claim(1, '10', 1000, DISPUTED)])).toEqual({ 1: PENDING });
    });

    it('two conflicting records are both DISPUTED', () => {
      expect(
        derived([claim(1, '10', 1000), claim(2, '11', 2000)]),
      ).toEqual({ 1: DISPUTED, 2: DISPUTED });
    });

    it('A=1000, B=2000, C=2000 all DISPUTED; without A, B and C return to PENDING', () => {
      const a = claim(1, '10', 1000, DISPUTED);
      const b = claim(2, '11', 2000, DISPUTED);
      const c = claim(3, '12', 2000, DISPUTED);

      expect(derived([a, b, c])).toEqual({ 1: DISPUTED, 2: DISPUTED, 3: DISPUTED });
      expect(derived([b, c])).toEqual({ 2: PENDING, 3: PENDING });
    });

    it('a VERIFIED sibling keeps conflicting records DISPUTED and is never changed', () => {
      const result = PopulationPolicy.deriveStatuses([
        claim(1, '10', 1000, VERIFIED),
        claim(2, '11', 2000, DISPUTED),
        claim(3, '12', 2000, DISPUTED),
      ]);

      expect(result.map((r) => r.record.id)).toEqual([2, 3]);
      expect(result.map((r) => r.status)).toEqual([DISPUTED, DISPUTED]);
    });

    it('a VERIFIED sibling with the same value does not cause a dispute', () => {
      expect(
        derived([
          claim(1, '10', 1000, VERIFIED),
          claim(2, '11', 1000, DISPUTED),
        ]),
      ).toEqual({ 2: PENDING });
    });

    it('releases records that agree with the VERIFIED claim and with each other', () => {
      expect(
        derived([
          claim(1, '10', 1000, VERIFIED),
          claim(2, '11', 1000, DISPUTED),
          claim(3, '12', 1000, DISPUTED),
        ]),
      ).toEqual({ 2: PENDING, 3: PENDING });
    });

    it('keeps a record DISPUTED while it conflicts with any one active record', () => {
      // 2 agrees with VERIFIED 1 but conflicts with 3, so both stay DISPUTED
      expect(
        derived([
          claim(1, '10', 1000, VERIFIED),
          claim(2, '11', 1000, DISPUTED),
          claim(3, '12', 2000, DISPUTED),
        ]),
      ).toEqual({ 2: DISPUTED, 3: DISPUTED });
    });

    it('never produces VERIFIED or REJECTED, and skips records of those statuses', () => {
      const result = PopulationPolicy.deriveStatuses([
        claim(1, '10', 1, VERIFIED),
        claim(2, '11', 2, REJECTED),
        claim(3, '12', 3, PENDING),
      ]);

      expect(result.map((r) => r.record.id)).toEqual([3]);
      expect([VERIFIED, REJECTED]).not.toContain(result[0].status);
    });
  });

  describe('editing and deleting', () => {
    it.each([VERIFIED, REJECTED])('%s records cannot be edited', (status) => {
      expect(() =>
        PopulationPolicy.assertEditable({ dataStatus: status }),
      ).toThrow(BusinessRuleViolationException);
    });

    it.each([PENDING, DISPUTED])('%s records can be edited', (status) => {
      expect(() =>
        PopulationPolicy.assertEditable({ dataStatus: status }),
      ).not.toThrow();
    });

    it.each([VERIFIED, REJECTED])('%s records cannot be deleted', (status) => {
      expect(() =>
        PopulationPolicy.assertDeletable({ dataStatus: status }),
      ).toThrow(BusinessRuleViolationException);
    });

    it.each([PENDING, DISPUTED])('%s records can be deleted', (status) => {
      expect(() =>
        PopulationPolicy.assertDeletable({ dataStatus: status }),
      ).not.toThrow();
    });
  });

  describe('rule 5: year range', () => {
    it('rejects years before 1800 and after the current year', () => {
      expect(() => PopulationPolicy.assertYearInRange(1799, 2026)).toThrow(
        BusinessRuleViolationException,
      );
      expect(() => PopulationPolicy.assertYearInRange(2027, 2026)).toThrow(
        BusinessRuleViolationException,
      );
    });

    it('accepts both boundaries', () => {
      expect(() => PopulationPolicy.assertYearInRange(1800, 2026)).not.toThrow();
      expect(() => PopulationPolicy.assertYearInRange(2026, 2026)).not.toThrow();
    });

    it('uses the real current year by default', () => {
      const next = new Date().getFullYear() + 1;
      expect(() => PopulationPolicy.assertYearInRange(next)).toThrow(
        BusinessRuleViolationException,
      );
    });
  });

  describe('rule 6: version check', () => {
    it('throws a conflict on mismatch', () => {
      expect(() => PopulationPolicy.assertVersionMatches(2, 1)).toThrow(
        ConflictException,
      );
    });

    it('passes when equal (bigint versions may arrive as numbers or strings)', () => {
      expect(() => PopulationPolicy.assertVersionMatches(2, 2)).not.toThrow();
      expect(() =>
        PopulationPolicy.assertVersionMatches('2' as unknown as number, 2),
      ).not.toThrow();
    });
  });

  describe('reference date', () => {
    it('must fall within the reference year', () => {
      expect(() =>
        PopulationPolicy.assertReferenceDateMatchesYear('2021-01-01', 2020),
      ).toThrow(BusinessRuleViolationException);
      expect(() =>
        PopulationPolicy.assertReferenceDateMatchesYear('2020-12-31', 2020),
      ).not.toThrow();
      expect(() =>
        PopulationPolicy.assertReferenceDateMatchesYear(null, 2020),
      ).not.toThrow();
    });
  });

  describe('review transitions', () => {
    it.each([PENDING, DISPUTED])('%s records can be reviewed', (status) => {
      expect(() =>
        PopulationPolicy.assertReviewable({ dataStatus: status }),
      ).not.toThrow();
    });

    it.each([VERIFIED, REJECTED])('%s records cannot be reviewed', (status) => {
      expect(() =>
        PopulationPolicy.assertReviewable({ dataStatus: status }),
      ).toThrow(BusinessRuleViolationException);
    });

    it('only VERIFIED records can be reopened', () => {
      expect(() =>
        PopulationPolicy.assertReopenable({ dataStatus: VERIFIED }),
      ).not.toThrow();
      for (const status of [PENDING, DISPUTED, REJECTED]) {
        expect(() =>
          PopulationPolicy.assertReopenable({ dataStatus: status }),
        ).toThrow(BusinessRuleViolationException);
      }
    });
  });

  describe('D8: reviewer independence', () => {
    const record = { createdBy: '7', updatedBy: '8' };

    it('rejects the creator', () => {
      expect(() =>
        PopulationPolicy.assertIndependentReviewer(record, '7'),
      ).toThrow(/creator/);
    });

    it('rejects the latest substantive editor', () => {
      expect(() =>
        PopulationPolicy.assertIndependentReviewer(record, '8'),
      ).toThrow(/latest editor/);
    });

    it('accepts anyone else, including an earlier editor who is no longer the latest', () => {
      expect(() =>
        PopulationPolicy.assertIndependentReviewer(record, '9'),
      ).not.toThrow();
    });

    it('compares ids as strings: a numeric runtime id must not slip through', () => {
      expect(() =>
        PopulationPolicy.assertIndependentReviewer(record, 7),
      ).toThrow(BusinessRuleViolationException);
      expect(() =>
        PopulationPolicy.assertIndependentReviewer(
          { createdBy: 7 as unknown as string, updatedBy: null },
          '7',
        ),
      ).toThrow(BusinessRuleViolationException);
    });

    it('handles a record that was never edited or has no creator', () => {
      expect(() =>
        PopulationPolicy.assertIndependentReviewer(
          { createdBy: null, updatedBy: null },
          '7',
        ),
      ).not.toThrow();
    });
  });

  describe('D1/D10: one VERIFIED record per village and year', () => {
    it('throws a conflict when another record is VERIFIED', () => {
      expect(() =>
        PopulationPolicy.assertNoOtherVerified({ id: 2 }, [
          { id: 1, dataStatus: VERIFIED },
          { id: 2, dataStatus: DISPUTED },
        ]),
      ).toThrow(ConflictException);
    });

    it('ignores the target itself and non-VERIFIED siblings', () => {
      expect(() =>
        PopulationPolicy.assertNoOtherVerified({ id: 1 }, [
          { id: 1, dataStatus: VERIFIED },
          { id: 2, dataStatus: DISPUTED },
          { id: 3, dataStatus: REJECTED },
        ]),
      ).not.toThrow();
    });
  });
});
