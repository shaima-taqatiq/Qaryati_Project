# Qaryati Postman API documentation and testing

The team uses the 11 Postman collections as its agreed equivalent API documentation. Each collection starts with authentication and an operation inventory. Folders group workflows, and request descriptions specify the method, path, permitted roles, parameters, JSON body and response fields, and error cases. Expand a request to view its saved responses. Compare operation IDs and schemas with the [combined OpenAPI contract](qaryati.openapi.json), or open Swagger UI at `/api/docs` on the running API.

## Collection inventory

Operations count unique method/path pairs within each collection. The project total deduplicates shared requests such as bearer login. The module column identifies the owner for API questions. Runtime assertion counts include executed collection, folder, and request scripts.

| Collection | Module owner | Operations documented | Unique operations | Requests | Newman assertions |
|---|---|---|---:|---:|---:|
| [API Tests](../postman/Qaryati_API_Tests.postman_collection.json) | Authentication, Users, Verification and Audit (P2) | Bearer login/logout/logout-all, users, review, audit reads, and village/name fixture operations | 15 | 132 | 855 |
| [Browser Auth](../postman/Qaryati_BrowserAuth.postman_collection.json) | Browser Authentication (P2) and Application (shared) | Login/session CSRF, browser login, session, logout, and root | 5 | 15 | 30 |
| [Cultural Elements](../postman/Qaryati_CulturalElements.postman_collection.json) | Cultural Elements | Login and cultural-element list, get, create, replace, and delete | 6 | 99 | 198 |
| [Economic Activities](../postman/Qaryati_EconomicActivities.postman_collection.json) | Economic Activities | Login and economic-activity list, get, create, replace, and delete | 6 | 98 | 196 |
| [External API](../postman/Qaryati_ExternalAPI.postman_collection.json) | Geocoding | Login and village location candidates | 2 | 37 | 74 |
| [Facilities](../postman/Qaryati_Facilities.postman_collection.json) | Facilities | Login and facility list, get, create, replace, and delete | 6 | 104 | 208 |
| [Landmarks](../postman/Qaryati_Landmarks.postman_collection.json) | Landmarks (P4) | Login and landmark list, get, create, replace, and delete | 6 | 50 | 100 |
| [P3](../postman/Qaryati_P3.postman_collection.json) | Population, Geography and History (P3) | Login plus all 6 population, 7 geography, and 9 history operations | 23 | 64 | 128 |
| [Sources](../postman/Qaryati_Sources.postman_collection.json) | Sources | Login and source list, get, create, and replace | 5 | 81 | 162 |
| [Village Admin](../postman/Qaryati_VillageAdmin.postman_collection.json) | Village Administration | Login, village names, name origins, governorates, and local authorities | 16 | 44 | 88 |
| [Villages](../postman/Qaryati_Villages.postman_collection.json) | Villages | Login and village list, get, create, update, and delete | 6 | 23 | 62 |
| **Project** | **Team** | **84 unique operations** | **84/84** | **747** | **2,101** |

## Import and configure Postman

