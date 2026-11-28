import type { ConfigService } from '@nestjs/config';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';

// Second budget: every login attempt from one client IP, across all accounts.
export const LOGIN_IP_THROTTLER = 'ip';

function positiveInteger(
  config: ConfigService,
  key: string,
  fallback: number,
  maximum: number,
): number {
  const raw = config.get<string | number>(key);
  if (raw === undefined) return fallback;
  const value = String(raw);
  const parsed = Number(value);
  if (
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(parsed) ||
    parsed > maximum
  ) {
    throw new Error(
      key + ' must be a positive integer no greater than ' + maximum,
    );
  }
  return parsed;
}

export function loginRateLimitOptions(
  config: ConfigService,
): ThrottlerModuleOptions {
  const limit = positiveInteger(config, 'LOGIN_RATE_LIMIT', 5, 1000);
  const ttl = positiveInteger(
    config,
    'LOGIN_RATE_LIMIT_WINDOW_MS',
    60000,
    86400000,
  );
  // Per-account budgets are keyed by IP + email; this cap stops one IP from
  // spraying many accounts. Default: four account budgets.
  const ipLimit = positiveInteger(
    config,
    'LOGIN_RATE_LIMIT_PER_IP',
    limit * 4,
    4000,
  );
  if (ipLimit < limit) {
    throw new Error(
      'LOGIN_RATE_LIMIT_PER_IP must not be lower than LOGIN_RATE_LIMIT',
    );
  }
  // This verifies an explicit configuration profile, not physical database ownership.
  // The disposable provisioning harness must independently verify its PostgreSQL cluster.
  const isolatedTestProfile =
    config.get('NODE_ENV') === 'test' &&
    config.get('QARYATI_ISOLATED_TESTS') === 'true' &&
    ['127.0.0.1', 'localhost', '::1'].includes(String(config.get('DB_HOST'))) &&
    /^qaryati_(?:person2_isolated|isolated_[a-f0-9]{8,})$/.test(
      String(config.get('DB_DATABASE')),
    );
  if ((limit > 5 || ttl < 60000 || ipLimit > 20) && !isolatedTestProfile) {
    throw new Error(
      'A relaxed login limit requires NODE_ENV=test, QARYATI_ISOLATED_TESTS=true and a loopback disposable test database configuration.',
    );
  }
  return {
    throttlers: [
      { limit, ttl },
      { name: LOGIN_IP_THROTTLER, limit: ipLimit, ttl },
    ],
    errorMessage: 'Too many login attempts. Please try again later.',
  };
}
