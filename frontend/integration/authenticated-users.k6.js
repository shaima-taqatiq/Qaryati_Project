import http from 'k6/http';
import { check, fail } from 'k6';
import { Trend, Rate, Counter } from 'k6/metrics';

const base = __ENV.QARYATI_K6_BASE;
if (
  __ENV.QARYATI_K6_OWNED !== 'true' ||
  !/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(base || '') ||
  !/^qaryati_isolated_[a-f0-9]{20}$/.test(__ENV.QARYATI_K6_DATABASE || '') ||
  !__ENV.QARYATI_K6_EMAIL ||
  !__ENV.QARYATI_K6_PASSWORD ||
  !/^[a-f0-9]{20}$/.test(__ENV.QARYATI_K6_TAG || '')
) {
  throw new Error(
    'Use the owned integration runner; external targets and missing isolation metadata are rejected.',
  );
}
const successLatency = new Trend('successful_request_latency', true);
const unexpected = new Rate('unexpected_outcomes');
const operationLatency = {
  read: new Trend('authenticated_read_latency', true),
  create: new Trend('authenticated_create_latency', true),
  deactivate: new Trend('authenticated_update_latency', true),
};
const statuses = {
  200: new Counter('status_200'),
  201: new Counter('status_201'),
  204: new Counter('status_204'),
};
export const options = {
  discardResponseBodies: false,
  scenarios: {
    reads: {
      executor: 'shared-iterations',
      exec: 'readUsers',
      vus: 2,
      iterations: 100,
      maxDuration: '30s',
    },
    writes: {
      executor: 'shared-iterations',
      exec: 'writeUsers',
      vus: 1,
      iterations: 20,
      startTime: '31s',
      maxDuration: '30s',
    },
  },
  thresholds: {
    unexpected_outcomes: ['rate==0'],
    http_req_failed: ['rate==0'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'min', 'max'],
};
function observe(response, status, operation) {
  const ok = check(response, {
    [`${operation}: expected HTTP status`]: (r) => r.status === status,
  });
  if (statuses[response.status]) statuses[response.status].add(1);
  unexpected.add(!ok, { operation });
  if (ok) {
    successLatency.add(response.timings.duration, { operation });
    if (operationLatency[operation])
      operationLatency[operation].add(response.timings.duration);
  }
  if (!ok) fail('Unexpected response; payload deliberately omitted.');
}
function params(token, operation) {
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    tags: { operation },
    redirects: 0,
    timeout: '10s',
  };
}
export function setup() {
  const login = http.post(
    base + '/api/v1/auth/login',
    JSON.stringify({
      email: __ENV.QARYATI_K6_EMAIL,
      password: __ENV.QARYATI_K6_PASSWORD,
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      redirects: 0,
      timeout: '10s',
      tags: { phase: 'setup' },
    },
  );
  if (login.status !== 200 || !login.json('access_token'))
    fail('Isolated login failed; credentials omitted.');
  const token = login.json('access_token');
  for (let n = 0; n < 5; n++) {
    const warm = http.get(
      base + '/api/v1/users/paginated?page=1&size=20',
      params(token, 'warmup'),
    );
    if (warm.status !== 200) fail('Warmup failed.');
  }
  return { token };
}
export function readUsers({ token }) {
  const response = http.get(
    base + '/api/v1/users/paginated?page=1&size=20',
    params(token, 'read'),
  );
  observe(response, 200, 'read');
  if (
    !check(response, {
      'read: real paginated content': (r) => Array.isArray(r.json('content')),
    })
  ) {
    unexpected.add(true, { operation: 'read-shape' });
    fail('Invalid pagination contract.');
  }
}
export function writeUsers({ token }) {
  const suffix = `${__ENV.QARYATI_K6_TAG}_${__VU}_${__ITER}`;
  const created = http.post(
    base + '/api/v1/users',
    JSON.stringify({
      username: `load_${suffix}`,
      email: `load_${suffix}@example.test`,
      password: __ENV.QARYATI_K6_PASSWORD,
      role: 'VIEWER',
    }),
    params(token, 'create'),
  );
  observe(created, 201, 'create');
  const id = created.json('id');
  if (typeof id !== 'string' || !/^[1-9][0-9]*$/.test(id)) {
    unexpected.add(true, { operation: 'create-identity' });
    fail('Invalid exact user identity.');
  }
  observe(
    http.patch(
      base + `/api/v1/users/${id}/status`,
      JSON.stringify({ enabled: false }),
      params(token, 'deactivate'),
    ),
    200,
    'deactivate',
  );
}
export function teardown({ token }) {
  observe(
    http.post(base + '/api/v1/auth/logout', null, params(token, 'logout')),
    204,
    'logout',
  );
}
