import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/* Two-factor login (task b465b2d8): forced choice of a method, Google Authenticator, e-mail codes, admin switch. */

const ADMIN = process.env.DEMO_ADMIN_EMAIL ?? 'demo-admin@example.test';
const USER = process.env.DEMO_USER_EMAIL ?? 'demo-user@example.test';
const PASSWORD = process.env.DEMO_ADMIN_PASSWORD ?? '';
const MAILPIT = process.env.MAILPIT_API ?? 'http://mailpit:8025';
const SHOTS = process.env.SCREENSHOTS_DIR ?? '/screenshots';
const XHR = { 'X-Requested-With': 'XMLHttpRequest' };

fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

test.describe.configure({ mode: 'serial' });
test.use({ storageState: { cookies: [], origins: [] } });

/** What Google Authenticator computes from the key (RFC 6238); `offset` = 30 s steps from now. */
function totp(secret: string, offset = 0) {
  const bits = [...secret.replace(/\s/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const mac = createHmac('sha1', key).update(msg).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function mailCode(request: APIRequestContext) {
  const list = await (await request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${USER}` } })).json();
  const mail = await (await request.get(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json();
  return { code: /Kod logowania: (\d{6})/.exec(mail.Text)![1], count: list.messages.length as number };
}

async function password(page: Page, email = USER) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
}

/** Waits for the end of the logout: opening /login at once could cancel the request and keep the session. */
async function logout(page: Page) {
  await page.getByRole('button', { name: 'Wyloguj' }).click();
  await expect(page.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
}

async function a11y(page: Page, label: string) {
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), label).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label}: bez poziomego przewijania`).toBe(true);
}

const setupHeading = (page: Page) => page.getByRole('heading', { name: 'Ustaw logowanie dwuetapowe' });
const dashboard = (page: Page) => page.getByRole('heading', { name: 'Dashboard' });

let admin: BrowserContext;
let userId: string;
let secret: string;
let recovery: string[];

test.beforeAll(async ({ browser }) => {
  expect(PASSWORD, 'DEMO_ADMIN_PASSWORD musi być ustawione').not.toBe('');
  admin = await browser.newContext();
  const r = await admin.request.post('/api/auth/login', { data: { email: ADMIN, password: PASSWORD } });
  expect(r.ok(), `logowanie administratora: ${r.status()}`).toBeTruthy();
  const users = await (await admin.request.get('/api/users')).json();
  userId = users.find((u: { email: string }) => u.email === USER)?.id;
  expect(userId, `konto ${USER} (uruchom scripts/seed-demo.sh)`).toBeTruthy();
  // Known starting point, so the suite can be run again without a new seed.
  expect((await admin.request.delete(`/api/users/${userId}/2fa`, { headers: XHR })).status()).toBe(204);
  expect((await admin.request.patch(`/api/users/${userId}/2fa`, { headers: XHR, data: { required: true } })).ok()).toBeTruthy();
});

test.afterAll(async () => {
  // Leave the demo account ready for a manual test: required, not set up.
  await admin.request.delete(`/api/users/${userId}/2fa`, { headers: XHR });
  await admin.request.patch(`/api/users/${userId}/2fa`, { headers: XHR, data: { required: true } });
  await admin.close();
});

test('M1. po zalogowaniu system wymusza wybór metody; Google Authenticator przez kod QR', async ({ page }) => {
  await password(page);
  await expect(setupHeading(page)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Google Authenticator' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Kod e-mail' })).toBeVisible();
  await a11y(page, 'wybór metody');
  await shot(page, '60-2fa-wymuszony-wybor-metody');

  // No way around it: other addresses and the API stay closed.
  for (const url of ['/contracts', '/settings']) {
    await page.goto(url);
    await expect(setupHeading(page)).toBeVisible();
  }
  const api = await page.request.get('/api/contracts');
  expect(api.status()).toBe(403);
  expect((await api.json()).code).toBe('MFA_SETUP_REQUIRED');

  await page.getByRole('radio', { name: 'Google Authenticator' }).check();
  await page.getByRole('button', { name: 'Dalej' }).click();
  const qr = page.getByAltText('Kod QR do zeskanowania w Google Authenticator');
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((el: HTMLImageElement) => el.naturalWidth), 'obraz QR wczytany mimo CSP').toBeGreaterThan(100);
  secret = await page.getByTestId('totp-secret').innerText();
  await a11y(page, 'kod QR');
  await shot(page, '61-2fa-google-authenticator-qr');

  await page.getByLabel('Kod z 6 cyfr').fill(totp(secret, 5));
  await page.getByRole('button', { name: 'Potwierdź' }).click();
  await expect(page.getByRole('alert')).toContainText('Nieprawidłowy lub nieaktualny kod');

  await page.getByLabel('Kod z 6 cyfr').fill(totp(secret));
  await page.getByRole('button', { name: 'Potwierdź' }).click();
  await expect(page.getByRole('heading', { name: 'Zapisz kody odzyskiwania' })).toBeVisible();
  recovery = await page.getByTestId('recovery-codes').getByRole('listitem').allInnerTexts();
  expect(recovery).toHaveLength(10);
  await a11y(page, 'kody odzyskiwania');
  await shot(page, '62-2fa-kody-odzyskiwania');
  await expect(page.getByRole('button', { name: 'Gotowe' })).toBeDisabled();
  await page.getByLabel('Mam zapisane kody w bezpiecznym miejscu').check();
  await page.getByRole('button', { name: 'Gotowe' }).click();
  await expect(page.getByRole('navigation', { name: 'Główna nawigacja' })).toBeVisible();
});

