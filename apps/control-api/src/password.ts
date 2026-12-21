import crypto from 'node:crypto';

export const LOCAL_PASSWORD_ITERATIONS = 120_000;
const KEY_LENGTH_BYTES = 64;
const SALT_BYTES = 16;

export interface PasswordHashRecord {
  hash: string;
  salt: string;
  iterations: number;
}

/**
 * Matches apps/vtt/server/utils/auth.ts exactly so passwords created or reset
 * in control-api verify seamlessly against VTT's local login.
 */
export function hashLocalPassword(
  password: string,
  salt?: string,
  iterations = LOCAL_PASSWORD_ITERATIONS,
): PasswordHashRecord {
  const resolvedSalt = salt || crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = crypto
    .pbkdf2Sync(password, resolvedSalt, iterations, KEY_LENGTH_BYTES, 'sha512')
    .toString('hex');
  return { hash: derived, salt: resolvedSalt, iterations };
}

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_=+?';
const ALL = `${UPPER}${LOWER}${DIGITS}${SYMBOLS}`;

function randomChar(alphabet: string): string {
  return alphabet[crypto.randomInt(alphabet.length)]!;
}

/** Generates a 16-character random password containing all 4 character classes. */
export function generateTemporaryPassword(length = 16): string {
  const effectiveLength = Math.max(length, 12);
  const chars = [
    randomChar(UPPER),
    randomChar(LOWER),
    randomChar(DIGITS),
    randomChar(SYMBOLS),
  ];
  while (chars.length < effectiveLength) {
    chars.push(randomChar(ALL));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join('');
}
