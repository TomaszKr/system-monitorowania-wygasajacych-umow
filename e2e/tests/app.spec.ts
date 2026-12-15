import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EMAIL = process.env.DEMO_ADMIN_EMAIL ?? 'demo-admin@example.test';
const PASSWORD = process.env.DEMO_ADMIN_PASSWORD ?? '';
const SHOTS = process.env.SCREENSHOTS_DIR ?? '/screenshots';
const STATE = '/tmp/e2e-auth.json';
const RUN = Date.now().toString(36); // unique per run, so leftovers of an aborted run never collide
const TITLE = `E2E Umowa testowa ${RUN}`;
const TITLE_EDITED = `E2E Umowa edytowana ${RUN}`;

fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

function isoPlusDays(n: number) {
  const d = new Date(Date.now() + n * 86_400_000);
  return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }); // YYYY-MM-DD
}

// Scenarios depend on each other (login -> state reuse; create -> edit -> delete).
test.describe.configure({ mode: 'serial' });

test('1. logowanie: błędne hasło, potem poprawne', async ({ page }) => {
  expect(PASSWORD, 'DEMO_ADMIN_PASSWORD musi być ustawione').not.toBe('');
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
  await shot(page, '01-logowanie');

  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Hasło').fill('zle-haslo-12345');
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page.getByRole('alert')).toContainText('Nieprawidłowy e-mail lub hasło');
  await shot(page, '02-logowanie-bledne-haslo');

  await page.getByLabel('Hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.context().storageState({ path: STATE });
});

