// P3 timeline benchmark: the before/after evidence for one optimization of
// GET /api/v1/villages/:id/history/events. The SAME script and dataset
// (p3-seed.sql) are used before and after the change; only LABEL differs.
//
// Required: BASE_URL, EMAIL, PASSWORD, VILLAGE_IDS, BIG_VILLAGE_ID.
// Optional: LABEL, RESULTS_DIR, SLEEP (think time, seconds), EXPECTED_BIG_EVENTS.
// Procedure: docs/performance-p3.md.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL;
const VILLAGE_IDS = (__ENV.VILLAGE_IDS || '').split(',').filter(Boolean);
const BIG_VILLAGE_ID = __ENV.BIG_VILLAGE_ID;
const EXPECTED_BIG_EVENTS = Number(__ENV.EXPECTED_BIG_EVENTS || 20000);
const LABEL = __ENV.LABEL || 'run';
const RESULTS_DIR = __ENV.RESULTS_DIR || 'tests/performance/results';
const SLEEP = Number(__ENV.SLEEP ?? 0.1);

const SCENARIO = {
  executor: 'ramping-vus',
  startVUs: 0,
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 10 },
    { duration: '30s', target: 50 },
    { duration: '1m', target: 50 },
    { duration: '15s', target: 0 },
  ],
};

// Request mix (weights sum to 100): a typical village (25 events) and the
// 20000-event village at the first page and two deep pages.
const MIX = [
  ['typical', 40],
  ['big_p1', 30],
  ['big_p50', 15],
  ['big_p200', 15],
];

const thresholds = {
  http_req_failed: ['rate<0.01'],
  checks: ['rate>0.99'],
};
for (const [name] of MIX) {
  thresholds[`http_req_duration{scenario_page:${name}}`] = ['p(95)<1000'];
  thresholds[`http_req_failed{scenario_page:${name}}`] = ['rate<0.01'];
  // Always true: only makes k6 report the request count per scenario.
  thresholds[`http_reqs{scenario_page:${name}}`] = ['count>=0'];
}

export const options = {
  scenarios: { timeline: SCENARIO },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  thresholds,
};

export function setup() {
  if (!BASE_URL) fail('BASE_URL is required (the dedicated benchmark API)');
  if (!VILLAGE_IDS.length || !BIG_VILLAGE_ID) fail('VILLAGE_IDS and BIG_VILLAGE_ID are required (p3-seed.sql prints them)');
  if (!__ENV.EMAIL || !__ENV.PASSWORD) fail('EMAIL and PASSWORD are required');

  const login = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }),
    { headers: { 'Content-Type': 'application/json' }, tags: { scenario_page: 'setup' } },
  );
  if (login.status !== 200) fail(`login failed: ${login.status}`);
  const token = login.json('access_token');

  const probe = http.get(`${BASE_URL}/api/v1/villages/${BIG_VILLAGE_ID}/history/events?page=1&size=1`, {
    headers: { Authorization: `Bearer ${token}` },
    tags: { scenario_page: 'setup' },
  });
  if (probe.status !== 200 || probe.json('totalElements') !== EXPECTED_BIG_EVENTS) {
    fail(`BIG_VILLAGE_ID ${BIG_VILLAGE_ID} is not the seeded k6-p3 village (status ${probe.status})`);
  }
  return { token };
}

function choose() {
  let r = Math.random() * 100;
  for (const [name, weight] of MIX) {
    if ((r -= weight) < 0) return name;
  }
  return MIX[0][0];
}

function path(name) {
  switch (name) {
    case 'typical':
      return `/api/v1/villages/${VILLAGE_IDS[Math.floor(Math.random() * VILLAGE_IDS.length)]}/history/events?page=${Math.random() < 0.8 ? 1 : 2}&size=20`;
    case 'big_p1':
      return `/api/v1/villages/${BIG_VILLAGE_ID}/history/events?page=1&size=20`;
    case 'big_p50':
      return `/api/v1/villages/${BIG_VILLAGE_ID}/history/events?page=50&size=20`;
    default:
      return `/api/v1/villages/${BIG_VILLAGE_ID}/history/events?page=200&size=20`;
  }
}

export default function (data) {
  const name = choose();
  const res = http.get(`${BASE_URL}${path(name)}`, {
    headers: { Authorization: `Bearer ${data.token}` },
    tags: { scenario_page: name },
  });

  check(
    res,
    {
      'status is 200': (r) => r.status === 200,
      'page has events': (r) => {
        try {
          return r.json('content').length > 0;
        } catch {
          return false;
        }
      },
    },
    { scenario_page: name },
  );

  if (SLEEP > 0) sleep(SLEEP);
}

export function handleSummary(data) {
  const file = `${RESULTS_DIR}/p3-timeline-${LABEL}.json`;
  return {
    [file]: JSON.stringify(
      { label: LABEL, scenario: SCENARIO, thinkTimeSeconds: SLEEP, mix: MIX, metrics: data.metrics },
      null,
      2,
    ),
    stdout: `p3-timeline ${LABEL}: summary written to ${file}\n`,
  };
}
