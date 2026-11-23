# Authentication and Audit performance evidence

Developer: **Diala Samer Bakeer**

## Historical measured work

The [authentication benchmark](authentication-performance.md) records actual runs on **21 November 2026**. It measures login, authenticated current-user/session reads, bounded concurrency, revocation and rate limiting in an owned loopback cluster. Login samples are deliberately small because the real 5/60 limit remains active. Its p99 is not a population-level production guarantee. The smaller/larger session lookup comparison is a scale probe, not an optimization experiment.

The [Audit Request ID experiment](audit-request-id-index-experiment.md) records the 100,000-row SQL experiment with baseline, indexed, rollback-baseline and indexed-repeat phases. The unique Request ID COUNT p50 was 8.602ms before and 0.014ms after; corresponding SELECT p50 was 8.683ms and 0.020ms. A shared/newest SELECT regressed from 0.034ms to 0.073ms. Audit INSERT p50 changed from 0.053ms to 0.058ms; its p95 was 0.076ms in both phases. Index storage was approximately 3.898MiB, about 70.6% additional index bytes in that fixture. Preserve those trade-offs: this is warm-cache isolated SQL evidence, not measured production HTTP improvement.

The reversible submitted index migration already exists. No additional index or optimization is justified by this final acceptance work. Original raw measurement directories named in those reports were not found in the current worktree or the inspected neighboring validation directories. Their absence is disclosed; summaries retain their historical status. No raw output was invented, copied into Git or overwritten. A new measurement is not required to relabel an old result as current.

## Repeat the existing experiments

From the repository root, with existing dependencies/PostgreSQL tools and a production build:

```powershell
npm.cmd run build
node scripts/run-auth-performance.cjs --preflight-only
node scripts/run-auth-performance.cjs --allow-test-writes
node scripts/experiment-audit-request-index.cjs --preflight-only
node scripts/experiment-audit-request-index.cjs --allow-test-writes
```

Both tools own their temporary database and allocate unique ignored report directories. Never aim a SQL experiment at the persistent application. Do not compare separate host runs as causal optimization evidence unless workload, data, warm-up, security, hardware contention and method are equivalent.

## Prepared authenticated k6 workload — now executed separately

The official requirement calls for k6 or an approved equivalent. No instructor approval of the custom Node benchmark as that equivalent was available. This is a team-level acceptance condition, not a reason to discard the valid local measurements.

`frontend/integration/authenticated-users.k6.js` adds an optional module-specific read/write workload. The existing isolated frontend runner supplies a new database, process-local disposable credentials and a loopback API port. No caller-supplied URL/database is accepted by the runner. The script's metadata checks are guardrails, not an independent remote-database attestation; safety comes from the owning runner's identity verification and lifecycle. Do not execute the script directly with invented environment variables.

An already installed k6 binary is required; no automatic installation/download occurs:

```powershell
$env:QARYATI_TEST_K6 = '<absolute-path-to-installed-k6.exe>'
node frontend/scripts/run-integration.cjs --preflight-only --k6
node frontend/scripts/run-integration.cjs --allow-test-writes --k6
```

The workload performs one real Bearer login, five discarded read warm-ups, 100 authenticated paginated reads at two VUs, then 20 create/deactivate iterations at one VU, followed by logout. Users have unique disposable names and VIEWER roles. Writes call the actual API, hashing, transactions and Audit. No security policy is disabled; login budget is 5/60. Resource bounds: read max30s, write starts31s/max30s, 10s request timeout, no redirects or external targets.

Successful read/create/update latency has separate avg/median/p95/p99 trends, plus aggregate successful latency. Errors are tracked separately, HTTP statuses counted and unexpected outcomes fail. Overall k6 throughput includes setup/control calls and scheduled idle time; interpret it with the workload stages rather than claiming sustained service capacity. Reports contain aggregates in the unique runner directory, never tokens or payloads.

**Historical preparation status:** k6 was not installed/configured at that earlier validation. Missing-prerequisite rejection was verified before infrastructure creation; those tool tests were not performance measurements. The separately approved installation and actual run on23 November are documented in [authenticated k6 validation](k6-authenticated-validation.md). Eight database-independent tool/contract tests exercise guards and API shapes with unit fixtures; they are not real k6 execution. These narrow user scenarios do not replace the team's village read-heavy requirement or full-project before/after acceptance.

## Current executed k6 evidence

The later run passed147 HTTP requests and241 checks, with zero HTTP/unexpected errors. Successful read/create/update average latency was6.719/64.735/4.484ms and p95 was8.867/70.358/5.806ms. Overall4.518849RPS includes scheduled idle time and does not establish capacity. The exported setup data required approved token redaction; metrics were preserved. See [the complete measured report](k6-authenticated-validation.md) for scope, exact workload, cleanup, artifact privacy and limitations. No new optimization or production/runner code change occurred.
