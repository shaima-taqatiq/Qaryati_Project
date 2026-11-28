import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateBy,
} from 'class-validator';

import { DataStatus } from '../../common/verification/data-status.enum';
import { toSafeInteger } from '../../common/utils/safe-integer';

const PG_INT_MIN = -2147483648;
const PG_INT_MAX = 2147483647;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class PutHistoricalOverviewDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version?: number;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  overview: string;

  // GET returns sourceId as a string; accept that exact decimal form back.
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sourceId: number;
}

// Editable event content. PUT replaces all of it: an omitted optional field
// is stored as null.
export class HistoricalEventContentDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(PG_INT_MIN)
  @Max(PG_INT_MAX)
  yearFrom?: number | null;

  @IsOptional()
  @IsInt()
  @Min(PG_INT_MIN)
  @Max(PG_INT_MAX)
  yearTo?: number | null;
}

export class CreateHistoricalEventDto extends HistoricalEventContentDto {
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sourceId: number;
}

// The source is part of an event's identity (decision 18): it is fixed at
// creation, so PUT does not accept sourceId (400 via the global whitelist).
export class UpdateHistoricalEventDto extends HistoricalEventContentDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}

// Review decision for an overview or event. PENDING is never set by a
// client, and DISPUTED is not used for History (no automatic conflicts).
export class UpdateHistoryStatusDto {
  @IsIn([DataStatus.VERIFIED, DataStatus.REJECTED], {
    message: 'status must be VERIFIED or REJECTED',
  })
  status: DataStatus.VERIFIED | DataStatus.REJECTED;

  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;

  // Required for REJECTED; optional for VERIFIED, but never blank when given.
  @Transform(trim)
  @ValidateIf(
    (o: UpdateHistoryStatusDto) =>
      o.status === DataStatus.REJECTED || o.reason != null,
  )
  @IsString()
  @IsNotEmpty({ message: 'reason must not be blank' })
  @MaxLength(1000)
  reason?: string | null;
}

// DELETE carries the expected version in the query string.
export class HistoricalEventVersionQueryDto {
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}

export class ListHistoricalEventsQueryDto {
  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  @ValidateBy({
    name: 'safePageOffset',
    validator: {
      validate: (page, args) => {
        const size = (args!.object as ListHistoricalEventsQueryDto).size;

        if (
          !Number.isSafeInteger(page) ||
          page < 1 ||
          !Number.isSafeInteger(size) ||
          size < 1 ||
          size > 100
        ) {
          return true;
        }

        return (
          BigInt(page - 1) * BigInt(size) <= BigInt(Number.MAX_SAFE_INTEGER)
        );
      },
      defaultMessage: () => 'page and size must produce a safe integer offset',
    },
  })
  page = 1;

  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(100)
  size = 20;
}

export class HistoricalOverviewResponseDto {
  villageId: string;
  overview: string;
  sourceId: string;
  dataStatus: DataStatus;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string | null;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  version: number;
}

export class HistoricalEventResponseDto {
  id: string;
  villageId: string;
  yearFrom: number | null;
  yearTo: number | null;
  title: string;
  description: string | null;
  sourceId: string;
  dataStatus: DataStatus;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string | null;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  version: number;
}
