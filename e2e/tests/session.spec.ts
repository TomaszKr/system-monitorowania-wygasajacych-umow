import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/* Session in an HttpOnly cookie instead of localStorage (task 9ebad6de). */

const EMAIL = process.env.DEMO_ADMIN_EMAIL ?? 'demo-admin@example.test';
const PASSWORD = process.env.DEMO_ADMIN_PASSWORD ?? '';
const SHOTS = process.env.SCREENSHOTS_DIR ?? '/screenshots';
const STATE = '/tmp/e2e-session.json'; // reused by S2/S3: nginx limits logins to 10/min

fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

test.describe.configure({ mode: 'serial' });
test.use({ storageState: { cookies: [], origins: [] } });

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test('S1. logowanie ustawia ciasteczko HttpOnly, token nie trafia do localStorage ani JS', async ({ page, context }) => {
  expect(PASSWORD, 'DEMO_ADMIN_PASSWORD musi być ustawione').not.toBe('');
  // A token left by an older version must be removed on start.
  await context.addInitScript(() => {
    if (!sessionStorage.getItem('legacy-seeded')) {
      localStorage.setItem('cm_token', 'stary.token.z-poprzedniej-wersji');
      sessionStorage.setItem('legacy-seeded', '1');
    }
  });
  await login(page);

  const cookie = (await context.cookies()).find((c) => c.name === 'cm_session');
  expect(cookie, 'ciasteczko sesji').toBeTruthy();
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api' });
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000);

  const js = await page.evaluate(() => ({ cookie: document.cookie, stored: { ...localStorage } }));
  expect(js.cookie).not.toContain('cm_session');
  expect(Object.keys(js.stored)).not.toContain('cm_token');
  expect(JSON.stringify(js.stored)).not.toContain(cookie!.value);
  await shot(page, '40-sesja-dashboard-po-zalogowaniu');
  await context.storageState({ path: STATE });
});

test('S2. sesja przetrwa przeładowanie, a wylogowanie ją kończy (także po przeładowaniu)', async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  await page.getByRole('button', { name: 'Wyloguj' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await context.cookies()).find((c) => c.name === 'cm_session')).toBeUndefined();

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  await shot(page, '41-sesja-po-wylogowaniu');
  await context.close();
});

test('S3. żądanie zmieniające dane bez X-Requested-With jest odrzucane (CSRF, 403)', async ({ browser }) => {
  // Logout above only cleared that browser's cookie; the JWT itself stays valid until it expires (stateless).
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  // page.request shares the browser's cookies, like a forged cross-site form would.
  const forged = await page.request.put('/api/notifications/settings', { data: { enabled: true } });
  expect(forged.status()).toBe(403);
  const ok = await page.request.put('/api/notifications/settings', { data: { enabled: true }, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  expect(ok.status()).toBe(200);
  await context.close();
});
