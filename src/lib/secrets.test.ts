import assert from 'node:assert/strict';
import { createSecret, hashCode, hashSecret, isValidCode, verifyCode, verifySecret } from './secrets';

describe('secrets', () => {
    it('creates long, different, URL safe secrets', () => {
        const a = createSecret();
        const b = createSecret();
        assert.notEqual(a, b);
        assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    });

    it('verifies a secret against its hash only', () => {
        const secret = createSecret();
        const hash = hashSecret(secret);
        assert.equal(verifySecret(secret, hash), true);
        assert.equal(verifySecret(`${secret}x`, hash), false);
        assert.equal(verifySecret(createSecret(), hash), false);
        assert.equal(hash.includes(secret), false);
    });

    it('rejects a broken stored hash', () => {
        assert.equal(verifySecret('abc', ''), false);
        assert.equal(verifySecret('abc', 'zz'), false);
    });
});

describe('codes', () => {
    it('accepts codes of a sensible length only', () => {
        assert.equal(isValidCode('1234'), true);
        assert.equal(isValidCode('123'), false);
        assert.equal(isValidCode('x'.repeat(65)), false);
        assert.equal(isValidCode(1234), false);
        assert.equal(isValidCode(undefined), false);
    });

    it('verifies a code against its salted hash', async () => {
        const hash = await hashCode('4711');
        assert.equal(await verifyCode('4711', hash), true);
        assert.equal(await verifyCode('4712', hash), false);
        assert.equal(hash.includes('4711'), false);
    });

    it('uses a new salt every time', async () => {
        assert.notEqual(await hashCode('4711'), await hashCode('4711'));
    });

    it('rejects a broken stored hash', async () => {
        for (const stored of ['', 'scrypt', 'scrypt:aa', 'md5:aa:bb', 'scrypt:zz:zz', 'scrypt:aa:bb:cc']) {
            assert.equal(await verifyCode('4711', stored), false, stored);
        }
    });
});
