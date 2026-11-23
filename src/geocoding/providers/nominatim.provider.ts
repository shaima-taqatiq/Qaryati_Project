import { Inject, Injectable } from '@nestjs/common';
import { ProviderFailure, ProviderReliability } from '../provider-reliability';
import { GEOCODING_CONFIG, type NominatimConfig } from '../geocoding.config';
import type { GeocodingCandidate, GeocodingProvider, GeocodingResult, GeocodingVillage } from '../geocoding-provider';

const candidateLimit = 3;

function coordinate(value: unknown, bound: number): number {
  // Nominatim jsonv2 returns decimal strings. Reject coercions such as null or whitespace to zero.
  const number = typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || Math.abs(number) > bound) {
    throw new ProviderFailure('invalid_response');
  }
  return number;
}

function candidate(value: unknown): GeocodingCandidate {
  if (!value || typeof value !== 'object' || !('display_name' in value) ||
      typeof value.display_name !== 'string' || !value.display_name.trim() || !('lat' in value) || !('lon' in value)) {
    throw new ProviderFailure('invalid_response');
  }
  return { label: value.display_name.trim(), latitude: coordinate(value.lat, 90), longitude: coordinate(value.lon, 180) };
}

@Injectable()
export class NominatimProvider implements GeocodingProvider {
  private readonly reliability: ProviderReliability;

  constructor(@Inject(GEOCODING_CONFIG) private readonly config: NominatimConfig | null) {
    this.reliability = new ProviderReliability('nominatim', config?.reliability);
  }

  async lookup(village: GeocodingVillage, deadline?: number): Promise<GeocodingResult> {
    if (!this.config) return this.reliability.lookup('');
    const { searchUrl, userAgent, language } = this.config;
    const name = (place: { nameAr: string; nameEn: string | null }) =>
      language === 'en' ? place.nameEn?.trim() || place.nameAr.trim() : place.nameAr.trim() || place.nameEn?.trim();
    const terms = [name(village), name(village.governorate)].map(term =>
      (term ?? '').normalize('NFC').trim().replace(/\s+/gu, ' '));
    const key = JSON.stringify(['nominatim', searchUrl, language, candidateLimit, ...terms]);
    const url = new URL(searchUrl);
    url.search = new URLSearchParams({
      q: terms.join(', '),
      format: 'jsonv2', limit: String(candidateLimit), 'accept-language': language,
    }).toString();

    return this.reliability.lookup(key, signal => this.request(url, userAgent, signal), deadline);
  }

  private async request(url: URL, userAgent: string, signal: AbortSignal): Promise<GeocodingResult> {
    let payload: unknown;
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': userAgent },
        redirect: 'error', signal,
      });
      if (!response.ok) {
        if (response.status === 429) this.reliability.cooldown(response.headers.get('retry-after'));
        void response.body?.cancel().catch(() => undefined);
        if (response.status === 429) throw new ProviderFailure('cooldown');
        throw new ProviderFailure([500, 502, 503, 504].includes(response.status) ? 'upstream' : 'http_error');
      }
      payload = await response.json();
    } catch (error) {
      if (error instanceof ProviderFailure) throw error;
      if (signal.aborted) throw new ProviderFailure('timeout');
      const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : undefined;
      const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
      const transient = ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH',
        'EHOSTUNREACH', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
        'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET'];
      throw new ProviderFailure(transient.includes(String(code)) ? 'network' :
        error && typeof error === 'object' && 'name' in error && error.name === 'SyntaxError' ? 'invalid_response' : 'http_error');
    }
    if (!Array.isArray(payload) || payload.length > candidateLimit) {
      throw new ProviderFailure('invalid_response');
    }
    return {
      provider: 'nominatim',
      attribution: { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
      candidates: payload.map(candidate),
    };
  }
}
