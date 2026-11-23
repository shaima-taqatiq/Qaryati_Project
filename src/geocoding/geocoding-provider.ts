import type { VillageResponseDto } from '../village/dto/village-response.dto';

export const GEOCODING_PROVIDER = Symbol('GEOCODING_PROVIDER');

export type GeocodingVillage = Pick<VillageResponseDto, 'nameAr' | 'nameEn'> & {
  governorate: Pick<VillageResponseDto['governorate'], 'nameAr' | 'nameEn'>;
};

export interface GeocodingCandidate {
  label: string;
  latitude: number;
  longitude: number;
}

export interface GeocodingResult {
  provider: string;
  attribution: { text: string; url: string };
  candidates: GeocodingCandidate[];
}

export interface GeocodingProvider {
  lookup(village: GeocodingVillage, deadline?: number): Promise<GeocodingResult>;
}
