import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { DataStatus } from '../../common/verification/data-status.enum';

// Only a review decision can be requested. PENDING and DISPUTED are derived
// by the conflict recalculation and are never set by a client.
export class UpdatePopulationStatusDto {
  @IsIn([DataStatus.VERIFIED, DataStatus.REJECTED], {
    message: 'status must be VERIFIED or REJECTED',
  })
  status: DataStatus.VERIFIED | DataStatus.REJECTED;

  @IsInt()
  @Min(0)
  version: number;

  // Required for REJECTED; optional for VERIFIED, but never blank when given.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((o: UpdatePopulationStatusDto) =>
    o.status === DataStatus.REJECTED || o.reason != null,
  )
  @IsString()
  @IsNotEmpty({ message: 'reason must not be blank' })
  @MaxLength(1000)
  reason?: string | null;
}
