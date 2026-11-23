import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const width of [360, 768, 1440]) {
  for (const language of ['ar', 'en']) {
    for (const theme of ['light', 'dark']) {
      test(`${width}px ${language} ${theme}: login and workspace are accessible previews`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript(
          ({ language, theme }) => {
            localStorage.setItem('qaryati-language', language);
            localStorage.setItem('qaryati-theme', theme);
          },
          { language, theme },
        );
        const errors: string[] = [],
          apiCalls: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.startsWith('/api/'))
            apiCalls.push(request.url());
        });
        await page.goto('/');
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('html')).toHaveAttribute(
          'dir',
          language === 'ar' ? 'rtl' : 'ltr',
        );
        await expect(page.locator('.login-submit')).toBeDisabled();
        await expect(page.locator('.heritage-image')).toHaveJSProperty(
          'naturalWidth',
          1280,
        );
        for (const view of ['login', 'workspace']) {
          if (view === 'workspace')
            await page.locator('.preview-button').click();
          await expect(page.locator('h1')).toBeVisible();
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 1,
          );
          expect(overflow).toBe(false);
          const audit = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
          expect(
            audit.violations.map((v) => ({
              id: v.id,
              nodes: v.nodes.map((n) => ({
                html: n.html,
                failureSummary: n.failureSummary,
              })),
            })),
          ).toEqual([]);
          await page.screenshot({
            path: testInfo.outputPath(
              `${view}-${width}-${language}-${theme}.png`,
            ),
            fullPage: true,
            animations: 'disabled',
          });
        }
        expect(errors).toEqual([]);
        expect(apiCalls).toEqual([]);
      });
    }
  }
}

test('preferences, password visibility, preview boundaries and history navigation', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Switch to English').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await page.getByLabel('Switch to dark theme').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page
    .getByLabel('Email address', { exact: true })
    .fill('preview@example.test');
  await page
    .getByLabel('Password', { exact: true })
    .fill('not-a-real-password');
  await page
    .getByRole('button', { name: 'Show password', exact: true })
    .click();
  await expect(page.locator('#preview-password')).toHaveAttribute(
    'type',
    'text',
  );
  await page
    .getByRole('button', { name: 'Hide password', exact: true })
    .click();
  await expect(page.locator('#preview-password')).toHaveAttribute(
    'type',
    'password',
  );
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual([
    'qaryati-language',
    'qaryati-theme',
  ]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  await page.locator('.preview-button').click();
  await expect(page.locator('.preview-identity')).toContainText(
    'No authenticated session',
  );
  await page
    .getByRole('button', {
      name: 'About this space: User management',
      exact: true,
    })
    .click();
  await expect(page.getByRole('dialog')).toContainText(
    'interface introduction only',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#preview-password')).toHaveValue('');
});

test('mobile navigation traps focus and closes with Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/workspace');
  const menu = page.getByRole('button', { name: 'فتح القائمة', exact: true });
  await menu.click();
  await expect(page.locator('.sidebar')).toHaveClass(/sidebar-open/);
  await expect(page.locator('.workspace-body')).toHaveJSProperty('inert', true);
  await expect(page.locator('.mobile-close')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.sidebar-back')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'إغلاق القائمة', exact: true }).first(),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(page.locator('.workspace-body')).toHaveJSProperty(
    'inert',
    false,
  );
});

test('reduced motion, design tokens and licensed image credits', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/design');
  await expect(page.locator('.color-card')).toHaveCount(4);
  await expect(page.locator('.skeleton-specimen')).toContainText(
    'ليس طلب بيانات',
  );
  expect(
    await page
      .locator('.skeleton')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe('none');
  expect(
    await page
      .locator('.workspace-main')
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe('none');
  await page
    .getByRole('button', { name: 'الهوية والصور', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText('CC BY-SA 4.0');
  await expect(page.getByRole('dialog').getByRole('link')).toHaveCount(3);
  await page.keyboard.press('Escape');
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(audit.violations).toEqual([]);
});

test('blocked preference storage does not crash the preview', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  await page.getByLabel('Switch to English').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('normal motion settles and the workspace prioritizes task navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#/workspace');
  await expect(page.locator('.workspace-main')).toHaveCSS('opacity', '1');
  await page.locator('.module-section').scrollIntoViewIfNeeded();
  await expect(page.locator('.module-section')).toHaveCSS('opacity', '1');
  await page.locator('.workspace-lower').scrollIntoViewIfNeeded();
  await expect(page.locator('.workspace-lower')).toHaveCSS('opacity', '1');
  await expect(page.locator('.module-card')).toHaveCount(4);
  const cards = await page.locator('.module-section').boundingBox();
  const context = await page.locator('.context-column').boundingBox();
  expect(cards!.x).toBeGreaterThan(context!.x + context!.width);
  expect(cards!.y).toBeLessThan(430);
  await expect(page.locator('.context-facts')).toContainText('غير متصل');
});

test('English mobile navigation restores desktop interaction after resize', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/workspace');
  await page.getByLabel('Switch to English').click();
  await page
    .getByRole('button', { name: 'Open navigation', exact: true })
    .click();
  await expect(page.locator('.mobile-close')).toBeFocused();
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('.workspace-body')).toHaveJSProperty(
    'inert',
    false,
  );
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
  await expect(page.getByRole('navigation')).toBeVisible();
});

test('skip navigation preserves the route and active mobile navigation closes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/workspace');
  await page.locator('.skip-link').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await expect(page).toHaveURL(/#\/workspace$/);
  await page.getByRole('button', { name: 'فتح القائمة', exact: true }).click();
  await expect(page.locator('.mobile-close')).toBeFocused();
  await page.locator('.nav-active').click();
  await expect(page.locator('.sidebar')).not.toHaveClass(/sidebar-open/);
  await expect(page.locator('.workspace-body')).toHaveJSProperty(
    'inert',
    false,
  );
});

test('mobile workspace keeps context optional without hiding task navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/workspace');
  await expect(page.locator('.module-card')).toHaveCount(4);
  const toggle = page.locator('.context-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.context-column')).not.toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.context-facts')).toBeVisible();
  await toggle.click();
  await expect(page.locator('.context-column')).not.toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.context-column')).toBeVisible();
});

for (const language of ['ar', 'en']) {
  test(
    '1440x900 ' + language + ': login form fits the initial desktop viewport',
    async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(
        (l) => localStorage.setItem('qaryati-language', l),
        language,
      );
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const total = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );
      expect(total).toBeLessThanOrEqual(902);
      const form = await page.locator('.login-submit').boundingBox();
      const preview = await page.locator('.preview-button').boundingBox();
      expect(form!.y + form!.height).toBeLessThan(900);
      expect(preview!.y + preview!.height).toBeLessThan(900);
      expect(
        await page
          .locator('.login-intro h1')
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeLessThanOrEqual(28);
    },
  );
}
