import assert from 'node:assert/strict';
import type { ObjectInfo } from './backend';
import { verifyCode, verifySecret } from './secrets';
import {
    checkItems,
    createShare,
    deleteShare,
    parseCodes,
    parseItems,
    rotateSecret,
    summarize,
    updateShare,
    usagesOf,
} from './share-admin';
import { authenticate, parseToken } from './shares';
import type { Share } from './types';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

async function made(extra: Record<string, unknown> = {}): Promise<{ shares: Share[]; share: Share; token: string }> {
    const result = await createShare(
        [],
        {
            name: 'Guests in July',
            expiresAt: NOW + HOUR,
            items: [{ id: 'a.b', mode: 'write', min: 19, max: 23 }],
            ...extra,
        },
        NOW,
    );
    assert.ok(!('error' in result), 'error' in result ? result.error : '');
    return result;
}

describe('createShare', () => {
    it('creates a share and a token that opens it', async () => {
        const { shares, share, token } = await made();
        assert.equal(shares.length, 1);
        assert.match(share.id, /^guests-in-july-[A-Za-z0-9_-]{6}$/);
        assert.equal(share.revoked, false);
        assert.equal(share.createdAt, NOW);
        assert.equal(authenticate(shares, token, NOW + 1), share);
        const parsed = parseToken(token);
        assert.ok(parsed);
        assert.equal(verifySecret(parsed.secret, share.secretHash), true);
        assert.equal(JSON.stringify(share).includes(parsed.secret), false);
    });

    it('does not make two shares with the same id', async () => {
        const first = await made();
        const second = await createShare(
            first.shares,
            { name: 'Guests in July', expiresAt: NOW + HOUR, items: [] },
            NOW,
        );
        assert.ok(!('error' in second));
        assert.notEqual(second.share.id, first.share.id);
    });

    it('makes an id even from a name without usable characters', async () => {
        const result = await createShare([], { name: 'Дом 🏠', expiresAt: NOW + HOUR, items: [] }, NOW);
        assert.ok(!('error' in result));
        assert.match(result.share.id, /^share-/);
    });

    it('rejects a bad name, a bad expiry and an expiry in the past', async () => {
        for (const bad of [
            { name: '' },
            { name: '   ' },
            { name: 5 },
            { name: 'x'.repeat(101) },
            { expiresAt: 'tomorrow' },
            { expiresAt: NaN },
            { expiresAt: NOW },
            { expiresAt: NOW - 1 },
        ]) {
            const result = await createShare([], { name: 'Anna', expiresAt: NOW + HOUR, items: [], ...bad }, NOW);
            assert.ok('error' in result, JSON.stringify(bad));
        }
    });

    it('hashes PINs and login codes and never keeps them', async () => {
        const { share } = await made({
            items: [{ id: 'lock.state', mode: 'write', pin: '4711' }],
            codes: [{ name: 'Anna', code: 'anna-code' }],
        });
        assert.equal(await verifyCode('4711', share.items[0].pinHash ?? ''), true);
        assert.equal(await verifyCode('anna-code', share.codes[0].hash), true);
        const text = JSON.stringify(share);
        assert.equal(text.includes('4711') || text.includes('anna-code'), false);
    });
});

