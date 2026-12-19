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

/* Sliding session (task fc77c1cd). JWT_EXPIRES_IN (8 h by default) cannot be waited out in a test, so S4 runs only
   against a backend started with a short session and E2E_SESSION_SECONDS set to the same value (see README, "Testy"). */
const SESSION_SECONDS = Number(process.env.E2E_SESSION_SECONDS ?? 0);

test('S4. aktywna sesja jest odnawiana, bezczynna wygasa po JWT_EXPIRES_IN', async ({ page, context }) => {
  test.skip(!SESSION_SECONDS, 'wymaga backendu z krótkim JWT_EXPIRES_IN i E2E_SESSION_SECONDS');
  test.setTimeout((SESSION_SECONDS * 4 + 60) * 1000);
  const expiry = async () => (await context.cookies()).find((c) => c.name === 'cm_session')?.expires ?? 0;

  await login(page);
  const first = await expiry();
  expect(first - Date.now() / 1000).toBeLessThanOrEqual(SESSION_SECONDS + 2);

  // Past half of the lifetime any API call (here: /auth/me after a reload) brings a renewed cookie.
  await page.waitForTimeout(SESSION_SECONDS * 600);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const renewed = await expiry();
  expect(renewed).toBeGreaterThan(first + SESSION_SECONDS * 0.4);

  // Beyond the first token's expiry the user is still signed in.
  await page.waitForTimeout(Math.max(0, (first + 3) * 1000 - Date.now()));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  // Private API data (seeded demo contract) still loads with the renewed token.
  await expect(page.getByRole('cell', { name: '[DEMO] Najem biura' })).toBeVisible();
  await shot(page, '42-sesja-odnowiona-po-czasie-pierwszego-tokenu');

  // Idle for longer than JWT_EXPIRES_IN: the session ends, the user lands on the login screen.
  const last = await expiry();
  await page.waitForTimeout(Math.max(0, (last + 3) * 1000 - Date.now()));
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
  await shot(page, '43-sesja-wygasla-po-bezczynnosci');
});
