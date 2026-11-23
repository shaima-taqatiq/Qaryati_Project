import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { CulturalElementCategory } from '../entities/cultural-element-category.enum';

export class CreateCulturalElementDto {
  @IsEnum(CulturalElementCategory)
  category: CulturalElementCategory;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @Matches(/^[^\0]*$/)
  name: string;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sourceId: number;

  @IsOptional()
  @IsString()
  @Matches(/^[^\0]*$/)
  description?: string | null;
}
