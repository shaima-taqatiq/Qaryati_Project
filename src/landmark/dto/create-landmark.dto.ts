import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { LandmarkType } from '../entities/landmark-type.enum';

export class CreateLandmarkDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @Matches(/^[^\x00]*$/)
  @MaxLength(200)
  name: string;

  @IsEnum(LandmarkType)
  landmarkType: LandmarkType;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sourceId: number;

  @IsOptional()
  @IsString()
  @Matches(/^[^\x00]*$/)
  description?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;
}
