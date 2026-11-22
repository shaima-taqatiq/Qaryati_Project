import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationRecord } from '../entities/population-record.entity';
import { PopulationRecordMapper } from './population-record.mapper';

const entity = (overrides: Partial<PopulationRecord> = {}): PopulationRecord =>
  ({
    id: 1,
    villageId: '2',
    populationValue: 1000,
    referenceYear: 2017,
    referenceDate: null,
    sourceId: '3',
    note: null,
    dataStatus: DataStatus.PENDING,
    createdBy: '4',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    updatedBy: null,
    verifiedBy: null,
    verifiedAt: null,
    reviewedBy: null,
    reviewedAt: null,
    reviewReason: null,
    version: 1,
    ...overrides,
  }) as PopulationRecord;

describe('PopulationRecordMapper', () => {
  it('maps the review and editor fields as null for a fresh record', () => {
    expect(PopulationRecordMapper.toResponse(entity())).toMatchObject({
      updatedBy: null,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
    });
  });

  it('exposes ids as strings and keeps the review timestamp', () => {
    const reviewedAt = new Date('2026-02-03T04:05:06Z');

    const response = PopulationRecordMapper.toResponse(
      entity({
        // bigint columns are parsed to numbers at runtime (postgres-types.ts)
        updatedBy: 7 as unknown as string,
        reviewedBy: 8 as unknown as string,
        reviewedAt,
        reviewReason: 'matches census table 4',
      }),
    );

    expect(response.updatedBy).toBe('7');
    expect(response.reviewedBy).toBe('8');
    expect(response.reviewedAt).toBe(reviewedAt);
    expect(response.reviewReason).toBe('matches census table 4');
  });

  it('keeps reviewed_* independent from the active verification', () => {
    // A reopened record: no active approval, but the last review is retained.
    const response = PopulationRecordMapper.toResponse(
      entity({
        dataStatus: DataStatus.PENDING,
        verifiedBy: null,
        verifiedAt: null,
        reviewedBy: '8',
        reviewedAt: new Date('2026-02-03T00:00:00Z'),
      }),
    );

    expect(response.verifiedBy).toBeNull();
    expect(response.reviewedBy).toBe('8');
  });

  it('maps a missing value to null instead of the string "undefined"', () => {
    const legacy = entity();
    delete (legacy as Partial<PopulationRecord>).updatedBy;
    delete (legacy as Partial<PopulationRecord>).reviewedBy;
    delete (legacy as Partial<PopulationRecord>).reviewedAt;
    delete (legacy as Partial<PopulationRecord>).reviewReason;

    expect(PopulationRecordMapper.toResponse(legacy)).toMatchObject({
      updatedBy: null,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
    });
  });
});
