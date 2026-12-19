import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/* UI/UX task: mobile-first layout, light/dark/system theme, WCAG 2.2 AA checks (axe-core + targeted assertions). */

const EMAIL = process.env.DEMO_ADMIN_EMAIL ?? 'demo-admin@example.test';
const PASSWORD = process.env.DEMO_ADMIN_PASSWORD ?? '';
const SHOTS = process.env.SCREENSHOTS_DIR ?? '/screenshots';
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

fs.mkdirSync(SHOTS, { recursive: true });
let shotNo = 18; // app.spec.ts produces 01-18; continue the numbering (serial run, deterministic order)
const shot = (page: Page, name: string, fullPage = true) =>
  page.screenshot({ path: path.join(SHOTS, `${String(++shotNo).padStart(2, '0')}-${name}.png`), fullPage });

test.describe.configure({ mode: 'serial' });

// The session is an HttpOnly cookie: log in once through the API and reuse its cookie jar.
let session: Awaited<ReturnType<APIRequestContext['storageState']>> = { cookies: [], origins: [] };
test.beforeAll(async ({ request }) => {
  expect(PASSWORD, 'DEMO_ADMIN_PASSWORD musi być ustawione').not.toBe('');
  const r = await request.post('/api/auth/login', { data: { email: EMAIL, password: PASSWORD } });
  expect(r.ok(), `logowanie API: ${r.status()}`).toBeTruthy();
  session = await request.storageState();
  expect(session.cookies.map((c) => c.name)).toContain('cm_session');
});

type Scheme = 'light' | 'dark';
async function open(browser: Browser, opts: { scheme: Scheme; viewport: { width: number; height: number }; auth?: boolean; storedTheme?: string }) {
  const mobile = opts.viewport.width < 768;
  const ctx = await browser.newContext({
    colorScheme: opts.scheme, viewport: opts.viewport, isMobile: mobile, hasTouch: mobile, locale: 'pl-PL',
    storageState: opts.auth === false ? undefined : session,
  });
  await ctx.addInitScript((theme) => {
    if (theme && !sessionStorage.getItem('e2e-init')) localStorage.setItem('theme', theme);
    sessionStorage.setItem('e2e-init', '1'); // only seed once, so reloads keep what the app stored
  }, opts.storedTheme ?? '');
  return { ctx, page: await ctx.newPage() };
}

const isDark = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('dark'));
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const themeRadio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const pickTheme = (page: Page, name: string) => page.locator('label', { has: themeRadio(page, name) }).click();

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'strona nie może przewijać się poziomo').toBeLessThanOrEqual(0);
}

const axeReport: Record<string, unknown> = {};
async function axeCheck(page: Page, label: string) {
  const res = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const contrastIncomplete = res.incomplete.filter((i) => i.id === 'color-contrast').flatMap((i) => i.nodes.map((n) => n.target.join(' ')));
  const contrastPasses = res.passes.find((p) => p.id === 'color-contrast')?.nodes.length ?? 0;
  axeReport[label] = {
    violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    passes: res.passes.length,
    colorContrastCheckedNodes: contrastPasses,
    colorContrastIncomplete: contrastIncomplete,
  };
  expect(res.violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), label).toEqual([]);
  // Guard against a silent pass: axe must actually have evaluated text contrast on this page.
  expect(contrastPasses, `${label}: axe nie sprawdził żadnego kontrastu`).toBeGreaterThan(0);
}

/** Visits the key screens (data loaded) and runs `each` on every one. */
async function visitAll(page: Page, each: (name: string) => Promise<void>) {
  await page.goto('/dashboard');
  await expect(page.getByTestId('card-critical').locator('p').first()).not.toHaveText('–');
  await expect(page.getByText('[DEMO] Najem biura').filter({ visible: true }).first()).toBeVisible();
  await each('dashboard');

  await page.goto('/contracts');
  await expect(page.getByText('[DEMO] Hosting strony WWW').filter({ visible: true }).first()).toBeVisible();
  await each('umowy');

  await page.goto('/contracts/new');
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Podaj nazwę umowy')).toBeVisible();
  // Errors are programmatically tied to their fields (1.3.1 / 3.3.1), not only shown visually.
  const title = page.getByLabel('Nazwa umowy *');
  await expect(title).toHaveAccessibleDescription('Podaj nazwę umowy');
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toHaveAttribute('aria-required', 'true');
  await each('formularz-bledy');

  await page.goto('/settings');
  await expect(page.getByLabel('Progi alertów (dni przed wygaśnięciem)')).toHaveValue(/\d/);
  await each('ustawienia');
}

test.afterAll(() => {
  fs.writeFileSync(path.join(SHOTS, 'axe-report.json'), JSON.stringify(axeReport, null, 2));
});