describe('parseItems', () => {
    it('rejects what is not a list of valid items', async () => {
        const bad: unknown[] = [
            'x',
            {},
            [null],
            [{ mode: 'read' }],
            [{ id: '', mode: 'read' }],
            [{ id: 'a.b', mode: 'delete' }],
            [
                { id: 'a.b', mode: 'read' },
                { id: 'a.b', mode: 'write' },
            ],
            [{ id: 'a.b', mode: 'write', min: 'cold' }],
            [{ id: 'a.b', mode: 'write', max: Infinity }],
            [{ id: 'a.b', mode: 'write', min: 25, max: 20 }],
            [{ id: 'a.b', mode: 'write', pin: '123' }],
            [{ id: 'a.b', mode: 'write', pin: 1234 }],
            Array.from({ length: 201 }, (_, i) => ({ id: `s.${i}`, mode: 'read' })),
        ];
        for (const input of bad) {
            assert.ok('error' in (await parseItems(input)), JSON.stringify(input).substring(0, 80));
        }
    });

    it('treats empty limits as not set', async () => {
        const items = await parseItems([{ id: 'a.b', mode: 'write', min: '', max: null }]);
        assert.deepEqual(items, [{ id: 'a.b', mode: 'write' }]);
    });

    it('keeps the PIN of an item unless told otherwise', async () => {
        const first = await parseItems([{ id: 'a.b', mode: 'write', pin: '4711' }]);
        assert.ok(!('error' in first));
        const kept = await parseItems([{ id: 'a.b', mode: 'write' }], first);
        assert.ok(!('error' in kept));
        assert.equal(kept[0].pinHash, first[0].pinHash);
        const removed = await parseItems([{ id: 'a.b', mode: 'write', pin: null }], first);
        assert.ok(!('error' in removed));
        assert.equal(removed[0].pinHash, undefined);
        const changed = await parseItems([{ id: 'a.b', mode: 'write', pin: '9999' }], first);
        assert.ok(!('error' in changed));
        assert.notEqual(changed[0].pinHash, first[0].pinHash);
        assert.equal(await verifyCode('9999', changed[0].pinHash ?? ''), true);
    });

    it('drops the PIN of an item that is changed to read only', async () => {
        const first = await parseItems([{ id: 'a.b', mode: 'write', pin: '4711' }]);
        assert.ok(!('error' in first));
        const readOnly = await parseItems([{ id: 'a.b', mode: 'read' }], first);
        assert.ok(!('error' in readOnly));
        assert.equal(readOnly[0].pinHash, undefined);
        const again = await parseItems([{ id: 'a.b', mode: 'write' }], readOnly);
        assert.ok(!('error' in again));
        assert.equal(again[0].pinHash, undefined);
    });
});

describe('parseCodes', () => {
    it('adds, renames, keeps, replaces and removes', async () => {
        const first = await parseCodes([
            { name: 'Anna', code: 'anna-code' },
            { name: 'Bob', code: 'bob-code' },
        ]);
        assert.ok(!('error' in first));
        const [anna, bob] = first;
        const next = await parseCodes(
            [
                { id: anna.id, name: 'Anna K.' },
                { id: bob.id, name: 'Bob', code: 'new-bob-code' },
                { name: 'Cleo', code: 'cleo-code' },
            ],
            first,
        );
        assert.ok(!('error' in next));
        assert.equal(next[0].name, 'Anna K.');
        assert.equal(next[0].hash, anna.hash);
        assert.equal(await verifyCode('new-bob-code', next[1].hash), true);
        assert.equal(next[2].name, 'Cleo');
        const removed = await parseCodes([{ id: anna.id, name: 'Anna' }], first);
        assert.ok(!('error' in removed));
        assert.equal(removed.length, 1);
    });

    it('rejects codes that are not valid', async () => {
        const existing = await parseCodes([{ name: 'Anna', code: 'anna-code' }]);
        assert.ok(!('error' in existing));
        for (const bad of [
            [{ name: 'Anna' }],
            [{ name: 'Anna', code: '123' }],
            [{ code: 'abcdef' }],
            [{ id: 'nope', name: 'x' }],
            [
                { id: existing[0].id, name: 'a' },
                { id: existing[0].id, name: 'b' },
            ],
            'x',
        ]) {
            assert.ok('error' in (await parseCodes(bad, existing)), JSON.stringify(bad));
        }
    });
});

describe('updateShare', () => {
    it('changes only what is given', async () => {
        const { shares, share } = await made();
        const result = await updateShare(shares, share.id, { name: 'Guests in August' });
        assert.ok(!('error' in result));
        assert.equal(result.share.name, 'Guests in August');
        assert.deepEqual(result.share.items, share.items);
        assert.equal(result.share.secretHash, share.secretHash);
        assert.equal(result.shares.length, 1);
    });

    it('revokes and brings a share back', async () => {
        const { shares, share, token } = await made();
        const revoked = await updateShare(shares, share.id, { revoked: true });
        assert.ok(!('error' in revoked));
        assert.equal(authenticate(revoked.shares, token, NOW + 1), null);
        const back = await updateShare(revoked.shares, share.id, { revoked: false });
        assert.ok(!('error' in back));
        assert.equal(authenticate(back.shares, token, NOW + 1)?.id, share.id);
    });

    it('rejects unknown shares and bad values, and changes nothing', async () => {
        const { shares, share } = await made();
        assert.ok('error' in (await updateShare(shares, 'nope', { name: 'x' })));
        for (const bad of [
            { name: '' },
            { expiresAt: 'x' },
            { revoked: 'yes' },
            { items: 'x' },
            { codes: [{ name: 'a' }] },
        ]) {
            assert.ok('error' in (await updateShare(shares, share.id, bad)), JSON.stringify(bad));
        }
        assert.equal(shares[0], share);
    });
});

