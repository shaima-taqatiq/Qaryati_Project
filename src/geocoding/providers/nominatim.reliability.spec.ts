import { Logger } from '@nestjs/common';
import { requestContext } from '../../common/context/request-context';
import { reliabilityDefaults } from '../geocoding.config';
import { NominatimProvider } from './nominatim.provider';

const village = (nameAr: string) => ({ nameAr, nameEn: null, governorate: { nameAr: 'District', nameEn: 'District' } });
const match = () => Response.json([{ display_name: 'Village', lat: '31', lon: '35' }]);
const status = (value: number) => new Response(null, { status: value });
const adapter = (settings: Partial<typeof reliabilityDefaults> = {}) => new NominatimProvider({
  searchUrl: 'https://fixture.example.test/search', userAgent: 'test', language: 'ar',
  reliability: { ...reliabilityDefaults, ...settings },
});
const tick = (ms: number) => jest.advanceTimersByTimeAsync(ms);

describe('Nominatim reliability', () => {
  let http: jest.SpiedFunction<typeof fetch>;
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    jest.spyOn(Math, 'random').mockReturnValue(0.5);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    http = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => match());
  });
  afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

  it.each([500, 502, 503, 504])('retries HTTP %i through the shared one-second limiter', async code => {
    http.mockResolvedValueOnce(status(code));
    const result = adapter().lookup(village('A'));
    await tick(999);
    expect(http).toHaveBeenCalledTimes(1);
    await tick(1);
    expect((await result).candidates).toHaveLength(1);
    expect(http).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403, 404, 501])('does not retry HTTP %i or cache the failure', async code => {
    http.mockResolvedValueOnce(status(code));
    const p = adapter();
    await expect(p.lookup(village('A'))).rejects.toMatchObject({ reason: 'http_error' });
    await tick(1000);
    await expect(p.lookup(village('A'))).resolves.toBeDefined();
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('limits transient socket failures to two total attempts', async () => {
    http.mockRejectedValue(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }));
    const failed = expect(adapter().lookup(village('A'))).rejects.toMatchObject({ reason: 'network' });
    await tick(7000);
    await failed;
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('backs off with capped exponential jitter when start spacing is already satisfied', async () => {
    const starts: number[] = [];
    http.mockImplementation(async () => {
      starts.push(performance.now());
      await new Promise(resolve => setTimeout(resolve, 1200));
      return status(503);
    });
    const fail = expect(adapter({ maxAttempts: 5, deadlineMs: 10000 }).lookup(village('A')))
      .rejects.toMatchObject({ reason: 'upstream' });
    await tick(10000);
    await fail;
    expect(starts).toEqual([0, 1350, 2850, 4650, 6600]);
  });

  it.each([null, '-1', '0.5', 'invalid'])('uses the fallback cooldown for Retry-After %p', async header => {
    const p = adapter();
    http.mockResolvedValueOnce(new Response(null, {
      status: 429, headers: header === null ? {} : { 'Retry-After': header },
    }));
    await expect(p.lookup(village('A'))).rejects.toMatchObject({ reason: 'cooldown' });
    await tick(59_999);
    await expect(p.lookup(village('B'))).rejects.toMatchObject({ reason: 'cooldown' });
    expect(http).toHaveBeenCalledTimes(1);
    await tick(1);
    await expect(p.lookup(village('B'))).resolves.toBeDefined();
  });

  it('rejects malformed JSON without retrying', async () => {
    http.mockResolvedValueOnce(new Response('{'));
    await expect(adapter().lookup(village('A'))).rejects.toMatchObject({ reason: 'invalid_response' });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('aborts slow body reads and bounds the retry by the remaining overall budget', async () => {
    http.mockImplementation(async () => ({ ok: true, json: () => new Promise(() => {}) } as Response));
    const failed = expect(adapter({ deadlineMs: 4000 }).lookup(village('A'))).rejects.toMatchObject({ status: 503 });
    await tick(3000);
    expect(http.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await tick(999);
    expect(http.mock.calls[1][1]?.signal?.aborted).toBe(false);
    await tick(1);
    await failed;
    expect(http.mock.calls[1][1]?.signal?.aborted).toBe(true);
  });

  it('charges the queue wait against the attempt budget', async () => {
    const p = adapter({ deadlineMs: 1500 });
    await p.lookup(village('A'));
    http.mockImplementation(() => new Promise(() => {}));
    const failed = expect(p.lookup(village('B'))).rejects.toMatchObject({ status: 503 });
    await tick(1499);
    expect(http.mock.calls[1][1]?.signal?.aborted).toBe(false);
    await tick(1);
    await failed;
    expect(http.mock.calls[1][1]?.signal?.aborted).toBe(true);
  });

  it('bounds queued distinct work and coalesces duplicates even at capacity', async () => {
    const p = adapter({ maxQueued: 1 });
    const a = p.lookup(village('A'));
    const b = p.lookup(village('B'));
    const duplicate = p.lookup(village(' B '));
    await expect(p.lookup(village('C'))).rejects.toMatchObject({ reason: 'queue_full' });
    await tick(1000);
    const results = await Promise.all([a, b, duplicate]);
    expect(results[2]).toEqual(results[1]);
    expect(http).toHaveBeenCalledTimes(2);
  });

  it.each(['4', 'Thu, 01 Jan 2026 00:00:05 GMT'])('shares Retry-After %s and serves cached results during cooldown', async header => {
    const p = adapter();
    const cached = await p.lookup(village('A'));
    await tick(1000);
    http.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': header } }));
    const limited = expect(p.lookup(village('B'))).rejects.toMatchObject({ reason: 'cooldown' });
    const waiting = expect(p.lookup(village('C'))).rejects.toMatchObject({ reason: 'cooldown' });
    await limited;
    await tick(3999);
    await waiting;
    await expect(p.lookup(village('D'))).rejects.toMatchObject({ reason: 'cooldown' });
    await expect(p.lookup(village('A'))).resolves.toEqual(cached);
    expect(http).toHaveBeenCalledTimes(2);
    await tick(1);
    await p.lookup(village('B'));
    expect(http).toHaveBeenCalledTimes(3);
  });

  it.each([true, false])('expires positive or empty entries at their own TTL (empty=%s)', async empty => {
    const p = adapter();
    if (empty) http.mockResolvedValueOnce(Response.json([]));
    const ttl = empty ? 300_000 : 86_400_000;
    const first = await p.lookup(village('A'));
    await tick(ttl - 1);
    expect(await p.lookup(village('A'))).toEqual(first);
    expect(http).toHaveBeenCalledTimes(1);
    await tick(1);
    await p.lookup(village('A'));
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('evicts the least recently accessed entry and isolates caller mutations', async () => {
    const p = adapter({ maxEntries: 2 });
    (await p.lookup(village('A'))).candidates.pop();
    await tick(1000);
    await p.lookup(village('B'));
    expect((await p.lookup(village('A'))).candidates).toHaveLength(1);
    await tick(1000);
    await p.lookup(village('C'));
    await p.lookup(village('A'));
    expect(http).toHaveBeenCalledTimes(3);
    await tick(1000);
    await p.lookup(village('B'));
    expect(http).toHaveBeenCalledTimes(4);
  });

  it('logs caller context, cache disposition, attempts and sanitized outcomes', async () => {
    const p = adapter();
    await requestContext.run({ requestId: 'lookup-1' }, async () => {
      await p.lookup(village('Private village'));
      await p.lookup(village('Private village'));
    });
    expect(Logger.prototype.log).toHaveBeenLastCalledWith({
      requestId: 'lookup-1', provider: 'nominatim', durationMs: 0, attempts: 0, cache: 'hit', outcome: 'success',
    });
    expect(Logger.prototype.log).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, cache: 'miss' }));
  });
});

