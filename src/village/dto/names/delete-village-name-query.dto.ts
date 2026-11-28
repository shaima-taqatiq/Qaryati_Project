import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class DeleteVillageNameQueryDto {
  @Transform(({ value }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN,
  )
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
