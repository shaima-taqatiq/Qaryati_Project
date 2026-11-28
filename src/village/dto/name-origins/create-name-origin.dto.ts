import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { toSafeInteger } from '../../../common/utils/safe-integer';

export class CreateNameOriginDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/)
  meaning: string;

  @IsOptional()
  @IsString()
  explanation?: string;

  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sourceId: number;
}