test.describe('motyw', () => {
  test('9. systemowy (domyślny) podąża za ustawieniem systemu, także na żywo', async ({ browser }) => {
    const { ctx, page } = await open(browser, { scheme: 'dark', viewport: MOBILE, auth: false });
    await page.goto('/login');
    await expect(themeRadio(page, 'Systemowy')).toBeChecked();
    expect(await isDark(page)).toBe(true);
    expect(await bodyBg(page)).toBe('rgb(2, 6, 23)');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => isDark(page)).toBe(false);
    expect(await bodyBg(page)).toBe('rgb(248, 250, 252)');
    await ctx.close();
  });

  test('10. wybór Jasny/Ciemny nadpisuje system i przetrwa przeładowanie', async ({ browser }) => {
    const { ctx, page } = await open(browser, { scheme: 'dark', viewport: MOBILE });
    await page.goto('/dashboard');
    await pickTheme(page, 'Jasny');
    await expect(themeRadio(page, 'Jasny')).toBeChecked();
    expect(await isDark(page)).toBe(false);
    await page.reload();
    await expect(themeRadio(page, 'Jasny')).toBeChecked();
    expect(await isDark(page)).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');

    await page.emulateMedia({ colorScheme: 'light' });
    await pickTheme(page, 'Ciemny');
    expect(await isDark(page)).toBe(true);
    await page.reload();
    expect(await isDark(page)).toBe(true); // set by theme-init.js before React mounts
    // Browser chrome colour follows the app choice even though the system is light.
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#0f172a');

    await pickTheme(page, 'Systemowy');
    expect(await isDark(page)).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
    await ctx.close();
  });

  test('11. klawiatura: strzałki zmieniają motyw', async ({ browser }) => {
    const { ctx, page } = await open(browser, { scheme: 'light', viewport: DESKTOP, auth: false });
    await page.goto('/login');
    await themeRadio(page, 'Systemowy').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(themeRadio(page, 'Ciemny')).toBeChecked();
    expect(await isDark(page)).toBe(true);
    await page.keyboard.press('ArrowLeft');
    await expect(themeRadio(page, 'Jasny')).toBeChecked();
    expect(await isDark(page)).toBe(false);
    await ctx.close();
  });

  test('12. theme-init.js serwowany jako JavaScript (CSP: bez skryptów inline)', async ({ request }) => {
    const r = await request.get('/theme-init.js');
    expect(r.ok()).toBeTruthy();
    expect(r.headers()['content-type']).toContain('javascript');
  });
});

