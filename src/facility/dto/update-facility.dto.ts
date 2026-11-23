import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { toSafeInteger } from '../../common/utils/safe-integer';
import { CreateFacilityDto } from './create-facility.dto';

export class UpdateFacilityDto extends CreateFacilityDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}

export class FacilityVersionQueryDto {
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
