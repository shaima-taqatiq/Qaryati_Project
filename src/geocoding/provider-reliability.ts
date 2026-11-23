import { Logger } from '@nestjs/common';
import { requestContext } from '../common/context/request-context';
import { ExternalServiceException } from '../common/errors/exceptions/external-service.exception';
import type { GeocodingResult } from './geocoding-provider';
import { reliabilityDefaults } from './geocoding.config';

type Failure = 'timeout' | 'network' | 'upstream' | 'invalid_response' | 'http_error'
  | 'cooldown' | 'queue_full' | 'deadline' | 'disabled';

export class ProviderFailure extends ExternalServiceException {
  constructor(readonly reason: Failure) {
    super(reason === 'disabled' ? 'Geocoding is disabled' : 'Geocoding provider unavailable');
  }
}

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
type Attempt = (signal: AbortSignal) => Promise<GeocodingResult>;
type Flight = { counter: { attempts: number }; result: Promise<GeocodingResult> };

export class ProviderReliability {
  private readonly logger = new Logger(ProviderReliability.name);
  private readonly cache = new Map<string, { expires: number; result: GeocodingResult }>();
  private readonly flights = new Map<string, Flight>();
  private active = 0;
  private nextStart = 0;
  private cooldownUntil = 0;

  constructor(private readonly provider: string, private readonly settings = reliabilityDefaults) {}

  cooldown(header: string | null) {
    let ms = 60_000;
    if (header && /^\d+$/.test(header)) ms = Number(header) * 1000;
    else if (header && /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*(?:,| )/i.test(header)) {
      // Date.parse alone also accepts invalid delay values such as "-1" as dates.
      const retryAt = Date.parse(header);
      if (Number.isFinite(retryAt)) ms = retryAt - Date.now();
    }
    this.cooldownUntil = Math.max(this.cooldownUntil, performance.now() + Math.max(1000, ms));
  }

  async lookup(key: string, attempt?: Attempt, deadline?: number): Promise<GeocodingResult> {
    const start = performance.now();
    const requestId = requestContext.getStore()?.requestId ?? 'unknown';
    let cache = 'miss';
    let outcome = 'success';
    let flight: Flight | undefined;
    try {
      if (!attempt) throw new ProviderFailure('disabled');
      const entry = this.cache.get(key);
      if (entry) {
        this.cache.delete(key);
        if (entry.expires > start) {
          cache = 'hit';
          this.cache.set(key, entry);
          return structuredClone(entry.result);
        }
      }
      flight = this.flights.get(key);
      if (flight) {
        cache = 'coalesced';
      } else {
        if (start < this.cooldownUntil) throw new ProviderFailure('cooldown');
        // Bound all distinct outstanding work, including requests in backoff.
        if (this.flights.size >= this.settings.maxQueued + 1 ||
            (start < this.nextStart && this.flights.size - this.active >= this.settings.maxQueued)) {
          throw new ProviderFailure('queue_full');
        }
        const counter = { attempts: 0 };
        const result = this.run(deadline ?? start + this.settings.deadlineMs, attempt, counter)
          .then(result => {
            const ttl = result.candidates.length ? this.settings.positiveTtlMs : this.settings.emptyTtlMs;
            if (this.cache.size >= this.settings.maxEntries) this.cache.delete(this.cache.keys().next().value!);
            this.cache.set(key, { expires: performance.now() + ttl, result });
            return result;
          }).finally(() => this.flights.delete(key));
        flight = { result, counter };
        this.flights.set(key, flight);
      }
      return structuredClone(await flight.result);
    } catch (error) {
      outcome = error instanceof ProviderFailure ? error.reason : 'failure';
      throw error;
    } finally {
      this.logger.log({ requestId, provider: this.provider, durationMs: Math.round(performance.now() - start),
        attempts: flight?.counter.attempts ?? 0, cache, outcome });
    }
  }

  private async run(deadline: number, attempt: Attempt, flight: Flight['counter']) {
    for (;;) {
      const now = performance.now();
      if (now < this.cooldownUntil) throw new ProviderFailure('cooldown');
      if (Math.max(now, this.nextStart) >= deadline) throw new ProviderFailure('deadline');
      if (now < this.nextStart) {
        await delay(Math.ceil(this.nextStart - now));
        continue; // Recheck after waking: another caller may have acquired the slot.
      }

      this.nextStart = now + 1000;
      flight.attempts++;
      try {
        return await this.timedAttempt(attempt, Math.min(this.settings.attemptTimeoutMs, deadline - now));
      } catch (error) {
        if (!(error instanceof ProviderFailure) || !['timeout', 'network', 'upstream'].includes(error.reason)
            || flight.attempts >= this.settings.maxAttempts) throw error;
        const ceiling = Math.min(1000, 200 * 2 ** (flight.attempts - 1));
        const backoff = Math.ceil(ceiling * (0.5 + Math.random() / 2));
        if (Math.max(this.nextStart, performance.now() + backoff) >= deadline) throw new ProviderFailure('deadline');
        await delay(backoff);
      }
    }
  }

  private async timedAttempt(attempt: Attempt, budget: number) {
    this.active++;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new ProviderFailure('timeout'));
        controller.abort();
      }, Math.ceil(budget));
    });
    try {
      return await Promise.race([attempt(controller.signal), timeout]);
    } finally {
      this.active--;
      clearTimeout(timer!);
    }
  }
}
