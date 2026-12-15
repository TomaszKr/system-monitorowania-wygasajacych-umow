import { describe, expect, it } from 'vitest';
import { daysLabel, parseEmails, parseThresholds } from './format';

describe('format helpers', () => {
  it('parses thresholds, dedupes and sorts', () => {
    expect(parseThresholds('7, 30;14 30')).toEqual([30, 14, 7]);
  });
  it('rejects invalid thresholds', () => {
    expect(parseThresholds('')).toBeNull();
    expect(parseThresholds('abc')).toBeNull();
    expect(parseThresholds('-1')).toBeNull();
    expect(parseThresholds('1.5')).toBeNull();
    expect(parseThresholds('400')).toBeNull();
  });
  it('parses e-mails', () => {
    expect(parseEmails('A@x.pl, b@x.pl;a@x.pl')).toEqual(['a@x.pl', 'b@x.pl']);
    expect(parseEmails('')).toEqual([]);
  });
  it('labels days', () => {
    expect(daysLabel(0)).toBe('dzisiaj');
    expect(daysLabel(1)).toBe('jutro');
    expect(daysLabel(12)).toBe('za 12 dni');
    expect(daysLabel(-1)).toBe('1 dzień temu');
    expect(daysLabel(-3)).toBe('3 dni temu');
  });
});
