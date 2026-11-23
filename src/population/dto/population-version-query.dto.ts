import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

import { toSafeInteger } from '../../common/utils/safe-integer';

// DELETE carries the expected version in the query string (ADR 003).
export class PopulationVersionQueryDto {
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
