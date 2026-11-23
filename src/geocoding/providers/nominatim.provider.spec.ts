import { ConfigService } from '@nestjs/config';
import { loadGeocodingConfig } from '../geocoding.config';
import { NominatimProvider } from './nominatim.provider';

const endpoint = 'https://geocoder.example.test/search';
const config = { searchUrl: endpoint, userAgent: 'Qaryati-Test/1.0', language: 'ar' as const };
const village = { nameAr: 'بيت لحم', nameEn: 'Bayt & Lahm', governorate: { nameAr: 'محافظة بيت لحم', nameEn: 'District #1' } };
const place = { display_name: ' Village spring ', lat: '31.705', lon: '35.202' };

describe('Nominatim provider', () => {
  let http: jest.SpiedFunction<typeof fetch>;
  beforeEach(() => {
    http = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(['ar', 'en'] as const)('encodes the stored village and governorate names in %s', async language => {
    http.mockResolvedValueOnce(Response.json([place]));
    const result = await new NominatimProvider({ ...config, language }).lookup(village);
    expect(http).toHaveBeenCalledTimes(1);
    const [target, options] = http.mock.calls[0];
    const url = new URL(String(target));
    expect(url.origin + url.pathname).toBe(endpoint);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: language === 'ar' ? 'بيت لحم, محافظة بيت لحم' : 'Bayt & Lahm, District #1',
      format: 'jsonv2', limit: '3', 'accept-language': language,
    });
    expect(options).toMatchObject({ headers: { 'User-Agent': config.userAgent, Accept: 'application/json' }, redirect: 'error' });
    expect(result).toEqual({ provider: 'nominatim', attribution: {
      text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright',
    }, candidates: [{ label: 'Village spring', latitude: 31.705, longitude: 35.202 }] });
  });

  it('uses Arabic when an English village name is unavailable', async () => {
    http.mockResolvedValueOnce(Response.json([]));
    await new NominatimProvider({ ...config, language: 'en' }).lookup({ ...village, nameEn: null });
    expect(new URL(String(http.mock.calls[0][0])).searchParams.get('q')).toBe('بيت لحم, District #1');
  });

  it('keeps ambiguous matches in provider order and accepts coordinate boundaries', async () => {
    http.mockResolvedValueOnce(Response.json([
      { display_name: 'First', lat: '-90', lon: 180 }, { display_name: 'Second', lat: 90, lon: '-180' },
    ]));
    expect((await new NominatimProvider(config).lookup(village)).candidates).toEqual([
      { label: 'First', latitude: -90, longitude: 180 }, { label: 'Second', latitude: 90, longitude: -180 },
    ]);
  });

  it('returns an empty candidate list for a genuine empty array', async () => {
    http.mockResolvedValueOnce(Response.json([]));
    expect((await new NominatimProvider(config).lookup(village)).candidates).toEqual([]);
  });

  it.each([null, {}, { results: [place] }, [null], [[]], [place, {}], [{ ...place, display_name: ' ' }],
    [{ lat: 1, lon: 2 }], [{ display_name: 'x', lat: 0 }], [place, place, place, place],
    ...['', ' ', null, false, [], '0x10', 'NaN', 'Infinity', '31N', '90.001', -91].map(lat => [{ ...place, lat }]),
    [{ ...place, lon: '180.001' }], [{ ...place, lon: -181 }],
  ].map(payload => ({ payload })))('rejects invalid response %#', async ({ payload }) => {
    http.mockResolvedValueOnce(Response.json(payload));
    await expect(new NominatimProvider(config).lookup(village)).rejects.toMatchObject({ status: 503 });
  });

  it.each([new Response('invalid JSON'), new Response('[]', { status: 429 }), new Response('[]', { status: 400 })])(
    'rejects malformed JSON or an unsuccessful HTTP response %#', async response => {
      http.mockResolvedValueOnce(response);
      await expect(new NominatimProvider(config).lookup(village)).rejects.toMatchObject({ status: 503 });
      expect(http).toHaveBeenCalledTimes(1);
    });

  it('maps a transport failure to the shared external service error', async () => {
    await expect(new NominatimProvider(config).lookup(village)).rejects.toMatchObject({
      status: 503, response: { code: 'EXTERNAL_SERVICE_UNAVAILABLE' },
    });
  });

  it('does not issue a request when disabled', async () => {
    await expect(new NominatimProvider(null).lookup(village)).rejects.toMatchObject({ status: 503 });
    expect(http).not.toHaveBeenCalled();
  });
});

describe('geocoding configuration', () => {
  const load = (values: Record<string, string>) =>
    loadGeocodingConfig(new ConfigService({ NOMINATIM_SEARCH_URL: '', NOMINATIM_USER_AGENT: '',
      NOMINATIM_ALLOW_PUBLIC: 'false', NOMINATIM_LANGUAGE: 'ar', ...values }));
  it('defaults to disabled', () => expect(load({})).toBeNull());
  it.each(['https://nominatim.openstreetmap.org/search', 'https://NOMINATIM.OPENSTREETMAP.ORG./search'])(
    'requires explicit public-service opt-in for %s', url => {
      expect(() => load({ NOMINATIM_SEARCH_URL: url, NOMINATIM_USER_AGENT: config.userAgent })).toThrow('ALLOW_PUBLIC');
    });
  it('accepts an explicitly configured public service', () => {
    expect(load({ NOMINATIM_SEARCH_URL: 'https://nominatim.openstreetmap.org/search', NOMINATIM_ALLOW_PUBLIC: 'true',
      NOMINATIM_USER_AGENT: config.userAgent })).toMatchObject({ language: 'ar' });
  });
  it.each(['http://remote.test/search', 'https://user:pass@remote.test/search', endpoint + '?q=x', endpoint + '#x'])(
    'rejects invalid endpoint %s', url => expect(() => load({ NOMINATIM_SEARCH_URL: url })).toThrow());
  it('requires an identity for an enabled service', () => expect(() => load({ NOMINATIM_SEARCH_URL: endpoint })).toThrow('USER_AGENT'));
  it('rejects unsupported language settings', () => expect(() => load({
    NOMINATIM_SEARCH_URL: endpoint, NOMINATIM_USER_AGENT: config.userAgent, NOMINATIM_LANGUAGE: 'de',
  })).toThrow('LANGUAGE'));
});
