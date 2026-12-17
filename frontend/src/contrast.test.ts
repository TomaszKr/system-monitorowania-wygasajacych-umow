import { describe, expect, it } from 'vitest';
import css from './index.css?raw';

/* Guards WCAG 2.2 AA contrast of the colour tokens in index.css for both themes:
   1.4.3 text >= 4.5:1, 1.4.11 form-field borders / focus indicator >= 3:1. */

function tokens(selector: RegExp): Record<string, string> {
  const body = css.match(selector)?.[1] ?? '';
  return Object.fromEntries([...body.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
}

const light = tokens(/@theme\s*\{([\s\S]*?)\n\}/);
const dark = { ...light, ...tokens(/\n\.dark\s*\{([\s\S]*?)\n\}/) };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT: [string, string][] = [
  ['fg', 'bg'], ['fg', 'surface'], ['fg', 'surface-2'],
  ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-2'],
  ['link', 'surface'], ['danger', 'surface'], ['danger', 'danger-bg'], ['danger', 'bg'],
  ['on-primary', 'primary'], ['on-primary', 'primary-hover'],
  ['on-nav-active', 'nav-active'], ['fg', 'nav-hover'],
  ['critical-fg', 'critical-bg'], ['warning-fg', 'warning-bg'], ['active-fg', 'active-bg'], ['expired-fg', 'expired-bg'],
];
const NON_TEXT: [string, string][] = [['field', 'surface'], ['field', 'surface-2'], ['focus', 'surface'], ['focus', 'bg']];

describe('colour tokens meet WCAG AA', () => {
  it('known contrast values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  for (const [name, t] of [['jasny', light], ['ciemny', dark]] as const) {
    it(`motyw ${name}: tekst >= 4.5:1`, () => {
      for (const [f, b] of TEXT) {
        expect(t[f], `brak tokenu ${f}`).toBeDefined();
        expect(contrast(t[f], t[b]), `${f} na ${b}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const toast of ['toast-success', 'toast-error']) expect(contrast('#ffffff', t[toast]), toast).toBeGreaterThanOrEqual(4.5);
    });
    it(`motyw ${name}: obramowania pól i fokus >= 3:1`, () => {
      for (const [f, b] of NON_TEXT) expect(contrast(t[f], t[b]), `${f} na ${b}`).toBeGreaterThanOrEqual(3);
    });
  }
});
