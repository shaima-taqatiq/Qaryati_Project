import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
for (const language of ['ar', 'en'])
  for (const theme of ['light', 'dark'])
    test(`Disconnected Vite ${language} ${theme} fails closed without a preview bypass`, async ({
      page,
    }) => {
      await page.addInitScript(
        ({ language, theme }) => {
          localStorage.setItem('qaryati-language', language);
          localStorage.setItem('qaryati-theme', theme);
        },
        { language, theme },
      );
      await page.goto('/#/workspace');
      await expect(page.locator('#login-email')).toBeVisible();
      await expect(page.locator('.workspace-layout')).toHaveCount(0);
      await expect(page.locator('.login-submit')).toBeDisabled();
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        language === 'ar' ? 'rtl' : 'ltr',
      );
      expect(
        (
          await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations.map((x) => x.id),
      ).toEqual([]);
      await page.locator('.workspace-footer button').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('dialog')).toContainText('CC BY-SA 4.0');
      await expect(
        page.getByRole('dialog').locator('a[href*="commons.wikimedia.org"]'),
      ).toHaveCount(2);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
