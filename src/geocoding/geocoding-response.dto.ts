import type { GeocodingResult } from './geocoding-provider';

export class VillageCandidatesResponseDto implements GeocodingResult {
  villageId: number;
  provider: string;
  attribution: GeocodingResult['attribution'];
  candidates: GeocodingResult['candidates'];
}
