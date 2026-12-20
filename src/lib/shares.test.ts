import assert from 'node:assert/strict';
import { createSecret, hashSecret } from './secrets';
import { authenticate, buildToken, getShareStatus, normalizeShares, parseToken } from './shares';
import type { Share } from './types';

const NOW = 1_800_000_000_000;

function makeShare(secret: string, extra: Partial<Share> = {}): Share {
    return {
        id: 'anna',
        name: 'Anna',
        createdAt: NOW - 1000,
        expiresAt: NOW + 60_000,
        revoked: false,
        secretHash: hashSecret(secret),
        codes: [],
        items: [],
        ...extra,
    };
}

describe('getShareStatus', () => {
    it('is active before expiry, expired at and after it', () => {
        assert.equal(getShareStatus({ revoked: false, expiresAt: NOW + 1 }, NOW), 'active');
        assert.equal(getShareStatus({ revoked: false, expiresAt: NOW }, NOW), 'expired');
        assert.equal(getShareStatus({ revoked: false, expiresAt: NOW - 1 }, NOW), 'expired');
    });

    it('is revoked even when it has not expired', () => {
        assert.equal(getShareStatus({ revoked: true, expiresAt: NOW + 1 }, NOW), 'revoked');
        assert.equal(getShareStatus({ revoked: true, expiresAt: NOW - 1 }, NOW), 'revoked');
    });
});

describe('parseToken', () => {
    it('splits id and secret', () => {
        const secret = createSecret();
        assert.deepEqual(parseToken(buildToken('anna', secret)), { shareId: 'anna', secret });
    });

    it('rejects anything that is not a token', () => {
        for (const bad of [
            undefined,
            null,
            5,
            '',
            'anna',
            '.abc',
            'anna.',
            'anna.short',
            `a b.${'x'.repeat(40)}`,
            `anna.${'x'.repeat(300)}`,
        ]) {
            assert.equal(parseToken(bad), null, String(bad));
        }
    });
});

describe('authenticate', () => {
    const secret = createSecret();

    it('finds the share for a right token', () => {
        const share = makeShare(secret);
        assert.equal(authenticate([share], buildToken('anna', secret), NOW), share);
    });

    it('rejects a wrong secret, an unknown share and a bad token', () => {
        const shares = [makeShare(secret)];
        assert.equal(authenticate(shares, buildToken('anna', createSecret()), NOW), null);
        assert.equal(authenticate(shares, buildToken('bob', secret), NOW), null);
        assert.equal(authenticate(shares, 'nonsense', NOW), null);
        assert.equal(authenticate([], buildToken('anna', secret), NOW), null);
    });

    it('does not take the secret of another share', () => {
        const other = createSecret();
        const shares = [makeShare(secret), makeShare(other, { id: 'bob' })];
        assert.equal(authenticate(shares, buildToken('bob', secret), NOW), null);
    });

    it('rejects an expired and a revoked share', () => {
        assert.equal(authenticate([makeShare(secret, { expiresAt: NOW })], buildToken('anna', secret), NOW), null);
        assert.equal(authenticate([makeShare(secret, { revoked: true })], buildToken('anna', secret), NOW), null);
    });
});

describe('normalizeShares', () => {
    const valid = (): Record<string, unknown> => ({ ...makeShare(createSecret()) });

    it('accepts nothing and an empty list', () => {
        assert.deepEqual(normalizeShares(undefined), { shares: [], errors: [] });
        assert.deepEqual(normalizeShares([]), { shares: [], errors: [] });
    });

    it('rejects a config that is not a list', () => {
        assert.equal(normalizeShares({}).shares.length, 0);
        assert.equal(normalizeShares('x').errors.length, 1);
    });

    it('keeps a valid share', () => {
        const share = valid();
        const result = normalizeShares([share]);
        assert.deepEqual(result.errors, []);
        assert.equal(result.shares[0].id, 'anna');
    });

    it('drops shares that are not valid and says why', () => {
        const broken = [
            null,
            { ...valid(), id: 'a.b' },
            { ...valid(), id: '' },
            { ...valid(), secretHash: 'abc' },
            { ...valid(), expiresAt: '2030' },
            { ...valid(), expiresAt: NaN },
            { ...valid(), revoked: 'no' },
        ];
        const result = normalizeShares(broken);
        assert.equal(result.shares.length, 0);
        assert.equal(result.errors.length, broken.length);
    });

    it('drops the second share with the same id', () => {
        const result = normalizeShares([valid(), valid()]);
        assert.equal(result.shares.length, 1);
        assert.equal(result.errors.length, 1);
    });

    it('drops items with unreadable limits instead of widening them', () => {
        const share = {
            ...valid(),
            items: [
                { id: 'a.b', mode: 'write', min: 19, max: 23 },
                { id: 'c.d', mode: 'write', min: 'cold' },
                { id: 'e.f', mode: 'delete' },
                { id: 'g.h', mode: 'write', pinHash: 42 },
                { id: 'i.j', mode: 'read' },
            ],
        };
        const result = normalizeShares([share]);
        assert.deepEqual(
            result.shares[0].items.map(i => i.id),
            ['a.b', 'i.j'],
        );
        assert.equal(result.errors.length, 3);
    });

    it('drops a whole share when a login code is broken, so it does not get easier to open', () => {
        const share = { ...valid(), codes: [{ id: '1', name: 'Anna', hash: 'h' }, { id: '2' }] };
        const result = normalizeShares([share]);
        assert.equal(result.shares.length, 0);
        assert.equal(result.errors.length, 1);
    });

    it('treats a missing revoked flag as not revoked', () => {
        const { revoked: _revoked, ...share } = valid();
        assert.equal(normalizeShares([share]).shares[0].revoked, false);
    });
});
