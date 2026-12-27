import { decryptSecret, deriveKey, encryptSecret, generateEmailCode, generateRecoveryCodes, hashEmailCode, hashRecoveryCode, normalizeCode } from './mfa-crypto';
import { base32Decode, base32Encode, generateTotpSecret, hotp, matchTotpStep, otpauthUrl, totpStep } from './totp';

describe('TOTP', () => {
  const rfcSecret = Buffer.from('12345678901234567890');

  // RFC 6238, appendix B (SHA-1, 8 digits).
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('matches the RFC 6238 vector for t=%i', (t, expected) => {
    expect(hotp(rfcSecret, totpStep(t * 1000), 8)).toBe(expected);
  });

  it('encodes and decodes base32 (RFC 4648 vectors)', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('mzxw 6ytb-oi======').toString()).toBe('foobar');
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
    expect(() => base32Decode('0189')).toThrow();
  });

  it('accepts one step of clock drift each way, not two, and reports the matched step', () => {
    const secret = base32Encode(rfcSecret);
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    for (const d of [-1, 0, 1]) expect(matchTotpStep(secret, hotp(rfcSecret, step + d), now)).toBe(step + d);
    for (const d of [-2, 2]) expect(matchTotpStep(secret, hotp(rfcSecret, step + d), now)).toBeNull();
  });

  it('rejects malformed codes', () => {
    for (const c of ['', '12345', '1234567', 'abcdef', '１２３４５６']) expect(matchTotpStep(base32Encode(rfcSecret), c, 0)).toBeNull();
  });

  it('builds a key URI Google Authenticator understands', () => {
    const url = otpauthUrl('Monitor umów', 'a+b@example.test', 'ABC');
    expect(url).toBe('otpauth://totp/Monitor%20um%C3%B3w:a%2Bb%40example.test?secret=ABC&issuer=Monitor%20um%C3%B3w&algorithm=SHA1&digits=6&period=30');
  });
});

describe('2FA secrets', () => {
  const key = deriveKey('master', 'totp-secret');

  it('derives different keys per purpose and per master secret', () => {
    expect(key).toHaveLength(32);
    expect(deriveKey('master', 'email-code').equals(key)).toBe(false);
    expect(deriveKey('other', 'totp-secret').equals(key)).toBe(false);
  });

  it('round-trips a secret, bound to the key and the user', () => {
    const enc = encryptSecret('SECRET', key, 'user-1');
    expect(enc).not.toContain('SECRET');
    expect(encryptSecret('SECRET', key, 'user-1')).not.toBe(enc);
    expect(decryptSecret(enc, key, 'user-1')).toBe('SECRET');
    expect(() => decryptSecret(enc, key, 'user-2')).toThrow();
    expect(() => decryptSecret(enc, deriveKey('other', 'totp-secret'), 'user-1')).toThrow();
    expect(() => decryptSecret('zly-format', key, 'user-1')).toThrow();
  });

  it('generates 6-digit e-mail codes hashed per user', () => {
    expect(generateEmailCode()).toMatch(/^\d{6}$/);
    expect(hashEmailCode('123456', key, 'a')).not.toBe(hashEmailCode('123456', key, 'b'));
  });

  it('generates unique recovery codes that survive retyping', () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
    expect(hashRecoveryCode(codes[0].toLowerCase().replace(/-/g, ' '))).toBe(hashRecoveryCode(codes[0]));
    expect(normalizeCode(' 123 456 ')).toBe('123456');
  });
});
