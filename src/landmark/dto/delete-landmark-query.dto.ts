import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class DeleteLandmarkQueryDto {
  @Transform(({ value }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN,
  )
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
