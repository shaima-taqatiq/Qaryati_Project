import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { NameType } from '../../entities/names/name-type.enum';
import {
  toSafeInteger,
  toSafeSignedInteger,
} from '../../../common/utils/safe-integer';

export class CreateVillageNameDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/)
  @MaxLength(150)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;

  @IsEnum(NameType)
  nameType: NameType;

  @IsOptional()
  @Transform(({ value }) => toSafeSignedInteger(value))
  @IsInt()
  @Min(-2147483648)
  @Max(2147483647)
  periodFrom?: number;

  @IsOptional()
  @Transform(({ value }) => toSafeSignedInteger(value))
  @IsInt()
  @Min(-2147483648)
  @Max(2147483647)
  periodTo?: number;

  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sourceId: number;
}
