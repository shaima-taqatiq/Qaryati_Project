// P3 read-heavy benchmark: population history, geography and the history
// timeline. Same conventions as villages-read.js (thresholds, 1 s think time),
// plus JWT login (every P3 route is protected) and per-endpoint metrics via
// the `endpoint` tag. Reads only.
//
// Run only against the dedicated benchmark API connected to qaryati_test and
// seeded with p3-seed.sql (see docs/performance-p3.md for the full
// procedure). Required: BASE_URL, EMAIL, PASSWORD, VILLAGE_IDS,
// BIG_VILLAGE_ID. Optional: PROFILE (smoke | read), LABEL, RESULTS_DIR,
// SLEEP (think time in seconds), EXPECTED_BIG_EVENTS.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL;
const VILLAGE_IDS = (__ENV.VILLAGE_IDS || '').split(',').filter(Boolean);
const BIG_VILLAGE_ID = __ENV.BIG_VILLAGE_ID;
const EXPECTED_BIG_EVENTS = Number(__ENV.EXPECTED_BIG_EVENTS || 20000);
const PROFILE = __ENV.PROFILE || 'smoke';
const LABEL = __ENV.LABEL || PROFILE;
const RESULTS_DIR = __ENV.RESULTS_DIR || 'tests/performance/results';
const SLEEP = Number(__ENV.SLEEP ?? 1);

const PROFILES = {
  smoke: { executor: 'constant-vus', vus: 1, duration: '30s' },
  read: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '30s', target: 10 },
      { duration: '2m', target: 10 },
      { duration: '30s', target: 0 },
    ],
  },
};

// Request mix (weights sum to 100).
const MIX = [
  ['population', 25],
  ['population_status', 10],
  ['timeline', 30],
  ['timeline_big', 5],
  ['location', 10],
  ['nearby', 20],
];

// No product SLA exists: every endpoint reuses the project thresholds of
// villages-read.js (p95 < 1000 ms, < 1 % failed requests, > 99 % checks) as a
// regression guard, applied per endpoint so each one is attributable.
const thresholds = {
  http_req_failed: ['rate<0.01'],
  checks: ['rate>0.99'],
};
for (const [endpoint] of MIX) {
  thresholds[`http_req_duration{endpoint:${endpoint}}`] = ['p(95)<1000'];
  thresholds[`http_req_failed{endpoint:${endpoint}}`] = ['rate<0.01'];
  thresholds[`checks{endpoint:${endpoint}}`] = ['rate>0.99'];
  // Always true: only makes k6 report the request count per endpoint.
  thresholds[`http_reqs{endpoint:${endpoint}}`] = [PROFILE === 'smoke' ? 'count>=1' : 'count>=0'];
}

export const options = {
  scenarios: { p3_read: PROFILES[PROFILE] },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  thresholds,
};

const auth = (token) => ({ Authorization: `Bearer ${token}` });

export function setup() {
  if (!PROFILES[PROFILE]) fail(`unknown PROFILE ${PROFILE}`);
  if (!BASE_URL) fail('BASE_URL is required (the dedicated benchmark API)');
  if (!VILLAGE_IDS.length || !BIG_VILLAGE_ID) fail('VILLAGE_IDS and BIG_VILLAGE_ID are required (p3-seed.sql prints them)');
  if (!__ENV.EMAIL || !__ENV.PASSWORD) fail('EMAIL and PASSWORD are required');

  const login = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }),
    { headers: { 'Content-Type': 'application/json' }, tags: { endpoint: 'setup' } },
  );
  if (login.status !== 200) fail(`login failed: ${login.status}`);
  const token = login.json('access_token');

  // The seeded large village is unique to p3-seed.sql: refuse to load any
  // server that is not serving that dataset.
  const probe = http.get(`${BASE_URL}/api/v1/villages/${BIG_VILLAGE_ID}/history/events?page=1&size=1`, {
    headers: auth(token),
    tags: { endpoint: 'setup' },
  });
  if (probe.status !== 200 || probe.json('totalElements') !== EXPECTED_BIG_EVENTS) {
    fail(`BIG_VILLAGE_ID ${BIG_VILLAGE_ID} is not the seeded k6-p3 village (status ${probe.status})`);
  }
  return { token };
}

const pick = (items) => items[Math.floor(Math.random() * items.length)];

function choose() {
  let r = Math.random() * 100;
  for (const [name, weight] of MIX) {
    if ((r -= weight) < 0) return name;
  }
  return MIX[0][0];
}

// Pages stay inside the seeded data: 30 population records, 25 events,
// 10 places per typical village; 20000 events (1000 pages of 20) for the large one.
function url(endpoint) {
  const v = pick(VILLAGE_IDS);
  switch (endpoint) {
    case 'population':
      return `/api/v1/villages/${v}/population?page=${pick([1, 2])}&size=20`;
    case 'population_status':
      return `/api/v1/villages/${v}/population?dataStatus=${pick(['PENDING', 'DISPUTED'])}&page=1&size=20`;
    case 'timeline':
      return `/api/v1/villages/${v}/history/events?page=${pick([1, 1, 1, 2])}&size=20`;
    case 'timeline_big':
      return `/api/v1/villages/${BIG_VILLAGE_ID}/history/events?page=${pick([1, 50, 500])}&size=20`;
    case 'location':
      return `/api/v1/villages/${v}/location`;
    default:
      return `/api/v1/villages/${v}/nearby-places?page=1&size=20`;
  }
}

export default function (data) {
  const endpoint = PROFILE === 'smoke' ? MIX[__ITER % MIX.length][0] : choose();
  const res = http.get(`${BASE_URL}${url(endpoint)}`, {
    headers: auth(data.token),
    tags: { endpoint },
  });

  check(
    res,
    {
      'status is 200': (r) => r.status === 200,
      'body has the expected shape': (r) => {
        try {
          const body = r.json();
          return endpoint === 'location'
            ? body.villageId !== undefined
            : Array.isArray(body.content) && body.content.length > 0;
        } catch {
          return false;
        }
      },
    },
    { endpoint },
  );

  if (SLEEP > 0) sleep(SLEEP);
}

export function handleSummary(data) {
  const file = `${RESULTS_DIR}/p3-read-${LABEL}.json`;
  return {
    [file]: JSON.stringify(
      {
        label: LABEL,
        profile: PROFILE,
        scenario: PROFILES[PROFILE],
        thinkTimeSeconds: SLEEP,
        mix: MIX,
        villages: VILLAGE_IDS.length,
        bigVillageId: BIG_VILLAGE_ID,
        metrics: data.metrics,
      },
      null,
      2,
    ),
    stdout: `p3-read ${LABEL}: summary written to ${file}\n`,
  };
}
