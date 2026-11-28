import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import {
  CompassDirection,
  NearbyPlaceType,
} from '../entities/nearby-place.entity';
import { toSafeInteger } from '../../common/utils/safe-integer';

// Body for POST and (as a full replacement) PUT. An omitted optional field is
// stored as null.
export class CreateNearbyPlaceDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsEnum(NearbyPlaceType)
  placeType: NearbyPlaceType;

  // GET returns this ID as a string; accept that exact decimal form back.
  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  nearbyVillageId?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999.99)
  distanceKm?: number | null;

  @IsOptional()
  @IsEnum(CompassDirection)
  direction?: CompassDirection | null;
}

export class UpdateNearbyPlaceDto extends CreateNearbyPlaceDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}

// DELETE carries the expected version in the query string.
export class NearbyPlaceVersionQueryDto {
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
