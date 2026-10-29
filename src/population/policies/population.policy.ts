import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationRecord } from '../entities/population-record.entity';

type Sibling = Pick<PopulationRecord, 'id' | 'sourceId' | 'populationValue'>;

export class PopulationPolicy {
  static readonly MIN_YEAR = 1800;

  // Rule 1: a source is mandatory.
  static assertSourceProvided(sourceId: unknown): void {
    if (sourceId === null || sourceId === undefined) {
      throw new BusinessRuleViolationException(
        'A source is required for a population record',
      );
    }
  }

  // Rule 5: 1800..current year.
  static assertYearInRange(
    year: number,
    currentYear = new Date().getFullYear(),
  ): void {
    if (year < PopulationPolicy.MIN_YEAR || year > currentYear) {
      throw new BusinessRuleViolationException(
        `referenceYear must be between ${PopulationPolicy.MIN_YEAR} and ${currentYear}`,
      );
    }
  }

  // Mirrors the CHECK constraint on population_record.reference_date.
  static assertReferenceDateMatchesYear(
    referenceDate: string | null | undefined,
    year: number,
  ): void {
    if (referenceDate && Number(referenceDate.slice(0, 4)) !== year) {
      throw new BusinessRuleViolationException(
        'referenceDate must fall within referenceYear',
      );
    }
  }

  // Rule 4: verified records are frozen.
  static assertEditable(record: Pick<PopulationRecord, 'dataStatus'>): void {
    if (record.dataStatus === DataStatus.VERIFIED) {
      throw new BusinessRuleViolationException(
        'Verified population records cannot be edited',
      );
    }
  }

  // Rule 6: optimistic locking.
  static assertVersionMatches(
    currentVersion: number,
    expectedVersion: number,
  ): void {
    if (Number(currentVersion) !== Number(expectedVersion)) {
      throw new ConflictException(
        'Population record was modified; reload and retry',
      );
    }
  }

  // Rule 2: same village + year + source.
  static assertNoDuplicate(
    candidate: Pick<PopulationRecord, 'sourceId'>,
    siblings: Sibling[],
  ): void {
    if (
      siblings.some((s) => String(s.sourceId) === String(candidate.sourceId))
    ) {
      throw new ConflictException(
        'A population record for this village, year and source already exists',
      );
    }
  }

  // Rule 3: same-year records from another source with a different value.
  static findConflicting<T extends Sibling>(
    candidate: Pick<PopulationRecord, 'sourceId' | 'populationValue'>,
    siblings: T[],
  ): T[] {
    return siblings.filter(
      (s) =>
        String(s.sourceId) !== String(candidate.sourceId) &&
        s.populationValue !== candidate.populationValue,
    );
  }

  // Of the conflicting records, VERIFIED ones keep their status (and
  // verifiedBy/verifiedAt); only the rest are flipped to DISPUTED.
  static findToDispute<T extends Pick<PopulationRecord, 'dataStatus'>>(
    conflicting: T[],
  ): T[] {
    return conflicting.filter((r) => r.dataStatus !== DataStatus.VERIFIED);
  }

  // Verified records are frozen, so they cannot be deleted either.
  static assertDeletable(record: Pick<PopulationRecord, 'dataStatus'>): void {
    if (record.dataStatus === DataStatus.VERIFIED) {
      throw new BusinessRuleViolationException(
        'Verified population records cannot be deleted',
      );
    }
  }
}
