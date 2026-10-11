import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateNameOriginDto {
  @IsInt()
  @Min(0)
  version: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  meaning?: string;

  @IsOptional()
  @IsString()
  explanation?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceId?: number;
}
