import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationRecord } from '../entities/population-record.entity';

type Claim = Pick<PopulationRecord, 'id' | 'sourceId' | 'populationValue'>;
type StatusClaim = Claim & Pick<PopulationRecord, 'dataStatus'>;

// Id of a record that has not been inserted yet.
export const NEW_RECORD_ID = 0;

type Id = string | number | null | undefined;

const sameId = (a: Id, b: Id): boolean =>
  a !== null && a !== undefined && b !== null && b !== undefined &&
  String(a) === String(b);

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

  // Rule 4: verified records are frozen; rejected records are final.
  static assertEditable(record: Pick<PopulationRecord, 'dataStatus'>): void {
    if (record.dataStatus === DataStatus.VERIFIED) {
      throw new BusinessRuleViolationException(
        'Verified population records cannot be edited',
      );
    }
    if (record.dataStatus === DataStatus.REJECTED) {
      throw new BusinessRuleViolationException(
        'Rejected population records cannot be edited',
      );
    }
  }

  // Verified records are frozen and rejected ones are kept as evidence.
  static assertDeletable(record: Pick<PopulationRecord, 'dataStatus'>): void {
    if (record.dataStatus === DataStatus.VERIFIED) {
      throw new BusinessRuleViolationException(
        'Verified population records cannot be deleted',
      );
    }
    if (record.dataStatus === DataStatus.REJECTED) {
      throw new BusinessRuleViolationException(
        'Rejected population records cannot be deleted',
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
    siblings: Pick<PopulationRecord, 'sourceId'>[],
  ): void {
    if (
      siblings.some((s) => String(s.sourceId) === String(candidate.sourceId))
    ) {
      throw new ConflictException(
        'A population record for this village, year and source already exists',
      );
    }
  }

  // Rule 3: two claims conflict when they come from different sources and
  // give different values.
  static conflicts(a: Claim, b: Claim): boolean {
    return (
      String(a.sourceId) !== String(b.sourceId) &&
      a.populationValue !== b.populationValue
    );
  }

  // Set-based recalculation over the complete active (non-REJECTED) set of one
  // village + year. Only PENDING/DISPUTED records are eligible: they become
  // DISPUTED while any other active record conflicts with them, and PENDING
  // when none does. VERIFIED records still count as conflicting claims but are
  // never changed here, and nothing is ever verified or rejected automatically.
  // Returns an entry for every eligible record, changed or not.
  static deriveStatuses<T extends StatusClaim>(
    active: T[],
  ): { record: T; status: DataStatus }[] {
    return active
      .filter(
        (r) =>
          r.dataStatus === DataStatus.PENDING ||
          r.dataStatus === DataStatus.DISPUTED,
      )
      .map((record) => ({
        record,
        status: active.some(
          (other) => other !== record && PopulationPolicy.conflicts(record, other),
        )
          ? DataStatus.DISPUTED
          : DataStatus.PENDING,
      }));
  }

  // Review: only undecided records can be verified or rejected.
  static assertReviewable(record: Pick<PopulationRecord, 'dataStatus'>): void {
    if (record.dataStatus === DataStatus.VERIFIED) {
      throw new BusinessRuleViolationException(
        'Record is already verified; reopen it to correct it',
      );
    }
    if (record.dataStatus === DataStatus.REJECTED) {
      throw new BusinessRuleViolationException(
        'Rejected population records cannot be reviewed',
      );
    }
  }

  // The reviewer must be neither the creator nor the latest substantive
  // editor. Ids can be numbers at runtime (bigint parser), hence String().
  static assertIndependentReviewer(
    record: Pick<PopulationRecord, 'createdBy' | 'updatedBy'>,
    reviewerId: Id,
  ): void {
    if (sameId(record.createdBy, reviewerId)) {
      throw new BusinessRuleViolationException(
        'The reviewer must differ from the creator of the record',
      );
    }
    if (sameId(record.updatedBy, reviewerId)) {
      throw new BusinessRuleViolationException(
        'The reviewer must differ from the latest editor of the record',
      );
    }
  }

  // One VERIFIED record per village + year (also enforced by a unique index).
  static assertNoOtherVerified(
    target: Pick<PopulationRecord, 'id'>,
    group: Pick<PopulationRecord, 'id' | 'dataStatus'>[],
  ): void {
    if (
      group.some(
        (r) =>
          r.dataStatus === DataStatus.VERIFIED && !sameId(r.id, target.id),
      )
    ) {
      throw new ConflictException(
        'Another population record is already VERIFIED for this village and year',
      );
    }
  }

  static assertReopenable(record: Pick<PopulationRecord, 'dataStatus'>): void {
    if (record.dataStatus !== DataStatus.VERIFIED) {
      throw new BusinessRuleViolationException(
        'Only VERIFIED population records can be reopened',
      );
    }
  }
}
