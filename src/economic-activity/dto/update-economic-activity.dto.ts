import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { toSafeInteger } from '../../common/utils/safe-integer';
import { CreateEconomicActivityDto } from './create-economic-activity.dto';

export class UpdateEconomicActivityDto extends CreateEconomicActivityDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}

export class EconomicActivityVersionQueryDto {
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
