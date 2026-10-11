import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateNameOriginDto {
  @IsString()
  @IsNotEmpty()
  meaning: string;

  @IsOptional()
  @IsString()
  explanation?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceId: number;
}
