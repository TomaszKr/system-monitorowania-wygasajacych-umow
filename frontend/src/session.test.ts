import { describe, expect, it } from 'vitest';
import { deadlineFromHeader, describeRemaining, formatRemaining } from './session';

describe('session countdown helpers', () => {
  it('turns the X-Session-Expires-In header into an absolute deadline', () => {
    expect(deadlineFromHeader('900', 1_000)).toBe(901_000);
    expect(deadlineFromHeader(0, 1_000)).toBe(1_000);
  });

  it('ignores a missing or invalid header', () => {
    expect(deadlineFromHeader(undefined, 1_000)).toBeNull();
    expect(deadlineFromHeader(null, 1_000)).toBeNull();
    expect(deadlineFromHeader('', 1_000)).toBeNull();
    expect(deadlineFromHeader('abc', 1_000)).toBeNull();
    expect(deadlineFromHeader('-5', 1_000)).toBeNull();
  });

  it('formats the time left as mm:ss, rounding up and never below zero', () => {
    expect(formatRemaining(15 * 60_000)).toBe('15:00');
    expect(formatRemaining(14 * 60_000 + 5_400)).toBe('14:06');
    expect(formatRemaining(59_001)).toBe('01:00');
    expect(formatRemaining(1)).toBe('00:01');
    expect(formatRemaining(0)).toBe('00:00');
    expect(formatRemaining(-3_000)).toBe('00:00');
    expect(formatRemaining(2 * 3_600_000 + 61_000)).toBe('2:01:01');
  });

  it('describes the time left for screen readers', () => {
    expect(describeRemaining(14 * 60_000 + 5_000)).toBe('14 min 5 s');
    expect(describeRemaining(42_000)).toBe('42 s');
  });
});
