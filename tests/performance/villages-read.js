import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 2 },
    { duration: '1m', target: 2 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const response = http.get('http://localhost:3000/api/v1/villages');

  check(response, {
    'status is 200': (r) => r.status === 200,
    'response contains paginated content': (r) => {
      try {
        return Array.isArray(r.json().content);
      } catch {
        return false;
      }
    },
  });

  sleep(1);
}
