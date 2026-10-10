import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateVillageDto {
  @IsString()
  @MaxLength(150)
  nameAr: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  governorateId: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  localAuthorityId?: number | null;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  version: number;
}