describe('rotateSecret and deleteShare', () => {
    it('ends the old link when the secret is rotated', async () => {
        const { shares, share, token } = await made();
        const rotated = rotateSecret(shares, share.id);
        assert.ok(!('error' in rotated));
        assert.notEqual(rotated.token, token);
        assert.equal(authenticate(rotated.shares, token, NOW + 1), null);
        assert.equal(authenticate(rotated.shares, rotated.token, NOW + 1)?.id, share.id);
        assert.ok('error' in rotateSecret(shares, 'nope'));
    });

    it('deletes a share', async () => {
        const { shares, share } = await made();
        const result = deleteShare(shares, share.id);
        assert.ok(!('error' in result));
        assert.deepEqual(result.shares, []);
        assert.ok('error' in deleteShare(shares, 'nope'));
    });
});

describe('summarize', () => {
    it('shows no hashes, only whether a PIN is set', async () => {
        const { share } = await made({
            items: [
                { id: 'a.b', mode: 'write', pin: '4711', min: 1 },
                { id: 'c.d', mode: 'read' },
            ],
            codes: [{ name: 'Anna', code: 'anna-code' }],
        });
        const summary = summarize(share, NOW + 1);
        assert.equal(summary.status, 'active');
        assert.deepEqual(summary.items, [
            { id: 'a.b', mode: 'write', min: 1, pin: true },
            { id: 'c.d', mode: 'read', pin: false },
        ]);
        assert.deepEqual(summary.codes, [{ id: share.codes[0].id, name: 'Anna' }]);
        assert.equal(/hash|scrypt/i.test(JSON.stringify(summary)), false);
        assert.equal(summarize(share, NOW + 2 * HOUR).status, 'expired');
        assert.equal(summarize({ ...share, revoked: true }, NOW).status, 'revoked');
    });
});

describe('checkItems', () => {
    const objects: Record<string, ObjectInfo> = {
        'ok.state': { type: 'state', common: {}, native: {} },
        'secret.state': { type: 'state', common: { custom: { 'luna.0': { neverShare: true } } }, native: {} },
        'lock.state': { type: 'state', common: { custom: { 'luna.0': { requirePin: true } } }, native: {} },
        'a.channel': { type: 'channel', common: {}, native: {} },
    };
    const get = (id: string): Promise<ObjectInfo | null> => Promise.resolve(objects[id] ?? null);

    it('accepts states that may be shared', async () => {
        const items = [
            { id: 'ok.state', mode: 'write' as const },
            { id: 'lock.state', mode: 'write' as const, pinHash: 'h' },
            { id: 'lock.state2', mode: 'read' as const },
        ];
        objects['lock.state2'] = objects['lock.state'];
        assert.deepEqual(await checkItems(items, 'luna.0', get), []);
    });

    it('names every state that is a problem', async () => {
        const problems = await checkItems(
            [
                { id: 'missing.state', mode: 'read' },
                { id: 'a.channel', mode: 'read' },
                { id: 'secret.state', mode: 'read' },
                { id: 'lock.state', mode: 'write' },
            ],
            'luna.0',
            get,
        );
        assert.equal(problems.length, 4);
        assert.match(problems[2], /never be shared/);
        assert.match(problems[3], /needs an action PIN/);
    });

    it('does not ask for a PIN on a state that is only read', async () => {
        assert.deepEqual(await checkItems([{ id: 'lock.state', mode: 'read' }], 'luna.0', get), []);
    });
});

describe('usagesOf', () => {
    it('lists the states of all shares and honours ids and language', async () => {
        const { share } = await made({
            items: [
                { id: 'a.b', mode: 'write' },
                { id: 'c.d', mode: 'read' },
            ],
        });
        const all = usagesOf([share], {}, 'luna.0', NOW + 1);
        assert.deepEqual(
            all.usages.map(u => [u.id, u.access, u.active]),
            [
                ['a.b', ['read', 'write'], true],
                ['c.d', ['read'], true],
            ],
        );
        assert.deepEqual(all.usages[0].where, ['Share "Guests in July"']);
        assert.deepEqual(
            usagesOf([share], { ids: ['c.d'] }, 'luna.0', NOW + 1).usages.map(u => u.id),
            ['c.d'],
        );
        assert.deepEqual(usagesOf([share], { lang: 'de' }, 'luna.0', NOW + 1).usages[0].where, [
            'Freigabe "Guests in July"',
        ]);
        assert.equal(usagesOf([share], {}, 'luna.0', NOW + 2 * HOUR).usages[0].active, false);
    });
});
