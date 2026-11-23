import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { toSafeInteger } from '../../common/utils/safe-integer';
import { EconomicActivityCategory } from '../entities/economic-activity.entity';

const sortOptions = ['id,asc', 'id,desc', 'name,asc', 'name,desc', 'createdAt,asc', 'createdAt,desc'] as const;

export class ListEconomicActivitiesQueryDto extends PageQueryDto {
  // Validate the original query text before the inherited numeric conversion can round it.
  @Transform(({ obj, key }) => toSafeInteger(obj[key]))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  override page = 1;

  @Transform(({ obj, key }) => toSafeInteger(obj[key]))
  override size = 20;

  @IsOptional()
  @IsEnum(EconomicActivityCategory)
  category?: EconomicActivityCategory;

  @IsIn(sortOptions)
  override sort: typeof sortOptions[number] = 'id,asc';
}
