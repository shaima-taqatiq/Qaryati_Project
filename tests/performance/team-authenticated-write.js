
import http from 'k6/http';
import { check, fail } from 'k6';
import { Rate, Counter } from 'k6/metrics';

const base = __ENV.QARYATI_K6_BASE;
const tag = __ENV.QARYATI_K6_TAG;
const sourceId = Number(__ENV.QARYATI_K6_SOURCE_ID);
const governorateId = Number(__ENV.QARYATI_K6_GOVERNORATE_ID);

if (
  __ENV.QARYATI_K6_OWNED !== 'true' ||
  !/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(base || '') ||
  __ENV.QARYATI_K6_DATABASE !== 'qaryati_test' ||
  !/^[a-f0-9]{20}$/.test(tag || '') ||
  !__ENV.QARYATI_K6_EMAIL ||
  !__ENV.QARYATI_K6_PASSWORD ||
  !Number.isSafeInteger(sourceId) ||
  sourceId < 1 ||
  !Number.isSafeInteger(governorateId) ||
  governorateId < 1
) {
  throw new Error('Owned isolated runner required.');
}

const unexpected = new Rate('unexpected_outcomes');
const completed = new Counter('completed_workflows');

const operations = [
  'village_create',
  'village_update',
  'population_create',
  'population_update',
  'history_create',
  'history_update',
];

const thresholds = {
  http_req_failed: ['rate==0'],
  unexpected_outcomes: ['rate==0'],
  checks: ['rate==1'],
  completed_workflows: ['count==50'],
};

for (const operation of operations) {
  thresholds[`http_req_duration{operation:${operation}}`] = [
    'p(95)<1000',
  ];
}

export const options = {
  scenarios: {
    team_writes: {
      executor: 'shared-iterations',
      vus: 5,
      iterations: 50,
      maxDuration: '2m',
    },
  },
  thresholds,
  summaryTrendStats: [
    'avg', 'med', 'p(95)', 'p(99)', 'min', 'max',
  ],
};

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

function requireCheck(ok, name) {
  check(ok, { [name]: (value) => value === true });
  unexpected.add(!ok);

  if (!ok) {
    fail(name + ' failed; response omitted.');
  }
}

function write(method, url, payload, token, operation, status) {
  const response = http.request(
    method,
    base + url,
    JSON.stringify(payload),
    params(token, operation)
  );

  requireCheck(
    response.status === status,
    operation + ': expected HTTP status'
  );

  const body = response.json();

  requireCheck(
    body !== null &&
    typeof body === 'object' &&
    /^[1-9][0-9]*$/.test(String(body.id)) &&
    Number.isSafeInteger(Number(body.version)) &&
    body.version !== null &&
    body.version !== undefined &&
    Number(body.version) >= 0,
    operation + ': valid identity and version'
  );

  return body;
}

function verifyUpdate(before, after, operation) {
  requireCheck(
    String(before.id) === String(after.id) &&
    Number(after.version) === Number(before.version) + 1,
    operation + ': identity and version increment'
  );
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
      tags: { operation: 'login' },
      redirects: 0,
      timeout: '10s',
    }
  );

  requireCheck(login.status === 200, 'Login status');

  const token = login.json('access_token');

  requireCheck(
    typeof token === 'string' && token.length > 0,
    'JWT received'
  );

  return { token };
}

export default function ({ token }) {
  const suffix = `${tag}-${__VU}-${__ITER}`;
  const villages = '/api/v1/villages';

  // 1. Create village
  const village = write(
    'POST',
    villages,
    {
      slug: `k6-team-${suffix}`,
      nameAr: 'قرية اختبار الأداء',
      nameEn: `Performance village ${suffix}`,
      governorateId,
    },
    token,
    'village_create',
    201
  );

  const villagePath = `${villages}/${village.id}`;

  // 2. Update village
  const updatedVillage = write(
    'PUT',
    villagePath,
    {
      nameAr: 'قرية اختبار الأداء المعدلة',
      nameEn: `Updated village ${suffix}`,
      governorateId,
      version: Number(village.version),
    },
    token,
    'village_update',
    200
  );

  verifyUpdate(village, updatedVillage, 'Village');

  // 3. Create population record
  const population = write(
    'POST',
    `${villagePath}/population`,
    {
      populationValue: 1000,
      referenceYear: 2020,
      sourceId,
      note: 'Synthetic performance fixture',
    },
    token,
    'population_create',
    201
  );

  // 4. Update population record
  const updatedPopulation = write(
    'PUT',
    `${villagePath}/population/${population.id}`,
    {
      populationValue: 1200,
      version: Number(population.version),
      note: 'Updated performance fixture',
    },
    token,
    'population_update',
    200
  );

  verifyUpdate(
    population,
    updatedPopulation,
    'Population'
  );

  // 5. Create historical event
  const event = write(
    'POST',
    `${villagePath}/history/events`,
    {
      title: `Synthetic event ${suffix}`,
      description: 'Performance test only',
      yearFrom: 1900,
      yearTo: 1910,
      sourceId,
    },
    token,
    'history_create',
    201
  );

  // 6. Update historical event
  const updatedEvent = write(
    'PUT',
    `${villagePath}/history/events/${event.id}`,
    {
      title: `Updated event ${suffix}`,
      description: 'Updated performance test fixture',
      yearFrom: 1900,
      yearTo: 1920,
      version: Number(event.version),
    },
    token,
    'history_update',
    200
  );

  verifyUpdate(event, updatedEvent, 'History');

  completed.add(1);
}

export function teardown({ token }) {
  const response = http.post(
    base + '/api/v1/auth/logout',
    null,
    params(token, 'logout')
  );

  requireCheck(response.status === 204, 'Logout status');
}

export function handleSummary(data) {
  return {
    [`${__ENV.QARYATI_K6_RESULTS}/team-write-metrics.json`]:
      JSON.stringify(
        {
          workload: 'Team authenticated domain writes',
          plannedIterations: 50,
          virtualUsers: 5,
          operations,
          metrics: data.metrics,
          productionClaim: false,
        },
        null,
        2
      ),
    stdout: 'Team write benchmark metrics saved.\n',
  };
}
