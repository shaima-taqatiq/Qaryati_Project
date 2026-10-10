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

export class CreateVillageNameDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;

  @IsEnum(NameType)
  nameType: NameType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  periodFrom?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  periodTo?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceId: number;
}
