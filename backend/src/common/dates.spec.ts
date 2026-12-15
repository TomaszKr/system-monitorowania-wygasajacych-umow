import { addDays, contractStatus, daysBetween, isIsoDate, pickThreshold, todayIso } from './dates';

describe('dates', () => {
  it('validates ISO calendar dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-2-3')).toBe(false);
    expect(isIsoDate('abc')).toBe(false);
  });

  it('counts days across month, year and leap boundaries', () => {
    expect(daysBetween('2026-01-31', '2026-02-01')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-05-10', '2026-05-10')).toBe(0);
    expect(daysBetween('2026-05-10', '2026-05-01')).toBe(-9);
  });

  it('is not affected by DST changes', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('adds days', () => {
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('returns today in the requested time zone', () => {
    const instant = new Date('2026-06-30T23:30:00Z');
    expect(todayIso('UTC', instant)).toBe('2026-06-30');
    expect(todayIso('Europe/Warsaw', instant)).toBe('2026-07-01');
  });

  describe('pickThreshold', () => {
    const t = [30, 14, 7];
    it('returns null when no threshold is reached or contract expired', () => {
      expect(pickThreshold(31, t)).toBeNull();
      expect(pickThreshold(-1, t)).toBeNull();
    });
    it('picks the exact thresholds', () => {
      expect(pickThreshold(30, t)).toBe(30);
      expect(pickThreshold(14, t)).toBe(14);
      expect(pickThreshold(7, t)).toBe(7);
    });
    it('picks the most urgent reached threshold between and below thresholds', () => {
      expect(pickThreshold(20, t)).toBe(30);
      expect(pickThreshold(10, t)).toBe(14);
      expect(pickThreshold(3, t)).toBe(7);
      expect(pickThreshold(0, t)).toBe(7);
    });
    it('handles empty thresholds', () => {
      expect(pickThreshold(5, [])).toBeNull();
    });
  });

  it('classifies status', () => {
    expect(contractStatus(-1)).toBe('expired');
    expect(contractStatus(0)).toBe('critical');
    expect(contractStatus(7)).toBe('critical');
    expect(contractStatus(8)).toBe('warning');
    expect(contractStatus(30)).toBe('warning');
    expect(contractStatus(31)).toBe('active');
  });
});
