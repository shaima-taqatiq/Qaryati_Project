# Qaryati authenticated k6 validation — 23 November 2026

Developer: **Diala Samer Bakeer**

## Executed scope and result

**PASS.** The already prepared `frontend/integration/authenticated-users.k6.js` ran once through the existing isolated integration runner. No production code, runner, schema, migration, scenario or frontend visual source was changed. The [sanitized metrics](k6-authenticated-validation.json) retain the actual exported aggregate metrics and their SHA-256 fingerprint. This closes the previously unexecuted module-specific k6 validation, not every team-wide performance requirement.

Installation was explicitly approved and completed using `winget install k6 --source winget`; WinGet identified GrafanaLabs.k6, verified the installer hash and installed version **2.4.0**. `k6 version` returned `v2.4.0 (commit/dd9395906d, go1.26.11, windows/amd64)`. Session-local PATH/runner overrides were used; no repository dependency or configuration was changed.

The wrapper ran from 2026-11-23T14:40:18.010Z to 14:41:03.708Z (16:40–16:41 Jerusalem). This includes disposable infrastructure preparation/cleanup. k6's workload window was approximately 32.53 seconds, including scheduled idle time; it is not the full wrapper elapsed time.

## Actual workload and environment

- Windows x64, kernel 10.0.26300; Intel Core i7-10750H, 12 logical CPUs; 15.826GiB RAM, approximately3.159GiB free before execution. Host background activity was not controlled or profiled.
- Node 24.21.0; PostgreSQL 17.2; existing compiled NestJS and actual temporary PostgreSQL records. The owned cluster's physical directory/database identity was verified before application writes. No existing application database was a load target.
- Closed-loop shared iterations: **100 authenticated paginated Users reads, two VUs**, then **20 write iterations, one VU**. Each write creates one disposable VIEWER and disables that exact returned string ID.
- One real Bearer login; five discarded read warm-ups; one logout. The ordinary **5 attempts / 60 seconds / IP** policy remained active. JWT/session validation, hashing, RBAC, transactions, Audit and no-store were not disabled.
- Writes start at second 31; each scenario has a 30-second maximum and k6's default 30-second graceful stop. The configured allocation ceiling is three VUs; the stages are sequential, not three continuously concurrent users. Requests have 10-second timeouts and no redirects.
- Requests target the backend directly over loopback HTTP. The wrapper also prepares HTTPS infrastructure, but **this k6 run does not measure browser, TLS or frontend performance**. Its generic wrapper scope label must not be used to claim otherwise.

## Measured results

All latency values below are **milliseconds** and are k6's actual exported quantiles. The three operation trends contain successful measured calls only, excluding login and warm-up. No failed-response latency is mixed into them; no failures occurred.

| Operation                    | Requests | VUs during stage | Average |    p95 | Maximum |
| ---------------------------- | -------: | ---------------: | ------: | -----: | ------: |
| Authenticated paginated read |      100 |                2 |   6.719 |  8.867 | 160.466 |
| Create VIEWER account        |       20 |                1 |  64.735 | 70.358 | 151.293 |
| Deactivate created account   |       20 |                1 |   4.484 |  5.806 |   6.770 |

| Overall observation                               | Actual result                                                              |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| HTTP requests                                     | **147** = 100 reads +20 creates +20 updates +1 login +5 warm-ups +1 logout |
| Completed scenario iterations                     | **120**, none interrupted                                                  |
| Checks                                            | **241/241 passed**, zero failed                                            |
| HTTP error rate                                   | **0%**, 0/147                                                              |
| Unexpected-outcome rate                           | **0%**, 0/141 observed operation/control responses                         |
| Overall throughput                                | **4.518849 requests/second**                                               |
| All-HTTP average / p95                            | **14.934 / 61.831 ms**, including setup/warm-up/control calls              |
| Status counters excluding six setup/warm-up calls | 200:120;201:20;204:1                                                       |

The CLI rounded the active read burst to 0.3s and active writes to 1.4s. The overall RPS denominator includes the scheduled wait until second 31, so **4.52RPS is the observed full-schedule rate, not maximum server capacity**. The prepared export does not retain precise per-stage elapsed times, so no precise per-stage RPS is invented. Three VUs were configured/allocated; the one-second sampled VU gauge misses the brief two-VU burst and is not proof that only one reader ran.

The counters omit setup, while login/warm-up code explicitly requires 200; this accounts for all 147 responses. The legacy export's threshold Boolean `false` means the threshold did not fail, consistent with the CLI PASS and zero rates.

## Export privacy and sanitization

Actual execution revealed that k6's legacy `--summary-export` includes `setup_data`, which held the disposable Bearer session token. The token was never printed, belonged only to an isolated test account and was followed by the successful 204 logout. It was not a real application account credential.

With explicit approval, the entire `setup_data` field was removed from **this new export only**. No old report was rewritten. The metrics object before and after redaction has identical canonical SHA-256:

`568404e6832a61e59b902ab55ac873ab98da0050466e9a9835e9004c872de7c5`

The local redaction record retains only original/sanitized file hashes and removal metadata, never the removed value. All five current JSON reports under `docs/`, excluding the API schema document, were checked for JWT-shaped values and nonempty sensitive credential fields; no findings remained. New output/log paths remain ignored and are not delivery candidates. Only the sanitized aggregate JSON/Markdown here are proposed for delivery.

**Runner limitation:** automatic export sanitization is not implemented, because the implementation/runner is frozen. Future k6 exports must be reviewed/redacted before sharing. This is a test-artifact privacy issue, not an observed backend authentication failure. No production-code fix was made or is implied.

## Reproduction and local evidence

From the repository root, after the separately approved k6 installation:

```powershell
$env:QARYATI_TEST_K6 = (Get-Command k6 -CommandType Application).Source
node frontend/scripts/run-integration.cjs --preflight-only --k6
node frontend/scripts/run-integration.cjs --allow-test-writes --k6
```

In the executed Windows session the binary was at `C:/Program Files/k6/k6.exe`; this is a tool installation location, not a contributor-specific project path. If a new terminal has not refreshed PATH, set the process override to that installed executable. Never point the k6 script directly at an existing database or supply a fabricated isolation marker.

Local-only evidence: `.tmp/validation/frontend-integration-t0hmlM/summary.json`, the now-sanitized `k6-summary.json` and `summary-redaction.json`; console log under the unique `qaryati-k6-*` directory recorded by this session. These are deliberately non-clickable local identifiers, not fresh-clone links. The wrapper confirmed backend/runner/PostgreSQL stopped and its owned temporary directory removed. No fixture or performance account was inserted into the persistent database.

## Interpretation and delivery boundary

This is one short, bounded functional/performance sample, not saturation, soak, public-network, production TLS or maximum-capacity evidence. Read warm-up did not eliminate the measured 160.466ms outlier. Twenty create/update samples do not establish stable p99 behavior. The run does not isolate CPU, Argon2, connection-pool, database or scheduling cost; it supports no root-cause or optimization claim. No backend defect was reproduced by its assertions.

No before/after code optimization was performed. The earlier Audit index experiment remains separate historical SQL evidence. This Users workload does not replace the teammate-owned village read-heavy scenario or certify the whole course workload. Existing integrated regression results were not rerun or relabeled as new k6 evidence. See [final delivery boundaries](final-integration-delivery.md) and [performance provenance](individual-performance-validation.md). Implementation remains frozen; final delivery review is next, without commit/push/merge authorization.
