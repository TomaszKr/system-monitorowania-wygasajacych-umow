import { describe, expect, it } from 'vitest';
import { parseThemePref, resolveTheme, THEME_OPTIONS } from './theme';

describe('theme', () => {
  it('parses stored preference, defaulting to system', () => {
    expect(parseThemePref('light')).toBe('light');
    expect(parseThemePref('dark')).toBe('dark');
    expect(parseThemePref(null)).toBe('system');
    expect(parseThemePref('')).toBe('system');
    expect(parseThemePref('purple')).toBe('system');
  });

  it('resolves system preference from the OS setting', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('explicit choice overrides the OS setting', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('offers the three options with Polish labels', () => {
    expect(THEME_OPTIONS.map((o) => o.label)).toEqual(['Jasny', 'Ciemny', 'Systemowy']);
  });
});
