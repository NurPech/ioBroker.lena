import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** Shortest and longest allowed PIN or login code */
export const CODE_MIN_LENGTH = 4;
/** Longest allowed PIN or login code */
export const CODE_MAX_LENGTH = 64;

/** Creates the secret of a link: 256 bits of randomness, URL safe */
export function createSecret(): string {
    return randomBytes(32).toString('base64url');
}

/**
 * Hash of the secret of a link. A fast hash is enough, because the secret is random and long.
 *
 * @param secret The secret from `createSecret()`
 */
export function hashSecret(secret: string): string {
    return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/**
 * Checks a secret against the stored hash in constant time
 *
 * @param secret The secret from the request
 * @param secretHash The stored hash
 */
export function verifySecret(secret: string, secretHash: string): boolean {
    const expected = Buffer.from(secretHash, 'hex');
    const actual = createHash('sha256').update(secret, 'utf8').digest();
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * If a PIN or login code has an acceptable length
 *
 * @param code The PIN or login code
 */
export function isValidCode(code: unknown): code is string {
    return typeof code === 'string' && code.length >= CODE_MIN_LENGTH && code.length <= CODE_MAX_LENGTH;
}

function derive(code: string, salt: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        scrypt(code, salt, 32, (err, key) => (err ? reject(err) : resolve(key)));
    });
}

/**
 * Hash of a PIN or login code. Those are short, so a slow hash with a salt is used.
 *
 * @param code The PIN or login code
 */
export async function hashCode(code: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(code, salt);
    return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

/**
 * Checks a PIN or login code against its stored hash in constant time
 *
 * @param code The PIN or login code from the request
 * @param stored The stored hash from `hashCode()`
 */
export async function verifyCode(code: string, stored: string): Promise<boolean> {
    const [scheme, saltHex, keyHex] = stored.split(':');
    if (scheme !== 'scrypt' || !saltHex || !keyHex || !/^[0-9a-f]+$/i.test(saltHex + keyHex)) {
        return false;
    }
    const expected = Buffer.from(keyHex, 'hex');
    const actual = await derive(code, Buffer.from(saltHex, 'hex'));
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}
