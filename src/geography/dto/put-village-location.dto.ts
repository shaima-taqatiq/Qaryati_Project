import {
  IsDefined,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

const hasCoordinate = (o: PutVillageLocationDto): boolean =>
  o.latitude != null || o.longitude != null;

// Full replacement: an omitted field is stored as null. `version` is absent
// when the location is first created and required afterwards. geocodeProvider
// and geocodedAt are reserved for the geocoding integration and are rejected.
export class PutVillageLocationDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version?: number;

  @ValidateIf(hasCoordinate)
  @IsDefined({ message: 'latitude and longitude must be provided together' })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @ValidateIf(hasCoordinate)
  @IsDefined({ message: 'latitude and longitude must be provided together' })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-180)
  @Max(180)
  longitude?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  // Loose sanity range (Dead Sea shore to Everest) that catches unit mistakes
  // and keeps the value inside NUMERIC(7,2).
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-500)
  @Max(9000)
  elevationM?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(999999.999)
  areaKm2?: number | null;
}
