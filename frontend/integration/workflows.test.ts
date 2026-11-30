import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const state = JSON.parse(
  fs.readFileSync(process.env.QARYATI_E2E_STATE!, 'utf8'),
);
async function start(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('qaryati-language', 'en');
    localStorage.setItem('qaryati-theme', 'light');
  });
  await page.goto('/');
  await expect(page.locator('#login-email')).toBeVisible();
}
async function login(page: Page, role = 'ADMIN') {
  await start(page);
  await page.locator('#login-email').fill(state.users[role].email);
  await page.locator('#login-password').fill(state.users[role].password);
  await page.locator('button[type=submit]').click();
  await expect(page.locator('.workspace-layout')).toBeVisible();
}
async function visit(page: Page, route: string) {
  await page.evaluate((r) => {
    location.hash = '/' + r;
  }, route);
  await expect(page.locator('.workspace-main .product-skeleton')).toHaveCount(
    0,
  );
}
async function api(page: Page, url: string, method = 'GET', body?: unknown) {
  return page.evaluate(
    async ({ url, method, body }) => {
      let token = '';
      if (method !== 'GET') {
        const csrf = await fetch('/api/v1/auth/browser/csrf?purpose=session', {
          credentials: 'include',
          cache: 'no-store',
        });
        token = (await csrf.json()).csrfToken;
      }
      const r = await fetch(url, {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: {
          ...(method === 'GET' ? {} : { 'X-CSRF-Token': token }),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return {
        status: r.status,
        body: r.status === 204 ? null : await r.json(),
        cache: r.headers.get('Cache-Control'),
        requestId: r.headers.get('X-Request-Id'),
      };
    },
    { url, method, body },
  );
}
test('real login, refresh restoration, secure cookies, no browser token exposure and current logout', async ({
  page,
  context,
}) => {
  await login(page);
  const session = await api(page, '/api/v1/auth/browser/session');
  expect(session.status).toBe(200);
  expect(session.body.user.id).toBe(state.users.ADMIN.id);
  expect(Object.keys(session.body).sort()).toEqual(['expiresAt', 'user']);
  expect(session.cache).toContain('no-store');
  expect(session.requestId).toBeTruthy();
  const cookies = await context.cookies();
  for (const name of ['__Host-qaryati_access', '__Host-qaryati_csrf']) {
    const c = cookies.find((x) => x.name === name)!;
    expect(c).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
    });
    expect(c.expires * 1000).toBeGreaterThan(Date.now());
  }
  expect(await page.evaluate(() => document.cookie)).not.toContain(
    'qaryati_access',
  );
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toMatch(/eyJ|access_token|csrfToken/);
  await page.reload();
  await expect(page.locator('.workspace-layout')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page
    .getByRole('button', { name: 'Confirm sign-out', exact: true })
    .click();
  await expect(page.locator('#login-email')).toBeVisible();
  expect((await api(page, '/api/v1/auth/browser/session')).status).toBe(401);
});
test('incorrect password and disabled account stay signed out with generic feedback', async ({
  page,
  context,
}) => {
  await start(page);
  await page.locator('#login-email').fill(state.users.ADMIN.email);
  await page.locator('#login-password').fill('Incorrect disposable password');
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(
    (await context.cookies()).some((c) => c.name === '__Host-qaryati_access'),
  ).toBe(false);
  await page.locator('#login-email').fill(state.users.DISABLED.email);
  await page.locator('#login-password').fill(state.users.DISABLED.password);
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('.workspace-layout')).toHaveCount(0);
});
test('ADMIN creates, finds, changes role, deactivates and reactivates a real account; duplicates conflict', async ({
  page,
}) => {
  await login(page);
  await visit(page, 'users');
  await page.getByRole('button', { name: 'Add user', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const tag = 'created_' + crypto.randomBytes(5).toString('hex');
  await dialog.getByLabel('Username', { exact: true }).fill(tag);
  await dialog
    .getByLabel('Email address', { exact: true })
    .fill(tag + '@example.test');
  await dialog
    .getByLabel('Password', { exact: true })
    .fill(crypto.randomBytes(18).toString('base64url'));
  await dialog
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page.getByLabel('Search', { exact: true }).fill(tag);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: tag + '@example.test' });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'Manage account' }).click();
  await dialog.getByLabel('Role', { exact: true }).selectOption('EDITOR');
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText('Editor');
  await row.getByRole('button', { name: 'Manage account' }).click();
  await dialog.getByRole('button', { name: 'Deactivate account' }).click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText('Inactive');
  await row.getByRole('button', { name: 'Manage account' }).click();
  await dialog
    .getByRole('button', { name: 'Activate account', exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText('Active');
  const conflict = await api(page, '/api/v1/users', 'POST', {
    username: tag,
    email: 'different_' + tag + '@example.test',
    password: crypto.randomBytes(18).toString('base64url'),
    role: 'VIEWER',
  });
  expect(conflict.status).toBe(409);
  expect(conflict.cache).toContain('no-store');
  await page.getByLabel('Role', { exact: true }).selectOption('VIEWER');
  await expect(row).toHaveCount(0);
  await page.getByLabel('Role', { exact: true }).selectOption('EDITOR');
  await expect(row).toHaveCount(1);
});
test('ADMIN decides both verification types and reads persisted Audit correlation', async ({
  page,
}) => {
  await login(page);
  await visit(page, 'verification');
  const unsupportedFilter = await api(
    page,
    `/api/v1/villages/${state.villageId}/names?page=1&size=20&dataStatus=PENDING`,
  );
  expect(unsupportedFilter.status).toBe(200);
  await page
    .getByLabel('Village', { exact: true })
    .selectOption(state.villageId);
  await expect(page.locator('.review-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  const decisionResponse = page.waitForResponse(
    (r) =>
      r.request().method() === 'PATCH' &&
      r.url().includes('/verification/village-names/'),
  );
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm decision' })
    .click();
  const decisionRequestId = (await decisionResponse).headers()['x-request-id'];
  expect(decisionRequestId).toBeTruthy();
  const correlated = await api(
    page,
    '/api/v1/audit-logs?requestId=' + encodeURIComponent(decisionRequestId),
  );
  expect(correlated.body.content).toHaveLength(1);
  expect(correlated.body.content[0]).toMatchObject({
    entityId: state.nameId,
    requestId: decisionRequestId,
    action: 'VERIFY',
    userId: state.users.ADMIN.id,
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.review-card')).toHaveCount(0);
  await page
    .getByLabel('Review status on this page', { exact: true })
    .selectOption('VERIFIED');
  await expect(page.locator('.review-card')).toContainText('Integration name');
  await page
    .getByLabel('Information', { exact: true })
    .selectOption('name-origins');
  await page
    .getByLabel('Review status on this page', { exact: true })
    .selectOption('PENDING');
  await expect(page.locator('.review-card')).toContainText(
    'Integration origin',
  );
  await page.getByRole('button', { name: 'Dispute', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm decision' })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByLabel('Review status on this page', { exact: true })
    .selectOption('DISPUTED');
  await expect(page.locator('.review-card')).toContainText(
    'Integration origin',
  );
  await visit(page, 'audit');
  await page.getByLabel('Entity ID', { exact: true }).fill(state.nameId);
  await page
    .getByLabel('Entity type', { exact: true })
    .selectOption('VillageName');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('button', { name: 'View details' })).toHaveCount(
    1,
  );
  await page.getByRole('button', { name: 'View details' }).click();
  await expect(page.getByRole('dialog')).toContainText('Verified');
  await expect(page.getByRole('dialog')).not.toContainText('passwordHash');
});
test('VERIFIER approves and rejects isolated records; refresh, ADMIN Audit and forbidden/conflicting requests agree', async ({
  page,
  browser,
}) => {
  await login(page, 'VERIFIER');
  await visit(page, 'verification');
  await page
    .getByLabel('Village', { exact: true })
    .selectOption(state.verifierVillageId);
  const decisions = [
    {
      information: 'names',
      id: state.verifierNameId,
      entity: 'VillageName',
      status: 'VERIFIED',
      button: 'Verify',
      action: 'VERIFY',
      text: 'Isolated approval fixture',
    },
    {
      information: 'name-origins',
      id: state.verifierOriginId,
      entity: 'NameOrigin',
      status: 'REJECTED',
      button: 'Reject',
      action: 'REJECT',
      text: 'Isolated rejection fixture',
    },
  ];
  const correlated: {
    id: string;
    entity: string;
    action: string;
    status: string;
    requestId: string;
  }[] = [];
  for (const decision of decisions) {
    await page
      .getByLabel('Information', { exact: true })
      .selectOption(decision.information);
    await page
      .getByLabel('Review status on this page', { exact: true })
      .selectOption('PENDING');
    await expect(page.locator('.review-card')).toContainText(decision.text);
    await page
      .getByRole('button', { name: decision.button, exact: true })
      .click();
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === 'PATCH' &&
        r
          .url()
          .includes(
            `/verification/${decision.information === 'names' ? 'village-names' : decision.information}/${decision.id}/status`,
          ),
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Confirm decision' })
      .click();
    const result = await response;
    expect(result.status()).toBe(200);
    const requestId = result.headers()['x-request-id'];
    expect(requestId).toBeTruthy();
    correlated.push({ ...decision, requestId });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.workspace-layout')).toBeVisible();
    await page
      .getByLabel('Village', { exact: true })
      .selectOption(state.verifierVillageId);
    await page
      .getByLabel('Information', { exact: true })
      .selectOption(decision.information);
    await page
      .getByLabel('Review status on this page', { exact: true })
      .selectOption(decision.status);
    await expect(page.locator('.review-card')).toContainText(decision.text);
    const endpoint = `/api/v1/verification/${decision.information === 'names' ? 'village-names' : decision.information}/${decision.id}/status`;
    expect(
      (await api(page, endpoint, 'PATCH', { status: decision.status })).status,
    ).toBe(409);
    expect(
      (await api(page, endpoint, 'PATCH', { status: 'PENDING' })).status,
    ).toBe(400);
  }
  const adminContext = await browser.newContext();
  try {
    const admin = await adminContext.newPage();
    await login(admin);
    for (const decision of correlated) {
      const result = await api(
        admin,
        '/api/v1/audit-logs?requestId=' +
          encodeURIComponent(decision.requestId),
      );
      expect(result.status).toBe(200);
      expect(result.cache).toContain('no-store');
      expect(result.body.content).toHaveLength(1);
      const event = result.body.content[0];
      expect(event).toMatchObject({
        userId: state.users.VERIFIER.id,
        entityType: decision.entity,
        entityId: decision.id,
        action: decision.action,
        requestId: decision.requestId,
        oldValue: { dataStatus: 'PENDING' },
        newValue: {
          dataStatus: decision.status,
          verifiedBy: state.users.VERIFIER.id,
        },
      });
      expect(Number.isFinite(Date.parse(event.createdAt))).toBe(true);
      expect(Number.isFinite(Date.parse(event.newValue.verifiedAt))).toBe(true);
      await visit(admin, 'audit');
      await admin
        .getByLabel('Request ID', { exact: true })
        .fill(decision.requestId);
      await admin.getByRole('button', { name: 'Apply filters' }).click();
      await expect(
        admin.getByRole('button', { name: 'View details', exact: true }),
      ).toHaveCount(1);
      await admin
        .getByRole('button', { name: 'View details', exact: true })
        .click();
      await expect(admin.getByRole('dialog')).toContainText(
        state.users.VERIFIER.id,
      );
      await admin
        .getByRole('dialog')
        .getByRole('button', { name: 'Close', exact: true })
        .click();
    }
  } finally {
    await adminContext.close();
  }
  for (const role of ['EDITOR', 'VIEWER']) {
    const context = await browser.newContext();
    try {
      const unauthorized = await context.newPage();
      await login(unauthorized, role);
      const result = await api(
        unauthorized,
        `/api/v1/verification/village-names/${state.verifierNameId}/status`,
        'PATCH',
        { status: 'VERIFIED' },
      );
      expect(result.status).toBe(403);
      expect(result.cache).toContain('no-store');
    } finally {
      await context.close();
    }
  }
});
for (const role of ['EDITOR', 'VERIFIER', 'VIEWER'])
  test(`${role} has real role-specific access and cannot use ADMIN APIs`, async ({
    page,
  }) => {
    await login(page, role);
    await expect(page.locator('.sidebar-nav')).not.toContainText(
      'User management',
    );
    expect((await api(page, '/api/v1/users/paginated')).status).toBe(403);
    expect((await api(page, '/api/v1/audit-logs')).status).toBe(403);
    await visit(page, 'users');
    await expect(
      page.getByRole('heading', { name: 'Access not permitted' }),
    ).toBeVisible();
    await visit(page, role === 'VERIFIER' ? 'verification' : 'knowledge');
    await page
      .getByLabel('Village', { exact: true })
      .selectOption(state.villageId);
    if (role !== 'VERIFIER')
      await expect(
        page.getByRole('button', { name: 'Verify', exact: true }),
      ).toHaveCount(0);
  });
test('logout-all revokes another real browser session and stale cookies fail closed', async ({
  page,
  browser,
}) => {
  await login(page, 'EDITOR');
  const second = await browser.newContext();
  const other = await second.newPage();
  await login(other, 'EDITOR');
  await visit(page, 'security');
  await page
    .getByRole('button', { name: 'Sign out of all sessions', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm sign-out' })
    .click();
  await expect(page.locator('#login-email')).toBeVisible();
  expect((await api(other, '/api/v1/auth/browser/session')).status).toBe(401);
  await other.reload();
  await expect(other.locator('#login-email')).toBeVisible();
  await second.close();
});
test('CSRF, transport conflict, media type and legacy Bearer behavior remain enforced', async ({
  page,
}) => {
  await login(page);
  const checks = await page.evaluate(async () => {
    const request = async (url: string, options: RequestInit = {}) => {
      const r = await fetch(url, { credentials: 'include', ...options });
      return {
        status: r.status,
        cache: r.headers.get('Cache-Control'),
        body: await r.json(),
      };
    };
    const csrf = await request('/api/v1/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const conflict = await request('/api/v1/auth/browser/session', {
      headers: { Authorization: 'Bearer conflicting' },
    });
    const pre = await request('/api/v1/auth/browser/csrf?purpose=session');
    const media = await request('/api/v1/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'X-CSRF-Token': pre.body.csrfToken,
      },
      body: '{}',
    });
    return { csrf, conflict, media };
  });
  expect(checks.csrf.status).toBe(403);
  expect(checks.conflict.status).toBe(401);
  expect(checks.media.status).toBe(415);
  expect(checks.media.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  for (const r of Object.values(checks)) expect(r.cache).toContain('no-store');
  const bearer = await page.evaluate(async (user) => {
    const login = await fetch('/api/v1/auth/login', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    const data = await login.json();
    const response = await fetch('/api/v1/users', {
      credentials: 'omit',
      headers: { Authorization: 'Bearer ' + data.access_token },
    });
    const session = await fetch('/api/v1/auth/browser/session', {
      credentials: 'omit',
      headers: { Authorization: 'Bearer ' + data.access_token },
    });
    return {
      login: login.status,
      users: response.status,
      array: Array.isArray(await response.json()),
      session: session.status,
    };
  }, state.users.ADMIN);
  expect(bearer).toEqual({ login: 200, users: 200, array: true, session: 401 });
});
for (const width of [1440, 390])
  for (const theme of ['light', 'dark'])
    test(`Arabic ${theme} ${width}px responsive, accessible real workspace and login`, async ({
      page,
      context,
    }) => {
      await page.setViewportSize({ width, height: 960 });
      await login(page);
      await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
      if (theme === 'dark') await page.locator('.theme-button').click();
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const scan = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(scan.violations.map((v) => v.id)).toEqual([]);
      await page.screenshot({
        path: path.join(state.report, `workspace-ar-${theme}-${width}.png`),
        fullPage: true,
      });
      await context.clearCookies();
      await page.reload();
      await expect(page.locator('#login-email')).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const loginScan = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(loginScan.violations.map((v) => v.id)).toEqual([]);
      await page.screenshot({
        path: path.join(state.report, `login-ar-${theme}-${width}.png`),
        fullPage: true,
      });
    });
test('credits remain compact, licensed, accessible and keyboard dismissible without navigation', async ({
  page,
}) => {
  await login(page);
  const before = page.url();
  await page.locator('.workspace-footer button').click();
  const dialog = page.getByRole('dialog', { name: 'Image credits' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('CC BY-SA 4.0');
  await expect(dialog).toContainText('Resizing, cropping and color treatment');
  await expect(dialog.locator('a[href*="commons.wikimedia.org"]')).toHaveCount(
    2,
  );
  expect(page.url()).toBe(before);
  expect(
    (
      await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    ).violations.map((v) => v.id),
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.workspace-footer button')).toBeFocused();
});
test('current database role and disabled status control an already signed-in browser', async ({
  page,
  browser,
}) => {
  await login(page);
  const context = await browser.newContext(),
    other = await context.newPage();
  await login(other, 'VIEWER');
  expect((await api(other, '/api/v1/users/paginated')).status).toBe(403);
  expect(
    (
      await api(page, `/api/v1/users/${state.users.VIEWER.id}/role`, 'PATCH', {
        role: 'VERIFIER',
      })
    ).status,
  ).toBe(200);
  await other.reload();
  await expect(other.locator('.sidebar-nav')).toContainText('Knowledge review');
  expect(
    (await api(other, '/api/v1/auth/browser/session')).body.user.role,
  ).toBe('VERIFIER');
  expect(
    (
      await api(
        page,
        `/api/v1/users/${state.users.VIEWER.id}/status`,
        'PATCH',
        { enabled: false },
      )
    ).status,
  ).toBe(200);
  expect((await api(other, '/api/v1/auth/browser/session')).status).toBe(401);
  await other.reload();
  await expect(other.locator('#login-email')).toBeVisible();
  expect(
    (
      await api(
        page,
        `/api/v1/users/${state.users.VIEWER.id}/status`,
        'PATCH',
        { enabled: true },
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await api(page, `/api/v1/users/${state.users.VIEWER.id}/role`, 'PATCH', {
        role: 'VIEWER',
      })
    ).status,
  ).toBe(200);
  await context.close();
});
test('client expiration deadline clears protected workspace without storing a token', async ({
  page,
}) => {
  await page.clock.install({ time: new Date() });
  await login(page, 'VERIFIER');
  await page.clock.fastForward(901000);
  await expect(page.locator('#login-email')).toBeVisible();
  await expect(page.getByRole('status')).toContainText(
    'Your session has ended',
  );
  await expect(page.locator('.workspace-layout')).toHaveCount(0);
});
test('Users pagination, deterministic sorting and safe empty search are real server queries', async ({
  page,
}) => {
  await login(page);
  await visit(page, 'users');
  await page.getByLabel('Page size', { exact: true }).selectOption('10');
  await expect(page.locator('tbody tr')).toHaveCount(10);
  const first = await page.locator('tbody tr').first().innerText();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('.product-pagination')).toContainText('2 /');
  await expect(page.locator('tbody tr')).toHaveCount(10);
  await expect(page.locator('tbody tr').first()).not.toHaveText(first);
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page.locator('.product-pagination')).toContainText('1 /');
  await page.getByLabel('Sort', { exact: true }).selectOption('id,asc');
  await expect(page.locator('tbody tr').first()).toContainText('#1');
  await page
    .getByLabel('Search', { exact: true })
    .fill('no_such_' + crypto.randomBytes(6).toString('hex'));
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'No results found' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Next', exact: true }),
  ).toBeDisabled();
});
