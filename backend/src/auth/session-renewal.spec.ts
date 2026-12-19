import { RENEW_MIN_INTERVAL_SEC, parseDurationSeconds, secondsLeft, sessionStart, shouldRenew } from './session-renewal';

const M = 60;
const H = 3600;
const DAY = 24 * H;
const MAX = 7 * DAY;
const LOGIN = 1_800_000_000; // arbitrary login time (seconds)
const token = (iat: number, lifetime = 15 * M, authTime: number | undefined = LOGIN) => ({ iat, exp: iat + lifetime, auth_time: authTime });

describe('parseDurationSeconds', () => {
  it('accepts plain seconds and s/m/h/d units', () => {
    expect(parseDurationSeconds('3600')).toBe(3600);
    expect(parseDurationSeconds('90s')).toBe(90);
    expect(parseDurationSeconds('30m')).toBe(1800);
    expect(parseDurationSeconds('12H')).toBe(12 * H);
    expect(parseDurationSeconds(' 7d ')).toBe(MAX);
  });
  it('falls back to 7 days when unset or empty', () => {
    expect(parseDurationSeconds(undefined)).toBe(MAX);
    expect(parseDurationSeconds('  ')).toBe(MAX);
  });
  it('rejects invalid, zero or fractional values', () => {
    for (const bad of ['0', '0d', '-1h', '1.5h', '7 days', 'abc', '1w']) {
      expect(() => parseDurationSeconds(bad)).toThrow(/SESSION_MAX_AGE/);
    }
  });
});

describe('sessionStart', () => {
  it('uses auth_time, or iat for tokens issued before renewal existed', () => {
    expect(sessionStart({ iat: 10, exp: 20, auth_time: 5 })).toBe(5);
    expect(sessionStart({ iat: 10, exp: 20 })).toBe(10);
    expect(sessionStart({})).toBeNull();
  });
});

describe('shouldRenew (every action restarts the 15 min idle clock)', () => {
  it('does not renew a token issued a moment ago (throttle against bursts of requests)', () => {
    expect(shouldRenew(token(LOGIN), LOGIN, MAX)).toBe(false);
    expect(shouldRenew(token(LOGIN), LOGIN + RENEW_MIN_INTERVAL_SEC - 1, MAX)).toBe(false);
  });

  it('renews on any request once the token is a few seconds old, long before half of its lifetime', () => {
    expect(shouldRenew(token(LOGIN), LOGIN + RENEW_MIN_INTERVAL_SEC, MAX)).toBe(true);
    expect(shouldRenew(token(LOGIN), LOGIN + 3 * M, MAX)).toBe(true);
    expect(shouldRenew(token(LOGIN), LOGIN + 15 * M - 1, MAX)).toBe(true);
  });

  it('uses half of the lifetime as the throttle for very short tokens', () => {
    expect(shouldRenew(token(LOGIN, 6), LOGIN + 2, MAX)).toBe(false);
    expect(shouldRenew(token(LOGIN, 6), LOGIN + 3, MAX)).toBe(true);
  });

  it('does not renew an expired token', () => {
    expect(shouldRenew(token(LOGIN), LOGIN + 15 * M, MAX)).toBe(false);
  });

  it('keeps renewing an active session until the hard cap, then stops', () => {
    const capped = { iat: LOGIN + MAX - 10 * M, exp: LOGIN + MAX, auth_time: LOGIN }; // token cut at the cap
    expect(shouldRenew(capped, LOGIN + MAX - 5 * M, MAX)).toBe(false);
    const nearCap = token(LOGIN + MAX - 20 * M); // exp 5 min before the cap
    expect(shouldRenew(nearCap, LOGIN + MAX - 10 * M, MAX)).toBe(true); // can still gain up to 5 min
  });

  it('replaces a token issued under a longer idle timeout (former 8 h default) with a shorter one', () => {
    const long = token(LOGIN, 8 * H);
    expect(shouldRenew(long, LOGIN + M, MAX, 15 * M)).toBe(true);
    expect(shouldRenew(long, LOGIN + 1, MAX, 15 * M)).toBe(false); // throttle still applies
    expect(shouldRenew(token(LOGIN), LOGIN + M, MAX, 15 * M)).toBe(true); // normal 15 min token, extended
    expect(shouldRenew(token(LOGIN + MAX - 10 * M), LOGIN + MAX - 5 * M, MAX, 15 * M)).toBe(false); // exp at the cap
  });

  it('treats a legacy token without auth_time as a session started at iat', () => {
    const legacy = token(LOGIN, 8 * H, undefined); // issued with the former 8 h default
    expect(shouldRenew(legacy, LOGIN + 5 * H, MAX)).toBe(true);
    expect(shouldRenew(legacy, LOGIN + 5 * H, 8 * H)).toBe(false); // cap = iat + 8h = exp, nothing to gain
  });

  it('ignores tokens without iat/exp or with a non-positive lifetime', () => {
    expect(shouldRenew({ exp: LOGIN + H, auth_time: LOGIN }, LOGIN + M, MAX)).toBe(false);
    expect(shouldRenew({ iat: LOGIN, auth_time: LOGIN }, LOGIN + M, MAX)).toBe(false);
    expect(shouldRenew({ iat: LOGIN, exp: LOGIN, auth_time: LOGIN }, LOGIN + M, MAX)).toBe(false);
  });
});

describe('secondsLeft', () => {
  it('counts whole seconds to exp and never goes below zero', () => {
    expect(secondsLeft({ exp: LOGIN + 15 * M }, LOGIN)).toBe(900);
    expect(secondsLeft({ exp: LOGIN }, LOGIN + 10)).toBe(0);
    expect(secondsLeft({}, LOGIN)).toBe(0);
    expect(secondsLeft(null, LOGIN)).toBe(0);
  });
});