test('M2. kolejne logowanie wymaga kodu z aplikacji; kod odzyskiwania zastępuje telefon', async ({ page, context }) => {
  await password(page);
  await expect(page.getByRole('heading', { name: 'Potwierdź logowanie' })).toBeVisible();
  await expect(page).toHaveTitle('Potwierdź logowanie · Monitor umów');
  await expect(page.getByLabel('Kod z 6 cyfr')).toBeFocused();
  expect((await context.cookies()).map((c) => c.name)).toEqual(['cm_mfa']);
  expect((await page.request.get('/api/contracts')).status()).toBe(401);
  await a11y(page, 'drugi krok logowania');
  await shot(page, '63-2fa-logowanie-kod-z-aplikacji');

  await page.getByLabel('Kod z 6 cyfr').fill(totp(secret, 5));
  await page.getByRole('button', { name: 'Potwierdź' }).click();
  await expect(page.getByRole('alert')).toContainText('Nieprawidłowy lub nieaktualny kod');
  await shot(page, '64-2fa-bledny-kod');

  // M1 used up the current code, so take the next one (one step of clock drift is accepted).
  await page.getByLabel('Kod z 6 cyfr').fill(totp(secret, 1));
  await page.getByRole('button', { name: 'Potwierdź' }).click();
  await expect(dashboard(page)).toBeVisible();
  await page.reload();
  await expect(dashboard(page)).toBeVisible();

  await logout(page);
  await password(page);
  await page.getByRole('button', { name: 'Użyj kodu odzyskiwania' }).click();
  await page.getByLabel('Kod odzyskiwania').fill(recovery[0].toLowerCase());
  await shot(page, '65-2fa-kod-odzyskiwania');
  await page.getByRole('button', { name: 'Potwierdź' }).click();
  await expect(dashboard(page)).toBeVisible();
  await context.storageState({ path: '/tmp/e2e-mfa-user.json' });
});

