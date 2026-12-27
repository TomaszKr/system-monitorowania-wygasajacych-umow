import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt } from 'crypto';
import { base32Encode } from './totp';

/** Independent 256-bit keys derived from one configured secret (MFA_ENCRYPTION_KEY, by default JWT_SECRET). */
export function deriveKey(masterSecret: string, purpose: 'totp-secret' | 'email-code'): Buffer {
  return Buffer.from(hkdfSync('sha256', masterSecret, 'contract-monitor-2fa', purpose, 32));
}

/** AES-256-GCM; `context` (user id) is authenticated, so a ciphertext copied to another account does not decrypt. */
export function encryptSecret(plain: string, key: Buffer, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64'))).join(':');
}

/** Throws when the key, the context or the data do not match. */
export function decryptSecret(stored: string, key: Buffer, context: string): string {
  const [version, iv, tag, data] = stored.split(':');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unknown secret format');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: 16 })
    .setAAD(Buffer.from(context))
    .setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

export const generateEmailCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Keyed hash: a plain hash of a 6-digit code could be reversed instantly from a database dump. */
export const hashEmailCode = (code: string, key: Buffer, userId: string) => createHmac('sha256', key).update(`${userId}:${code}`).digest('hex');

export const RECOVERY_CODE_COUNT = 10;

/** One-time recovery codes, 80 random bits each: XXXX-XXXX-XXXX-XXXX. */
export const generateRecoveryCodes = () =>
  Array.from({ length: RECOVERY_CODE_COUNT }, () => base32Encode(randomBytes(10)).match(/.{4}/g)!.join('-'));

/** Users retype codes with spaces, dashes or in lower case. */
export const normalizeCode = (input: string) => input.replace(/[\s-]/g, '').toUpperCase();

/** Unkeyed on purpose: 80 bits cannot be guessed offline, and the codes keep working after a key rotation. */
export const hashRecoveryCode = (code: string) => createHash('sha256').update(normalizeCode(code)).digest('hex');
