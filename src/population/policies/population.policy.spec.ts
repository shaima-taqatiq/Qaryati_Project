import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationPolicy } from './population.policy';

const sibling = (id: number, sourceId: string, populationValue: number) => ({
  id,
  sourceId,
  populationValue,
});

describe('PopulationPolicy', () => {
  describe('rule 1: source required', () => {
    it.each([null, undefined])('rejects %s', (value) => {
      expect(() => PopulationPolicy.assertSourceProvided(value)).toThrow(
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
        PopulationPolicy.assertNoDuplicate({ sourceId: '2' }, [
          sibling(1, '2', 100),
        ]),
      ).toThrow(ConflictException);
    });

    it('allows a different source', () => {
      expect(() =>
        PopulationPolicy.assertNoDuplicate({ sourceId: '3' }, [
          sibling(1, '2', 100),
        ]),
      ).not.toThrow();
    });
  });

  describe('rule 3: different source and value are conflicting', () => {
    it('returns siblings with another source and another value', () => {
      const other = sibling(1, '2', 100);
      expect(
        PopulationPolicy.findConflicting(
          { sourceId: '3', populationValue: 150 },
          [other],
        ),
      ).toEqual([other]);
    });

    it('ignores siblings with the same value', () => {
      expect(
        PopulationPolicy.findConflicting(
          { sourceId: '3', populationValue: 100 },
          [sibling(1, '2', 100)],
        ),
      ).toEqual([]);
    });

    it('ignores siblings from the same source', () => {
      expect(
        PopulationPolicy.findConflicting(
          { sourceId: '2', populationValue: 150 },
          [sibling(1, '2', 100)],
        ),
      ).toEqual([]);
    });
  });

  describe('rule 3: VERIFIED conflicts are not flipped', () => {
    it('keeps only non-VERIFIED records for disputing', () => {
      const pending = { dataStatus: DataStatus.PENDING };
      const disputed = { dataStatus: DataStatus.DISPUTED };
      const verified = { dataStatus: DataStatus.VERIFIED };

      expect(
        PopulationPolicy.findToDispute([pending, verified, disputed]),
      ).toEqual([pending, disputed]);
    });
  });

  describe('delete', () => {
    it('rejects VERIFIED records', () => {
      expect(() =>
        PopulationPolicy.assertDeletable({ dataStatus: DataStatus.VERIFIED }),
      ).toThrow(BusinessRuleViolationException);
    });

    it.each([DataStatus.PENDING, DataStatus.DISPUTED, DataStatus.REJECTED])(
      'allows %s',
      (dataStatus) => {
        expect(() =>
          PopulationPolicy.assertDeletable({ dataStatus }),
        ).not.toThrow();
      },
    );
  });

  describe('rule 4: verified records are not editable', () => {
    it('rejects VERIFIED', () => {
      expect(() =>
        PopulationPolicy.assertEditable({ dataStatus: DataStatus.VERIFIED }),
      ).toThrow(BusinessRuleViolationException);
    });

    it.each([DataStatus.PENDING, DataStatus.DISPUTED, DataStatus.REJECTED])(
      'allows %s',
      (dataStatus) => {
        expect(() =>
          PopulationPolicy.assertEditable({ dataStatus }),
        ).not.toThrow();
      },
    );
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
      expect(() =>
        PopulationPolicy.assertYearInRange(1800, 2026),
      ).not.toThrow();
      expect(() =>
        PopulationPolicy.assertYearInRange(2026, 2026),
      ).not.toThrow();
    });

    it('uses the real current year by default', () => {
      const year = new Date().getFullYear();
      expect(() => PopulationPolicy.assertYearInRange(year)).not.toThrow();
      expect(() => PopulationPolicy.assertYearInRange(year + 1)).toThrow(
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
        PopulationPolicy.assertReferenceDateMatchesYear('2020-05-01', 2021),
      ).toThrow(BusinessRuleViolationException);
      expect(() =>
        PopulationPolicy.assertReferenceDateMatchesYear('2020-05-01', 2020),
      ).not.toThrow();
      expect(() =>
        PopulationPolicy.assertReferenceDateMatchesYear(null, 2020),
      ).not.toThrow();
    });
  });
});