test('M3. ustawienia: zmiana metody na kod e-mail i logowanie kodem z wiadomości', async ({ browser, request }) => {
  const context = await browser.newContext({ storageState: '/tmp/e2e-mfa-user.json' });
  const page = await context.newPage();
  // Answered directly: a redirect from nginx would lead to its internal port, unreachable from outside Compose.
  expect((await page.request.get('/api/auth/2fa', { maxRedirects: 0 })).status()).toBe(200);
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Logowanie dwuetapowe' });
  await expect(section).toContainText('Włączone: Google Authenticator. Pozostałe kody odzyskiwania: 9.');
  await expect(section.getByRole('button', { name: 'Wyłącz' })).toHaveCount(0); // required by the administrator
  await shot(page, '66-2fa-ustawienia-uzytkownika');

  await section.getByRole('button', { name: 'Zmień metodę' }).click();
  await section.getByRole('radio', { name: 'Kod e-mail' }).check();
  await section.getByLabel('Potwierdź hasłem').fill(PASSWORD);
  await section.getByRole('button', { name: 'Dalej' }).click();
  await expect(section.getByText('Wpisz kod wysłany na adres')).toBeVisible();
  const first = await mailCode(request);
  await section.getByLabel('Kod z 6 cyfr').fill(first.code);
  await section.getByRole('button', { name: 'Potwierdź' }).click();
  await section.getByLabel('Mam zapisane kody w bezpiecznym miejscu').check();
  await section.getByRole('button', { name: 'Gotowe' }).click();
  await expect(section).toContainText('Włączone: kod e-mail');

  await logout(page);
  await password(page);
  await expect(page.getByText('Wpisz kod wysłany na Twój adres e-mail')).toBeVisible();
  await shot(page, '67-2fa-logowanie-kod-email');
  const second = await mailCode(request);
  expect(second.count).toBe(first.count + 1);
  await page.getByLabel('Kod z 6 cyfr').fill(second.code);
  await page.getByRole('button', { name: 'Potwierdź' }).click();
  await expect(dashboard(page)).toBeVisible();
  await context.close();
});

test('M4. administrator włącza i wyłącza wymóg dla konta oraz resetuje metodę', async ({ browser }) => {
  const page = await admin.newPage();
  // Screenshots must not show real accounts of this installation: list only the demo ones.
  await page.route('**/api/users', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const users = (await response.json()) as { email: string }[];
    await route.fulfill({ response, json: users.filter((u) => u.email.endsWith('@example.test')) });
  });
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Zarządzaj użytkownikami' }).click();
  await expect(page.getByRole('heading', { name: 'Użytkownicy', level: 1 })).toBeVisible();
  const row = page.getByTestId('user-row').filter({ hasText: USER });
  const required = row.getByRole('checkbox', { name: `Wymagaj logowania dwuetapowego: ${USER}` });
  await expect(row).toContainText('Włączone: kod e-mail');
  await expect(required).toBeChecked();
  await a11y(page, 'użytkownicy');
  await shot(page, '68-2fa-administrator-uzytkownicy');

  await row.getByRole('button', { name: `Zresetuj logowanie dwuetapowe: ${USER}` }).click();
  await row.getByRole('button', { name: 'Potwierdź reset' }).click();
  await expect(row).toContainText('Użytkownik wybierze metodę przy najbliższym wejściu');
  await required.click();
  await expect(required).not.toBeChecked();
  await expect(row).toContainText('Wyłączone');
  await shot(page, '69-2fa-administrator-wymog-wylaczony');

  // Requirement off: the password is enough and nothing is forced.
  const context = await browser.newContext();
  const userPage = await context.newPage();
  await password(userPage);
  await expect(dashboard(userPage)).toBeVisible();
  await userPage.goto('/users');
  await expect(userPage).toHaveURL(/\/settings$/); // not for regular users
  await expect(userPage.getByRole('region', { name: 'Logowanie dwuetapowe' }).getByRole('button', { name: 'Włącz' })).toBeVisible();

  // Turned on again while the user is working: applies at the next action.
  await required.click();
  await expect(required).toBeChecked();
  await userPage.getByRole('navigation', { name: 'Główna nawigacja' }).getByRole('link', { name: 'Umowy' }).click();
  await expect(setupHeading(userPage)).toBeVisible();
  await context.close();
  await page.close();
});

test('M5. telefon 390 px, motyw ciemny: ekran wyboru i kod QR', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const page = await context.newPage();
  await password(page);
  await expect(setupHeading(page)).toBeVisible();
  await a11y(page, 'telefon: wybór metody');
  await shot(page, '70-2fa-telefon-wybor-metody');
  await page.getByRole('radio', { name: 'Google Authenticator' }).check();
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(page.getByAltText('Kod QR do zeskanowania w Google Authenticator')).toBeVisible();
  await a11y(page, 'telefon: kod QR');
  await shot(page, '71-2fa-telefon-kod-qr');
  await context.close();
});
