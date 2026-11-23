# Qaryati — Knowledge & Trust frontend

Developer: **Diala Samer Bakeer**

The production entry is `src/main.tsx` → `ProductApp` → `SessionProvider`. It uses actual NestJS APIs and PostgreSQL-backed accounts, authorization, verification and Audit. It contains no seeded users, fabricated counts, sample activity or authentication bypass. Empty databases produce empty states. The original olive/ivory identity, photography, keffiyeh motifs, Amiri and Noto Sans Arabic remain intact.

## Runtime and security

Serve `dist/` and proxy `/api/` to the existing backend on the **same HTTPS origin**. The frontend defaults to relative API URLs. An optional public `VITE_API_BASE_URL` may identify a separately deployed HTTPS API, but credentialed CORS, trusted Origin and SameSite behavior must be reviewed for that deployment. Never put secrets in Vite variables. No secret or credential belongs in the frontend bundle.

The existing backend browser-authentication feature stays **disabled by default**. Enabling it requires the existing explicit HTTPS, trusted Origin/proxy and independent CSRF-secret configuration. This work does not enable it in a real database environment. Do not start NestJS with ambient database configuration: AppModule can run migrations automatically. Existing database deployment and migration approval remain separate.

The HTTP Vite server at `http://127.0.0.1:5173` serves source for development; it is **not a configured secure backend environment**. Without a connected API, login fails closed with a service-unavailable state; there is no preview entry to protected pages. A working HTTP page is not proof of successful authentication. Do not disable Secure cookies, CSRF or Origin validation to make HTTP login work.

```powershell
# From frontend/, using existing dependencies
npm.cmd run typecheck
npm.cmd run build
npm.cmd run dev
npm.cmd test
```

`npm test` runs four database-independent browser checks of the disconnected service state, both languages/themes and compact credits. It does not claim successful authentication. Chrome must already be installed. New reports use unique ignored `.tmp/validation/frontend-ui-*` directories.

## Real end-to-end validation

From the repository root, build both applications first:

```powershell
npm.cmd run build
npm.cmd run build --prefix frontend
node frontend/scripts/run-integration.cjs --preflight-only
node frontend/scripts/run-integration.cjs --allow-test-writes
```

Equivalent opt-in command from `frontend/`:

```powershell
npm.cmd run test:integration:opt-in -- --allow-test-writes
```

The runner requires Windows, Node 24, existing PostgreSQL 17 tools, OpenSSL, installed Chrome, root `pg`/`argon2` dependencies and frontend Playwright/axe. Overrides: `QARYATI_TEST_PG_BIN`, `QARYATI_TEST_OPENSSL`, `QARYATI_TEST_CHROME` (absolute paths). Nothing is downloaded or installed. Without opt-in, no infrastructure is created. The prerequisites check alone creates no resources.

The runner creates a fresh SCRAM-protected loopback PostgreSQL cluster, checks its physical `data_directory` before database creation, checks its random database identity before starting NestJS, and uses an empty process directory and explicit backend environment. It never accepts an existing database or external target. Test fixtures live only in that disposable database. Browser credentials remain in an owned private temporary file, never in application code or a populated exported environment. Chrome accepts only the exact ephemeral certificate's SPKI; the OS trust store and global TLS validation are not changed.

The workflow pass uses the existing **verified isolated-test profile** (300 login attempts/60 seconds) to cover multiple roles promptly. This does not change production's 5/60 policy. The separate existing Newman and Chrome security runners verify the unchanged 5/60 policy. The integration runner also restarts its own PostgreSQL cluster and NestJS process, then reads the persisted user changes, verification decisions and Audit through the actual frontend. It stops the owned processes and removes temporary credentials/data afterward. Successful reports explicitly record cleanup; inspect failures before claiming cleanup succeeded.

Reports, JSON results and eight Arabic 1440px/390px light/dark screenshots are saved in a **new** ignored `.tmp/validation/frontend-integration-*` directory on every run. `npm run screenshots -- --allow-test-writes` invokes this same full integration validation; it does not capture an unauthenticated workspace as if it were live. Do not submit raw temporary artifacts or runtime fixture files.

## Supported workflows

- Cookie login, refresh restoration, current-user role, expiration deadline, current logout and logout-all.
- ADMIN user creation, exact-ID detail read, role/status changes, search, filters, sorting and server pagination.
- ADMIN/VERIFIER decisions for village names and origins; EDITOR/VIEWER have read-only knowledge access.
- ADMIN Audit filters, server pagination and safe before/after details.
- Real user counts and recent Audit on the ADMIN workspace; role-specific navigation for all roles.
- Arabic RTL/English LTR, light/dark themes, responsive sidebar, loading/empty/error states, keyboard dialogs and discreet licensed image credits.

There are no unsupported profile-edit, password-reset, public-registration or active-device-list controls. UI role checks are presentation only: backend guards remain authoritative. JWTs never enter JSON through the browser flow or browser Web Storage; only language/theme preferences use localStorage. Signed CSRF values are runtime memory only. Writes are serialized within a tab and coordinated across same-origin tabs with Web Locks where available; failures are not automatically replayed.

## Structure

- [ProductApp](src/ProductApp.tsx): production routing, approved shell, login and footer credits.
- [SessionProvider](src/auth/SessionProvider.tsx): lifecycle and current-user restoration.
- [API client](src/lib/api.ts): centralized requests, CSRF, safe errors and no-store fetch policy.
- [Pages](src/pages/): Users, Verification, Audit, Account security, Dashboard, Credits.
- [UI components](src/components/ProductUI.tsx): accessible fields, pagination and loading/error/empty states.
- [Integration tests](integration/workflows.test.ts) and [restart validation](integration/restart.test.ts).
- [Asset credits](public/assets/CREDITS.md): photograph provenance and licenses.
- [Integration coverage and results](INTEGRATION.md): endpoint mapping, limitations and executed evidence.

`src/App.tsx`, `src/copy.ts`, `src/components/WorkspaceOverview.tsx` and `tests/preview-reference.ts` preserve the earlier disconnected visual implementation as a developer reference. They are not production entry points or imported into the production application. Production copy is separately scoped in `src/product-copy.ts`; no design-guide route or preview bypass is exposed. [VALIDATION.md](VALIDATION.md) records the earlier design-phase validation and remains historical.

## Integration limits

The teammate-owned names/origins read controllers reject `dataStatus` through the shared strict query validation in the current build. The UI therefore sends supported page/size queries and labels its status filter **“Review status on this page”**; it does not invent a global pending queue or misstate total counts. Village IDs are still numeric in the teammate read API, so unsafe IDs are blocked in the UI rather than rounded and used for decisions. Those shared read contracts need team review for unrestricted very-large-ID browsing. The owned write APIs retain exact string IDs and original transaction behavior.

No original/shared database was opened. No Docker/k6, production proxy/certificate rollout, original-database migration, Git submission, PR #19 modification or deployment is part of this integration validation. Chrome/axe results do not certify every browser, screen reader or WCAG requirement.
