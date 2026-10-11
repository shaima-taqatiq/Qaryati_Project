# Qaryati API Performance Baseline

## Test
- Endpoint: GET /api/v1/villages
- Tool: k6 v2.2.0
- Maximum virtual users: 2
- Duration: 2 minutes
- Requests: 195

## Results
- Average response time: 6.63 ms
- Median response time: 5.45 ms
- P90: 6.99 ms
- P95: 8.46 ms
- Maximum response time: 74.76 ms
- HTTP failure rate: 0%
- Checks passed: 100% (390/390)

## Notes
Initial baseline under light local development load.
Results are environment-specific and are not production performance guarantees.
