import { BusinessRuleViolationException } from '../../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../../common/verification/data-status.enum';

type Id = string | number | null | undefined;

const sameId = (a: Id, b: Id): boolean =>
  a !== null && a !== undefined && b !== null && b !== undefined &&
  String(a) === String(b);

export class HistoryPolicy {
  // yearTo >= yearFrom mirrors the CHECK on historical_event; a historical
  // event cannot lie in the future.
  static assertYears(
    yearFrom: number | null | undefined,
    yearTo: number | null | undefined,
    currentYear = new Date().getFullYear(),
  ): void {
    if (yearFrom != null && yearTo != null && yearTo < yearFrom) {
      throw new BusinessRuleViolationException(
        'yearTo cannot be earlier than yearFrom',
      );
    }
    for (const year of [yearFrom, yearTo]) {
      if (year != null && year > currentYear) {
        throw new BusinessRuleViolationException(
          `Event years cannot be later than ${currentYear}`,
        );
      }
    }
  }

  // PUT creates the overview only when none exists.
  static assertCanCreate(version: number | null | undefined): void {
    if (version != null) {
      throw new ConflictException(
        'Historical overview does not exist yet; omit version to create it',
      );
    }
  }

  // PUT on an existing overview needs the current version.
  static assertVersionForUpdate(
    currentVersion: number,
    expectedVersion: number | null | undefined,
  ): void {
    if (expectedVersion == null) {
      throw new ConflictException(
        'Historical overview already exists; send its current version',
      );
    }
    HistoryPolicy.assertVersionMatches(currentVersion, expectedVersion);
  }

  static assertVersionMatches(
    currentVersion: number,
    expectedVersion: number,
  ): void {
    if (Number(currentVersion) !== Number(expectedVersion)) {
      throw new ConflictException('Record was modified; reload and retry');
    }
  }

  // A REJECTED event is final, as in Population (ADR 007): it is deleted and
  // created again instead. The overview uses statusAfterEdit(..., true).
  static assertEditable(dataStatus: DataStatus): void {
    if (dataStatus === DataStatus.REJECTED) {
      throw new BusinessRuleViolationException(
        'Rejected history records cannot be edited',
      );
    }
  }

  // Edited VERIFIED text needs a new review (ADR 007): it goes back to
  // PENDING and loses its approval. The overview is a singleton rewritten as
  // a whole, so a REJECTED overview is also sent back to review by an edit.
  static statusAfterEdit(dataStatus: DataStatus, reopenRejected = false) {
    return dataStatus === DataStatus.VERIFIED ||
      (reopenRejected && dataStatus === DataStatus.REJECTED)
      ? { dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null }
      : {};
  }

  // Only undecided content can be reviewed. reopenRejected matches
  // statusAfterEdit: only the overview is sent back to review by an edit; a
  // REJECTED event cannot be edited (assertEditable), so it is recreated.
  static assertReviewable(dataStatus: DataStatus, reopenRejected = false): void {
    if (dataStatus === DataStatus.VERIFIED) {
      throw new BusinessRuleViolationException(
        'Record is already verified; edit it to request a new review',
      );
    }
    if (dataStatus === DataStatus.REJECTED) {
      throw new BusinessRuleViolationException(
        reopenRejected
          ? 'Record is already rejected; edit it to request a new review'
          : 'Record is already rejected; delete it and create a new one',
      );
    }
  }

  // The reviewer must be neither the creator nor the latest substantive
  // editor. Ids can be numbers at runtime (bigint parser), hence String().
  static assertIndependentReviewer(
    createdBy: Id,
    latestEditor: Id,
    reviewerId: Id,
  ): void {
    if (sameId(createdBy, reviewerId)) {
      throw new BusinessRuleViolationException(
        'The reviewer must differ from the creator of the record',
      );
    }
    if (sameId(latestEditor, reviewerId)) {
      throw new BusinessRuleViolationException(
        'The reviewer must differ from the latest editor of the record',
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
