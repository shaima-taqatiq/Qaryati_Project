import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const state = JSON.parse(
  fs.readFileSync(process.env.QARYATI_E2E_STATE!, 'utf8'),
);
test('real PostgreSQL and NestJS restart preserves created users, decisions and Audit through the frontend', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('qaryati-language', 'en');
    localStorage.setItem('qaryati-theme', 'light');
  });
  await page.goto('/');
  await page.locator('#login-email').fill(state.users.ADMIN.email);
  await page.locator('#login-password').fill(state.users.ADMIN.password);
  await page.locator('button[type=submit]').click();
  await expect(page.locator('.workspace-layout')).toBeVisible();
  await page.evaluate(() => {
    location.hash = '/users';
  });
  await page.getByLabel('Search', { exact: true }).fill('created_');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody tr')).toContainText('Editor');
  await expect(page.locator('tbody tr')).toContainText('Active');
  await page.evaluate(() => {
    location.hash = '/verification';
  });
  await page
    .getByLabel('Village', { exact: true })
    .selectOption(state.villageId);
  await page
    .getByLabel('Review status on this page', { exact: true })
    .selectOption('VERIFIED');
  await expect(page.locator('.review-card')).toContainText('Integration name');
  await page
    .getByLabel('Information', { exact: true })
    .selectOption('name-origins');
  await page
    .getByLabel('Review status on this page', { exact: true })
    .selectOption('DISPUTED');
  await expect(page.locator('.review-card')).toContainText(
    'Integration origin',
  );
  await page.evaluate(() => {
    location.hash = '/audit';
  });
  await page
    .getByLabel('Entity type', { exact: true })
    .selectOption('VillageName');
  await page.getByLabel('Entity ID', { exact: true }).fill(state.nameId);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'View details', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Verified');
});
