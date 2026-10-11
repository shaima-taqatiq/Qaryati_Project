import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { NameType } from '../../entities/names/name-type.enum';

export class UpdateVillageNameDto {
  @IsInt()
  @Min(0)
  version: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;

  @IsOptional()
  @IsEnum(NameType)
  nameType?: NameType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  periodFrom?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  periodTo?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceId?: number;
}
