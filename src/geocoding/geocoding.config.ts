import { ConfigService } from '@nestjs/config';

export const GEOCODING_CONFIG = Symbol('GEOCODING_CONFIG');

export const reliabilityDefaults = {
  attemptTimeoutMs: 3000, deadlineMs: 7000, maxAttempts: 2, maxQueued: 8,
  positiveTtlMs: 86_400_000, emptyTtlMs: 300_000, maxEntries: 1000,
};

export interface NominatimConfig {
  reliability?: typeof reliabilityDefaults;
  searchUrl: string;
  userAgent: string;
  language: 'ar' | 'en';
}

export function loadGeocodingConfig(config: ConfigService): NominatimConfig | null {
  const endpoint = config.get<string>('NOMINATIM_SEARCH_URL')?.trim();
  if (!endpoint) return null;

  const url = new URL(endpoint);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('NOMINATIM_SEARCH_URL must be an HTTPS endpoint (HTTP allowed on loopback) without credentials, query or fragment');
  }
  if (url.hostname.replace(/\.$/, '') === 'nominatim.openstreetmap.org' &&
      config.get<string>('NOMINATIM_ALLOW_PUBLIC') !== 'true') {
    throw new Error('Public Nominatim requires NOMINATIM_ALLOW_PUBLIC=true');
  }
  const userAgent = config.get<string>('NOMINATIM_USER_AGENT')?.trim();
  if (!userAgent || !/^[\x20-\x7E]+$/.test(userAgent)) {
    throw new Error('Configure an identifying NOMINATIM_USER_AGENT using printable ASCII');
  }
  const language = config.get<string>('NOMINATIM_LANGUAGE') ?? 'ar';
  if (language !== 'ar' && language !== 'en') throw new Error('NOMINATIM_LANGUAGE must be ar or en');
  const read = (key: string, fallback: number, min = 1, max = 2_147_483_647) => {
    const raw = config.get<string>(key);
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || value < min || value > max) {
      throw new Error(`${key} must be an integer between ${min} and ${max}`);
    }
    return value;
  };
  const d = reliabilityDefaults;
  return { searchUrl: url.href, userAgent, language, reliability: {
    attemptTimeoutMs: read('GEOCODING_ATTEMPT_TIMEOUT_MS', d.attemptTimeoutMs),
    deadlineMs: read('GEOCODING_DEADLINE_MS', d.deadlineMs),
    maxAttempts: read('GEOCODING_MAX_ATTEMPTS', d.maxAttempts, 1, 5),
    maxQueued: read('GEOCODING_MAX_QUEUED', d.maxQueued, 0, 1000),
    positiveTtlMs: read('GEOCODING_POSITIVE_TTL_MS', d.positiveTtlMs),
    emptyTtlMs: read('GEOCODING_EMPTY_TTL_MS', d.emptyTtlMs),
    maxEntries: read('GEOCODING_CACHE_ENTRIES', d.maxEntries, 1, 100_000),
  } };
}
