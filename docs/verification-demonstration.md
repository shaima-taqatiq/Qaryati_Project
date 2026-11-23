# Qaryati verification acceptance and isolated discussion

Developer: **Diala Samer Bakeer**

## Automated acceptance

From the repository root on Windows, with the documented PostgreSQL, Chrome and OpenSSL prerequisites already installed:

```powershell
npm.cmd run build
npm.cmd run build --prefix frontend
node frontend/scripts/run-integration.cjs --preflight-only
node frontend/scripts/run-integration.cjs --allow-test-writes
```

The runner owns a new loopback PostgreSQL cluster, verifies its physical directory/database before migrations or fixtures, starts the actual built NestJS and React application over local HTTPS, runs Chrome and removes only its owned resources. The original database and persistent application are not targets. Historical reports are never overwritten.

The new acceptance test signs in as VERIFIER, approves a PENDING name and rejects a different PENDING origin. It reloads both through the actual read APIs; ADMIN then filters real Audit events and checks exact target, actor, action, timestamp, Request ID and before/after status. EDITOR and VIEWER requests return 403; repeat decisions return 409; PENDING as a decision returns 400. Direct SQL readback proves both stored statuses, the reviewer, a single version increment and a single Audit event. The runner restarts PostgreSQL/NestJS and compares stored users, decisions, versions and Audit. Existing PostgreSQL concurrency/rollback tests remain the evidence for simultaneous decision locking, not the sequential UI scenario.

## Operator-controlled discussion

This mode prepares fresh synthetic fixtures; it does not insert historical claims into the permanent application database. It requires a visible local terminal and an already installed Chrome. It uses the same isolated runner, not a second application stack.

```powershell
node frontend/scripts/run-integration.cjs --allow-test-writes --interactive-demo
```

Enter a new disposable password in the hidden terminal prompt. Do not use a real account's password. The tool displays only disposable role email addresses and opens a dedicated real Chrome window with the temporary certificate's exact SPKI pinned for that process. It does not install OS trust, broadly ignore TLS errors or reuse a personal browser profile. No password or JWT is printed. The normal 5 attempts/60 seconds policy remains active; avoid unnecessary repeated logins.

1. Sign in with the displayed VERIFIER account and the password you just chose.
2. Open Knowledge review and choose **Isolated VERIFIER fixture**. Explain that this is explicitly synthetic test data.
3. Verify **Isolated approval fixture**. Switch to name origins and reject **Isolated rejection fixture**.
4. Refresh and select VERIFIED / REJECTED to read the actual stored decisions.
5. Log out and sign in with the displayed ADMIN account. Open Audit, filter VillageName / NameOrigin and inspect Before/After, reviewer, timestamp and correlation.
6. Use EDITOR or VIEWER to show restricted navigation; backend 403/400/409 enforcement is demonstrated by the automated acceptance, without inventing a user-facing unsupported action.
7. Press Enter in the terminal to close the owned browser/backend/database and clean up. The demonstration window is bounded to nine minutes; do not forcibly close the terminal during cleanup.

Preparing this mode is not a claim that a human has executed or passed these steps. A manual session report describes preparation/cleanup only; automated tests and human observations must remain distinct. Test accounts and source/village fixtures are destroyed after cleanup. Use the normal persistent application for legitimate existing records, never copy these fixtures into it.

## Evidence

See [final integration evidence](final-integration-evidence.md), [endpoint mapping](../frontend/INTEGRATION.md) and [secure local operation](local-runtime.md). Test reports live in unique ignored directories and are not fresh-clone links.
