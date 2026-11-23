import { Transform, TransformFnParams } from 'class-transformer';
import { IsEnum, IsOptional, Max, Min, IsInt } from 'class-validator';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { DataStatus } from '../../common/verification/data-status.enum';
import { CulturalElementCategory } from '../entities/cultural-element-category.enum';

// Check the original query value before PageQueryDto's numeric coercion.
function decimalParameter({ obj, key }: TransformFnParams): number {
  const raw = obj[key];
  return typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
}

export class ListCulturalElementsQueryDto extends PageQueryDto {
  @Transform(decimalParameter)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  override page = 1;

  @Transform(decimalParameter)
  override size = 20;

  @IsOptional()
  @IsEnum(CulturalElementCategory)
  category?: CulturalElementCategory;

  @IsOptional()
  @IsEnum(DataStatus)
  dataStatus?: DataStatus;
}
