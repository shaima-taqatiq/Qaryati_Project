import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { toSafeInteger } from '../../common/utils/safe-integer';
import { PageQueryDto } from '../../common/dto/page-query.dto';

export class ListVillagesQueryDto extends PageQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;

    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  governorateId?: number;

  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  localAuthorityId?: number;
}