1. Import one `Qaryati_*.postman_collection.json` file and its matching `*_Local.postman_environment.json` from [postman/](../postman/). API Tests uses `Qaryati_Local.postman_environment.json`.
2. For interactive documentation, open the collection or a request description and expand the saved examples. For execution, select the imported environment in the runner.
3. Start a fresh, private, loopback API backed by a disposable database for the chosen collection. Apply all API migrations. Use the existing test fixtures listed below. For Docker, use the dedicated `qaryati_verify` Compose project with separate ports and its own volume. Keep the shared PostgreSQL container and volume outside the test setup.
4. Set `base_url` to the loopback API URL including `/api/v1`. Set `base_origin` to the scheme, host, and port for Browser Auth and Village Admin, which also call unprefixed routes. Fill fixture IDs and disposable credentials as local values. Use the environment variable descriptions for the meaning of each key.
5. After verifying the server and database belong to this run, set `isolated_test_base_url` to exactly the same URL as `base_url`, `test_environment` to `isolated-disposable`, and `allow_test_writes` to `true`. Exported templates default to `false`. Run one iteration with all folders selected in their original order.
6. Disable variable persistence for the run, and use a fresh cookie jar for Browser Auth. Leave shared credential values blank. Keep tokens, cookies, and populated environments private. [Postman runner configuration](https://learning.postman.com/latest-v-12/docs/tests-and-scripts/running-collections/intro-to-collection-runs/configure-collection-run)

### Authentication

- **Bearer.** The role-login requests send fixture email and password to `POST /api/v1/auth/login`. The API returns an `access_token` with a **900-second (15-minute)** lifetime. Scripts keep the token in the relevant role variable and send `Authorization: Bearer {{role_token}}` on protected requests. Keep the login and dependent requests in the same run. Use `POST /api/v1/auth/logout` to revoke the current bearer session or `POST /api/v1/auth/logout-all` to revoke that account’s sessions across transports.
- **Browser.** Enable the deliberate loopback test profile with `BROWSER_AUTH_ENABLED=true`, `BROWSER_AUTH_ALLOW_LOCAL_HTTP=true`, a trusted origin matching `base_origin`, and an independently generated CSRF secret. Start with `GET /api/v1/auth/browser/csrf?purpose=login`. Send the returned proof as `X-CSRF-Token` along with the cookie and trusted `Origin` to browser login. Keep the HttpOnly access cookie in the jar, read browser session, and refresh proof with `purpose=session`. Browser logout uses the session cookie, trusted origin, and matching CSRF proof. It revokes the session and expires both cookies. The standard browser profile uses HTTPS and Secure cookies. [Browser API](authentication-users-verification-api.md)

### Fixture preparation

Use fresh IDs from the database owned by the run. Create disposable accounts for the roles listed in the environment. Use only synthetic data. The team’s source runners show the seed rows where a scenario needs a specific existing record.

| Collection | Required fixtures and configuration |
|---|---|
| API Tests | Disposable bootstrap admin, village, source, absent user and record IDs, and an expired test JWT signed for the disposable API. The dedicated runner provisions these in memory. Keep the default shared five-attempt login limit and allow the scripted waits. |
| Browser Auth | Disposable viewer, fresh cookie jar, trusted loopback origin, explicit local HTTP browser profile, and a different synthetic Origin for the rejection test. |
| Cultural Elements | Two villages, two sources, and four pre-seeded cultural records with the expected verified, disputed, rejected and other-village states. [Fixture setup](../test/live/cultural-element-postman.cjs) |
| Economic Activities | Two villages, the role accounts, and the admin/editor IDs used in response assertions. [Fixture setup](../test/live/economic-activity-postman.cjs) |
| External API | A village fixture for each `id_*` variable, the existing location fixture, and the loopback provider stub. Use the stub responses for timeouts, retries, malformed payloads, caching and rate limiting. [Provider and fixtures](../test/live/external-api-postman.cjs) |
| Facilities | Two villages, the role accounts, and the admin/editor IDs used in response assertions. [Fixture setup](../test/live/facility-postman.cjs) |
| Landmarks | Two villages, one source, a verified landmark, and an absent landmark ID. [Fixture setup](../test/live/landmark-postman.cjs) |
| P3 | Empty fixture village and two distinct sources used for competing population claims. |
| Sources | Role accounts and an initially empty source table. |
| Village Admin | Isolated village, source, and an unused positive ID. Sessions and record versions are obtained during the run. |
| Villages | Seeded governorate, disposable local authority in that governorate, existing village, and admin/editor accounts. [Fixture setup](../test/live/village-postman.cjs) |

## Run with Newman

Install the lockfile dependencies from the repository root with `npm.cmd ci`. Newman is pinned at 6.2.3. The built-in auth regression command builds the project and provisions its own isolated PostgreSQL cluster. Point `QARYATI_TEST_PG_BIN` to your locally installed PostgreSQL bin directory when the runner’s default path differs.

```powershell
npm.cmd run test:postman -- --allow-test-writes
```

For any individual collection or all 11, use the programmatic runner below with the prepared disposable backends and fixture table. Place the example in a temporary `postman-run.cjs` file containing only this code. Run it from the repository root. Pass environment overrides as an in-memory JSON map named `QARYATI_NEWMAN_INPUTS`, keyed by the collection suffix such as `P3`. Load actual disposable credentials from private input into the process environment. Keep them out of the command arguments, files, and logs. Each profile has its own disposable database and API.

```js
const { readFileSync } = require('node:fs');
const newman = require(require.resolve('newman', { paths: [process.cwd()] }));
const names = [
  'API_Tests', 'BrowserAuth', 'CulturalElements', 'EconomicActivities',
  'ExternalAPI', 'Facilities', 'Landmarks', 'P3', 'Sources',
  'VillageAdmin', 'Villages',
];
const profiles = JSON.parse(process.env.QARYATI_NEWMAN_INPUTS || '{}');
const selected = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const count = items => items.reduce((sum, item) =>
  sum + (item.request ? 1 : count(item.item || [])), 0);

async function main() {
  for (const name of selected.length ? selected : names) {
    if (!names.includes(name)) throw new Error('Unknown collection');
    const input = profiles[name];
    if (!input || !/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+\/api\/v1$/.test(input.base_url) ||
        input.base_url !== input.isolated_test_base_url ||
        input.allow_test_writes !== 'true' ||
        input.test_environment !== 'isolated-disposable') {
      throw new Error('Missing disposable target or write opt-in for ' + name);
    }
    const collection = read('postman/Qaryati_' + name + '.postman_collection.json');
    const prefix = name === 'API_Tests' ? 'Qaryati' : 'Qaryati_' + name;
    const environment = read('postman/' + prefix + '_Local.postman_environment.json');
    const values = new Map(environment.values.map(value => [value.key, value]));
    for (const [key, value] of Object.entries(input)) {
      values.set(key, { ...values.get(key), key, value, enabled: true });
    }
    environment.values = Array.from(values.values());
    const result = await new Promise((resolve, reject) => {
      newman.run({
        collection, environment, reporters: [], iterationCount: 1,
        ignoreRedirects: true, timeoutRequest: 15000,
        timeoutScript: 76000, timeout: 420000,
      }, (error, summary) => {
        if (error) reject(new Error('Newman could not complete ' + name));
        else resolve(summary.run);
      });
    });
    const { requests, assertions } = result.stats;
    const planned = count(collection.item);
    console.log(name, {
      requests: requests.total, planned, assertions: assertions.total,
      failed: assertions.failed, skipped: assertions.pending,
    });
    if (requests.total !== planned || result.failures.length || assertions.pending) {
      process.exitCode = 1;
    }
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
```

Run a single collection with `node <path-to-postman-run.cjs> P3` (substitute any suffix in the list). Run all 11 with `node <path-to-postman-run.cjs>` after providing all 11 profiles. Each collection runs from its first item, which establishes the fixture variables needed by later cases. Newman accepts an environment object so the example keeps overrides in memory. [Newman setup and Node usage](https://learning.postman.com/docs/collections/using-newman-cli/installing-running-newman) · [Newman options](https://learning.postman.com/docs/collections/using-newman-cli/newman-options)

After every run, including failures, stop its API, dispose of its database and cluster or its owned Docker project and volume, stop local provider stubs, and clear the process environment and cookie jar. Run in-collection cleanup when offered. Disposal also removes resources whose API has no DELETE operation, such as governorates, name origins, and historical overviews. Retain summary counts for evidence. Review and sanitize any richer output before sharing it.

## Error examples and provenance

All saved success examples come from live runs. A saved **Sanitized Newman example** uses a captured response for the same operation and status. A saved **OpenAPI contract example** illustrates an outcome that the live runs did not observe for that operation. The request descriptions identify the status observed for the specific scenario. The examples replace credential, token, cookie, identity, and correlation values with placeholders or synthetic values.

Errors use the shared JSON structure with `statusCode`, `code`, `message`, `requestId`, `timestamp`, and `path`. Validation may include a `fieldErrors` array of `field` and `message` pairs. Match `requestId` to the `X-Request-Id` response header. Use the operation’s error list to distinguish validation, authentication, permissions, missing resources, stale versions, and business rules. The saved examples also document additional statuses such as rate limiting or provider unavailability where applicable. [API error model](error-model.md)

## Latest whole-project run

**2026-11-30**, Newman **6.2.3**, disposable PostgreSQL **18** on loopback. All 11 collections ran **747 requests** and **2,101 assertions**. **2,101 passed, zero failed, and zero skipped.** The collections cover **84/84 OpenAPI operations**. The example library contains **4,315 saved responses** across the 747 request items, including 3,147 sanitized live examples and 1,168 labeled contract examples.

The oversized request-ID scenarios verify the successful write and generated UUID. Facilities and Economic Activities delete the extra fixtures before checking final membership. Sources checks the persisted response against the successful PUT and disposes of both source fixtures with its test database. The run also checked duplicate-name messages and the field-specific 422 for unknown governorate references in request bodies. [Request ID policy](backend-security-validation.md)

See the [testing strategy and reproducibility guide](testing-reproducibility.md) for test layers and isolation.
