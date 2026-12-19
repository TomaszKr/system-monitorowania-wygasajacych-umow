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

/* Sliding session (task fc77c1cd). JWT_EXPIRES_IN (15 min by default) is too long to wait out in a test, so S4 runs only
   against a backend started with a short session and E2E_SESSION_SECONDS set to the same value (see README, "Testy"). */
const SESSION_SECONDS = Number(process.env.E2E_SESSION_SECONDS ?? 0);

test('S4. aktywna sesja jest odnawiana, bezczynna wygasa po JWT_EXPIRES_IN', async ({ page, context }) => {
  test.skip(!SESSION_SECONDS, 'wymaga backendu z krótkim JWT_EXPIRES_IN i E2E_SESSION_SECONDS');
  test.setTimeout((SESSION_SECONDS * 4 + 60) * 1000);
  const expiry = async () => (await context.cookies()).find((c) => c.name === 'cm_session')?.expires ?? 0;

  await login(page);
  const first = await expiry();
  expect(first - Date.now() / 1000).toBeLessThanOrEqual(SESSION_SECONDS + 2);

  // Any API call (here: /auth/me after a reload) brings a renewed cookie (task ac8e3339: every action resets the clock).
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

/* Countdown to the automatic sign-out next to the e-mail (task ac8e3339). */
const timerSeconds = async (page: Page) => {
  const text = (await page.getByRole('timer').innerText()).trim();
  const m = /^(\d+):(\d\d)$/.exec(text);
  expect(m, `licznik w formacie mm:ss, jest: "${text}"`).toBeTruthy();
  return Number(m![1]) * 60 + Number(m![2]);
};

test('S5. licznik obok e-maila: 15 min, odliczanie, „Odśwież sesję” i reset po akcji', async ({ browser }) => {
  test.skip(!!SESSION_SECONDS, 'scenariusz dla domyślnej konfiguracji (JWT_EXPIRES_IN=15m)');
  test.setTimeout(90_000);
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  const header = page.getByRole('banner');
  await expect(header.getByText(EMAIL)).toBeVisible();
  const timer = header.getByRole('timer');
  await expect(timer).toBeVisible();
  await expect(timer).toHaveAttribute('aria-label', /^Do automatycznego wylogowania: /);
  const start = await timerSeconds(page);
  expect(start).toBeGreaterThan(14 * 60 + 50);
  expect(start).toBeLessThanOrEqual(15 * 60);
  await shot(page, '50-licznik-sesji-obok-emaila');

  // The countdown runs on its own and does not keep the session alive.
  const cookieExpiry = async () => (await context.cookies()).find((c) => c.name === 'cm_session')?.expires ?? 0;
  const before = await cookieExpiry();
  await page.waitForTimeout(7_000);
  expect(await timerSeconds(page)).toBeLessThanOrEqual(start - 6);
  expect(await cookieExpiry()).toBe(before);

  // The status check used by the countdown never renews the cookie.
  const status = await page.request.get('/api/auth/session');
  expect(status.status()).toBe(200);
  expect(status.headers()['set-cookie']).toBeUndefined();
  expect(Number(status.headers()['x-session-expires-in'])).toBeLessThanOrEqual(start - 6);

  // "Odśwież sesję" starts the 15 minutes again.
  await header.getByRole('button', { name: 'Odśwież sesję' }).click();
  await expect.poll(() => timerSeconds(page)).toBeGreaterThan(14 * 60 + 55);
  expect(await cookieExpiry()).toBeGreaterThan(before + 5);
  await shot(page, '51-licznik-po-odswiezeniu-sesji');

  // Any action in the app (here: opening the contract list, which calls the API) resets it too.
  await page.waitForTimeout(7_000);
  expect(await timerSeconds(page)).toBeLessThan(14 * 60 + 55);
  await page.getByRole('navigation', { name: 'Główna nawigacja' }).getByRole('link', { name: 'Umowy' }).click();
  await expect(page.getByRole('heading', { name: 'Umowy' })).toBeVisible();
  await expect.poll(() => timerSeconds(page)).toBeGreaterThan(14 * 60 + 55);
  await context.close();
});

test('S6. telefon: licznik i przycisk odświeżania widoczne także bez e-maila', async ({ browser }) => {
  test.skip(!!SESSION_SECONDS, 'scenariusz dla domyślnej konfiguracji');
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/dashboard');
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Odśwież sesję' })).toBeVisible();
  const box = await page.getByRole('button', { name: 'Odśwież sesję' }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(40);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, '52-licznik-sesji-telefon');
  await context.close();
});

test('S7. bez aktywności system sam wylogowuje po upływie czasu i informuje o tym', async ({ page }) => {
  test.skip(!SESSION_SECONDS, 'wymaga backendu z krótkim JWT_EXPIRES_IN i E2E_SESSION_SECONDS');
  test.setTimeout((SESSION_SECONDS * 2 + 60) * 1000);
  await login(page);
  const timer = page.getByRole('timer');
  await expect(timer).toBeVisible();
  // Short session: already in the last minute, so the countdown is shown as a warning.
  await shot(page, '53-licznik-ostatnia-minuta');

  // No clicks, no reloads: the app itself signs the user out once the time is up.
  await expect(page).toHaveURL(/\/login/, { timeout: (SESSION_SECONDS + 15) * 1000 });
  await expect(page.getByText('Sesja wygasła z powodu braku aktywności')).toBeVisible();
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  await shot(page, '54-automatyczne-wylogowanie');
});

test('S8. aktywność w innej karcie przedłuża sesję także w tej karcie (bez fałszywego wylogowania)', async ({ page, context }) => {
  test.skip(!SESSION_SECONDS, 'wymaga backendu z krótkim JWT_EXPIRES_IN i E2E_SESSION_SECONDS');
  test.setTimeout((SESSION_SECONDS * 3 + 60) * 1000);
  await login(page);
  const firstDeadline = Date.now() + SESSION_SECONDS * 1000;
  const other = await context.newPage();
  await other.goto('/dashboard');
  await expect(other.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  // Activity only in the other tab, shortly before the first deadline.
  await page.waitForTimeout(SESSION_SECONDS * 600);
  await other.getByRole('button', { name: 'Odśwież sesję' }).click();
  await expect.poll(() => timerSeconds(other)).toBeGreaterThan(SESSION_SECONDS - 5);

  // Past the first deadline the idle tab is still signed in: it picked up the shared deadline.
  await page.waitForTimeout(Math.max(0, firstDeadline + 5_000 - Date.now()));
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  // Then both tabs stay idle and both end up on the login screen.
  await expect(page).toHaveURL(/\/login/, { timeout: (SESSION_SECONDS + 15) * 1000 });
  await expect(other).toHaveURL(/\/login/, { timeout: 15_000 });
});

test('S9. „Wyloguj” w jednej karcie wylogowuje też drugą, bez komunikatu o bezczynności', async ({ browser }) => {
  test.skip(!!SESSION_SECONDS, 'scenariusz dla domyślnej konfiguracji');
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  await page.goto('/dashboard');
  await expect(page.getByRole('timer')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/contracts');
  await expect(other.getByRole('heading', { name: 'Umowy' })).toBeVisible();

  await page.getByRole('button', { name: 'Wyloguj' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(other).toHaveURL(/\/login$/, { timeout: 10_000 });
  await expect(other.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
  await expect(other.getByText('Sesja wygasła')).toHaveCount(0);
  await expect(page.getByText('Sesja wygasła')).toHaveCount(0);
  await context.close();
});
