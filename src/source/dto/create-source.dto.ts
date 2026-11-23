import { Transform } from 'class-transformer';
import {
  IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, Max, MaxLength, Min,
} from 'class-validator';
import { SourceType } from '../entities/source.entity';

export class CreateSourceDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  title: string;

  @IsEnum(SourceType)
  sourceType: SourceType;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  publisher?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(2100)
  publicationYear?: number | null;

  @IsOptional()
  @MaxLength(500)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  url?: string | null;
}