test.describe('po zalogowaniu', () => {
  test.use({ storageState: STATE });

  test('2. dashboard: karty i tabela', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    for (const key of ['critical', 'warning', 'expired', 'active']) {
      await expect(page.getByTestId(`card-${key}`)).toBeVisible();
    }
    const num = async (key: string) => Number((await page.getByTestId(`card-${key}`).locator('p').first().innerText()).trim());
    await expect.poll(() => num('critical')).toBeGreaterThanOrEqual(1); // demo: 5 dni
    expect(await num('warning')).toBeGreaterThanOrEqual(1); // demo: 20 dni
    expect(await num('expired')).toBeGreaterThanOrEqual(1); // demo: po terminie
    expect(await num('active')).toBeGreaterThanOrEqual(1); // demo: 60 dni
    const rows = page.getByTestId('contract-row');
    await expect(rows.filter({ hasText: '[DEMO] Licencja oprogramowania księgowego' })).toBeVisible();
    await expect(rows.filter({ hasText: '[DEMO] Najem biura' })).toBeVisible();
    await expect(page.getByText('[DEMO] Serwis klimatyzacji')).toHaveCount(0); // 60 dni: poza oknem 30 dni
    await shot(page, '03-dashboard');

    await page.goto('/contracts');
    await expect(page.getByTestId('contract-row').filter({ hasText: '[DEMO] Hosting strony WWW' })).toBeVisible();
    await expect(page.getByTestId('contract-row').filter({ hasText: '[DEMO] Serwis klimatyzacji' })).toBeVisible();
    await shot(page, '04-lista-umow');
  });

  test('3. dodanie umowy przez formularz (z walidacją)', async ({ page }) => {
    await page.goto('/contracts/new');
    await expect(page.getByRole('heading', { name: 'Nowa umowa' })).toBeVisible();
    await page.getByRole('button', { name: 'Zapisz' }).click();
    await expect(page.getByText('Podaj nazwę umowy')).toBeVisible();
    await expect(page.getByText('Wybierz datę wygaśnięcia')).toBeVisible();
    await shot(page, '05-formularz-walidacja');

    await page.getByLabel('Nazwa umowy *').fill(TITLE);
    await page.getByLabel('Kontrahent *').fill('Kontrahent Testowy');
    await page.getByLabel('Data wygaśnięcia *').fill(isoPlusDays(45));
    await page.getByLabel('Osoba odpowiedzialna *').fill('Tester E2E');
    await page.getByLabel('E-mail osoby odpowiedzialnej (dostanie alerty)').fill('tester@example.test');
    await page.getByLabel('Opis').fill('Umowa utworzona przez test e2e.');
    await shot(page, '06-formularz-wypelniony');
    await page.getByRole('button', { name: 'Zapisz' }).click();

    await expect(page).toHaveURL(/\/contracts$/);
    await expect(page.getByText('Dodano umowę')).toBeVisible();
    await expect(page.getByTestId('contract-row').filter({ hasText: TITLE })).toBeVisible();
    await shot(page, '07-umowa-dodana');
  });

  test('4. edycja umowy', async ({ page }) => {
    await page.goto('/contracts');
    const row = page.getByTestId('contract-row').filter({ hasText: TITLE });
    await row.getByRole('link', { name: 'Edytuj' }).click();
    await expect(page.getByRole('heading', { name: 'Edycja umowy' })).toBeVisible();
    await expect(page.getByLabel('Nazwa umowy *')).toHaveValue(TITLE);
    await shot(page, '08-edycja-formularz');
    await page.getByLabel('Nazwa umowy *').fill(TITLE_EDITED);
    await page.getByLabel('Data wygaśnięcia *').fill(isoPlusDays(6));
    await page.getByRole('button', { name: 'Zapisz' }).click();
    await expect(page).toHaveURL(/\/contracts$/);
    await expect(page.getByText('Zapisano zmiany')).toBeVisible();
    const edited = page.getByTestId('contract-row').filter({ hasText: TITLE_EDITED });
    await expect(edited).toBeVisible();
    await expect(edited).toContainText('Krytyczna'); // 6 dni => status krytyczny
    await shot(page, '09-po-edycji');
  });

  test('5. usunięcie umowy (z potwierdzeniem)', async ({ page }) => {
    await page.goto('/contracts');
    const row = page.getByTestId('contract-row').filter({ hasText: TITLE_EDITED });
    await row.getByRole('button', { name: 'Usuń' }).click();
    await expect(row.getByRole('button', { name: 'Potwierdź usunięcie' })).toBeVisible();
    await shot(page, '10-potwierdzenie-usuniecia');
    await row.getByRole('button', { name: 'Potwierdź usunięcie' }).click();
    await expect(page.getByText('Umowa została usunięta')).toBeVisible();
    await expect(page.getByText(TITLE_EDITED)).toHaveCount(0);
    await shot(page, '11-po-usunieciu');
  });

  test('6. ustawienia powiadomień', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Ustawienia' })).toBeVisible();
    const thresholds = page.getByLabel('Progi alertów (dni przed wygaśnięciem)');
    await expect(thresholds).toHaveValue(/\d/);
    const original = await thresholds.inputValue();
    await shot(page, '12-ustawienia');

    await thresholds.fill('abc');
    await page.getByRole('button', { name: 'Zapisz ustawienia' }).click();
    await expect(page.getByText('Podaj liczby całkowite 0–365 oddzielone przecinkami')).toBeVisible();
    await shot(page, '13-ustawienia-walidacja');

    await thresholds.fill('45, 30, 14, 7');
    await page.getByLabel('Adresy e-mail powiadomień').fill('powiadomienia@example.test');
    await page.getByRole('button', { name: 'Zapisz ustawienia' }).click();
    await expect(page.getByText('Ustawienia powiadomień zostały zapisane')).toBeVisible();
    await shot(page, '14-ustawienia-zapisane');

    await page.reload();
    await expect(page.getByLabel('Progi alertów (dni przed wygaśnięciem)')).toHaveValue('45, 30, 14, 7');
    await expect(page.getByLabel('Adresy e-mail powiadomień')).toHaveValue('powiadomienia@example.test');

    // restore defaults so the demo stays predictable
    await page.getByLabel('Progi alertów (dni przed wygaśnięciem)').fill(original);
    await page.getByLabel('Adresy e-mail powiadomień').fill('');
    await page.getByRole('button', { name: 'Zapisz ustawienia' }).click();
    await expect(page.getByText('Ustawienia powiadomień zostały zapisane')).toBeVisible();
  });
});

test.describe('widok mobilny 390 px', () => {
  test.use({ storageState: STATE, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  const noHorizontalScroll = async (page: Page) => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'strona nie może przewijać się poziomo').toBeLessThanOrEqual(0);
  };

  test('7. dashboard i lista jako karty, bez poziomego przewijania', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByTestId('card-critical')).toBeVisible();
    await expect(page.locator('ul li').filter({ hasText: '[DEMO] Najem biura' })).toBeVisible();
    await expect(page.locator('table')).toBeHidden(); // na telefonie tabela zastąpiona kartami
    await noHorizontalScroll(page);
    await shot(page, '15-mobile-dashboard');

    await page.goto('/contracts');
    await expect(page.locator('ul li').filter({ hasText: '[DEMO] Hosting strony WWW' })).toBeVisible();
    await noHorizontalScroll(page);
    await shot(page, '16-mobile-umowy');

    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Ustawienia' })).toBeVisible();
    await expect(page.getByLabel('Progi alertów (dni przed wygaśnięciem)')).toHaveValue(/\d/);
    await noHorizontalScroll(page);
    await shot(page, '17-mobile-ustawienia');
  });

  test.describe('bez sesji', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('8. mobile: logowanie', async ({ page }) => {
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
      await noHorizontalScroll(page);
      await shot(page, '18-mobile-logowanie');
    });
  });
});