for (const scheme of ['light', 'dark'] as const) {
  const pl = scheme === 'light' ? 'jasny' : 'ciemny';

  test.describe(`WCAG 2.2 AA (axe-core), motyw ${pl}`, () => {
    test(`13-${pl}. telefon 390 px: logowanie, dashboard, umowy, formularz, ustawienia`, async ({ browser }) => {
      const anon = await open(browser, { scheme, viewport: MOBILE, auth: false });
      await anon.page.goto('/login');
      await expect(anon.page.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
      await axeCheck(anon.page, `mobile-${pl}-logowanie`);
      await shot(anon.page, `${pl}-mobile-logowanie`);
      await anon.ctx.close();

      const { ctx, page } = await open(browser, { scheme, viewport: MOBILE });
      await visitAll(page, async (name) => {
        await axeCheck(page, `mobile-${pl}-${name}`);
        await noHorizontalScroll(page);
        await shot(page, `${pl}-mobile-${name}`);
      });
      await ctx.close();
    });

    test(`14-${pl}. desktop 1280 px: logowanie, dashboard, umowy, formularz, ustawienia`, async ({ browser }) => {
      const anon = await open(browser, { scheme, viewport: DESKTOP, auth: false });
      await anon.page.goto('/login');
      await axeCheck(anon.page, `desktop-${pl}-logowanie`);
      await anon.ctx.close();

      const { ctx, page } = await open(browser, { scheme, viewport: DESKTOP });
      await visitAll(page, async (name) => {
        await axeCheck(page, `desktop-${pl}-${name}`);
        if (name === 'dashboard' || name === 'umowy') await shot(page, `${pl}-desktop-${name}`);
      });
      await ctx.close();
    });
  });
}

test.describe('mobile-first i dostępność: kontrole celowane', () => {
  test('15. reflow 320 px (WCAG 1.4.10): bez poziomego przewijania', async ({ browser }) => {
    const { ctx, page } = await open(browser, { scheme: 'light', viewport: { width: 320, height: 640 } });
    await visitAll(page, async () => noHorizontalScroll(page));
    await shot(page, 'reflow-320-ustawienia');
    await ctx.close();
    const anon = await open(browser, { scheme: 'light', viewport: { width: 320, height: 640 }, auth: false });
    await anon.page.goto('/login');
    await noHorizontalScroll(anon.page);
    await anon.ctx.close();
  });

  test('16. telefon: dolny pasek nawigacji i cele dotykowe >= 44 px (min. AA: 24 px)', async ({ browser }) => {
    const { ctx, page } = await open(browser, { scheme: 'light', viewport: MOBILE });
    await page.goto('/contracts');
    await expect(page.getByText('[DEMO] Hosting strony WWW').filter({ visible: true }).first()).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
    const navBox = (await nav.boundingBox())!;
    expect(navBox.y + navBox.height, 'nawigacja przyklejona do dołu ekranu').toBeCloseTo(MOBILE.height, 0);
    for (const name of ['Dashboard', 'Umowy', 'Ustawienia']) {
      const b = (await nav.getByRole('link', { name }).boundingBox())!;
      expect(b.height, `link ${name}`).toBeGreaterThanOrEqual(44);
    }
    const card = page.locator('ul li').filter({ hasText: '[DEMO] Hosting strony WWW' });
    for (const target of [card.getByRole('link', { name: 'Edytuj' }), card.getByRole('button', { name: 'Usuń' })]) {
      const b = (await target.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    for (const name of ['Jasny', 'Ciemny', 'Systemowy']) {
      const b = (await page.locator('label', { has: themeRadio(page, name) }).boundingBox())!;
      expect(Math.min(b.width, b.height), `przełącznik ${name}`).toBeGreaterThanOrEqual(40);
    }
    // Last card must be scrollable above the fixed bar.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = (await page.locator('ul li').last().boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(navBox.y);
    await ctx.close();
  });

  test('17. skip link, unikalne tytuły stron, fokus widoczny', async ({ browser }) => {
    const { ctx, page } = await open(browser, { scheme: 'light', viewport: DESKTOP });
    await page.goto('/dashboard');
    await expect(page).toHaveTitle('Dashboard · Monitor umów');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Przejdź do treści' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    const outline = await skip.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).toBe('solid');
    await shot(page, 'fokus-skip-link');
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();

    for (const [url, title] of [['/contracts', 'Umowy'], ['/contracts/new', 'Nowa umowa'], ['/settings', 'Ustawienia']]) {
      await page.goto(url);
      await expect(page).toHaveTitle(`${title} · Monitor umów`);
    }
    await ctx.close();
  });
});

test.describe('dostępność: fokus przełącznika, odstępy tekstu, zrzuty widoku', () => {
  test('18. przełącznik motywu: widoczny obrys fokusu z klawiatury (2.4.7)', async ({ browser }) => {
    for (const scheme of ['light', 'dark'] as const) {
      const { ctx, page } = await open(browser, { scheme, viewport: DESKTOP, auth: false });
      await page.goto('/login');
      const radio = themeRadio(page, 'Systemowy');
      for (let i = 0; i < 5 && !(await radio.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
      await expect(radio).toBeFocused();
      // The radio itself is visually hidden; the ring is drawn on its <label>.
      const ring = await radio.evaluate((el) => {
        const s = getComputedStyle(el.closest('label')!);
        return { style: s.outlineStyle, width: s.outlineWidth };
      });
      expect(ring).toEqual({ style: 'solid', width: '3px' });
      await shot(page, `fokus-przelacznik-${scheme === 'light' ? 'jasny' : 'ciemny'}`, false);
      await ctx.close();
    }
  });

  test('19. odstępy tekstu (1.4.12) i reflow 640 px (zoom 200%): nic się nie ucina', async ({ browser }) => {
    const SPACING = '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important } p { margin-bottom: 2em !important }';
    const clipped = (page: Page) =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('button, a, label, [class*="rounded-full"]')]
          // skip visually-hidden elements (sr-only, e.g. the unfocused skip link) and the intentionally truncated brand
          .filter((el) => el.offsetParent !== null && el.clientWidth > 1 && !el.closest('.sr-only') && !el.classList.contains('truncate'))
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => `${el.tagName.toLowerCase()}: ${el.textContent?.trim().slice(0, 40)}`),
      );
    for (const viewport of [MOBILE, { width: 640, height: 800 }, DESKTOP]) {
      const { ctx, page } = await open(browser, { scheme: 'light', viewport });
      await visitAll(page, async (name) => {
        await noHorizontalScroll(page);
        await page.addStyleTag({ content: SPACING });
        await noHorizontalScroll(page);
        expect(await clipped(page), `${viewport.width}px ${name}: elementy ucięte przy zwiększonych odstępach`).toEqual([]);
      });
      await ctx.close();
    }
  });

  test('20. telefon: zrzuty samego ekranu (dolny pasek na swoim miejscu)', async ({ browser }) => {
    for (const scheme of ['light', 'dark'] as const) {
      const { ctx, page } = await open(browser, { scheme, viewport: MOBILE });
      await page.goto('/contracts');
      await expect(page.getByText('[DEMO] Hosting strony WWW').filter({ visible: true }).first()).toBeVisible();
      await shot(page, `${scheme === 'light' ? 'jasny' : 'ciemny'}-mobile-umowy-ekran`, false);
      await ctx.close();
    }
  });
});
