import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdatePopulationDto {
  @IsInt()
  @Min(0)
  version: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  populationValue?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  referenceYear?: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'referenceDate must be in YYYY-MM-DD format',
  })
  @IsISO8601({ strict: true })
  referenceDate?: string | null;

  // @IsOptional lets null through so PopulationPolicy can reject it with 422.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceId?: number | null;

  @IsOptional()
  @IsString()
  note?: string | null;
}
