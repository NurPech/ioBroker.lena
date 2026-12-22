import assert from 'node:assert/strict';
import type { ObjectInfo } from './backend';
import { ShareService, type ShareStore } from './share-service';
import { normalizeShares } from './shares';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

type Answer = Record<string, any>;

class MemoryStore implements ShareStore {
    /** The raw content of `native.shares`, like the database holds it */
    public raw: unknown = [];
    public saves = 0;
    public readDelayMs = 0;
    public readonly objects: Record<string, ObjectInfo> = {
        'a.thermo': { type: 'state', common: { type: 'number' }, native: {} },
        'a.alarm': { type: 'state', common: { custom: { 'lena.0': { neverShare: true } } }, native: {} },
        'a.lock': { type: 'state', common: { custom: { 'lena.0': { requirePin: true } } }, native: {} },
    };

    public async read(): Promise<ReturnType<typeof normalizeShares>> {
        // Hands out a copy, like a database does. The delay lets other messages in between.
        const copy: unknown = JSON.parse(JSON.stringify(this.raw));
        if (this.readDelayMs) {
            await new Promise(resolve => setTimeout(resolve, this.readDelayMs));
        }
        return normalizeShares(copy);
    }
    public save(shares: unknown[]): Promise<void> {
        this.saves++;
        this.raw = JSON.parse(JSON.stringify(shares));
        return Promise.resolve();
    }
    public getObject(id: string): Promise<ObjectInfo | null> {
        return Promise.resolve(this.objects[id] ?? null);
    }
    public log: Awaited<ReturnType<ShareStore['getLog']>> = [];
    public readonly removedLogs: string[] = [];
    public getLog(): ReturnType<ShareStore['getLog']> {
        return Promise.resolve(this.log);
    }
    public removeLog(shareId: string): Promise<void> {
        this.removedLogs.push(shareId);
        return Promise.resolve();
    }
}

describe('ShareService', () => {
    let store: MemoryStore;
    let service: ShareService;
    const ask = (command: string, message: unknown = {}): Promise<Answer> => service.handle(command, message);

    beforeEach(() => {
        store = new MemoryStore();
        service = new ShareService(store, 'lena.0', () => NOW);
    });

    it('answers the log with the names of the shares, and forgets it with the share', async () => {
        const created = await ask('createShare', { name: 'a', expiresAt: NOW + HOUR, items: [] });
        const id = created.share.id as string;
        store.log = [
            { event: 'set', shareId: id, ip: 'x', ts: 2 },
            { event: 'bad-link', ip: 'y', count: 1, ts: 1 },
        ];
        assert.deepEqual(
            (await ask('getLog')).entries.map((e: Answer) => e.share),
            ['a', undefined],
        );
        assert.equal((await ask('getLog', { id })).entries.length, 1);
        await ask('deleteShare', { id });
        assert.deepEqual(store.removedLogs, [id]);
    });

    it('answers help with the commands, and refuses unknown commands', async () => {
        const help = await ask('help');
        assert.match(help.help, /ioBroker\.lena/);
        assert.ok(
            help.commands.some((c: { command: string; write: boolean }) => c.command === 'createShare' && c.write),
        );
        for (const c of help.commands as { command: string }[]) {
            if (c.command !== 'help') {
                assert.match(help.help, new RegExp(`- ${c.command} `), c.command);
            }
        }
        assert.match((await ask('nonsense')).error, /Unknown command: nonsense/);
    });

    it('treats a message that is not an object as an empty one', async () => {
        for (const bad of [undefined, null, 'text', 5, []]) {
            assert.match(((await service.handle('createShare', bad)) as Answer).error, /name/);
        }
    });

    it('creates a share, lists it without secrets and stores only hashes', async () => {
        const created = await ask('createShare', {
            name: 'Guests',
            expiresAt: NOW + HOUR,
            items: [
                { id: 'a.thermo', mode: 'write', min: 19, max: 23 },
                { id: 'a.lock', mode: 'write', pin: '4711' },
            ],
            codes: [{ name: 'Anna', code: 'anna-code' }],
        });
        assert.equal(created.ok, true, JSON.stringify(created));
        assert.match(created.token, /^guests-[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{43}$/);
        const listed = await ask('listShares');
        assert.equal(listed.shares.length, 1);
        assert.deepEqual(listed.problems, []);
        const text = JSON.stringify(listed) + JSON.stringify(created.share);
        assert.equal(/4711|anna-code|hash/i.test(text), false);
        assert.equal(JSON.stringify(store.raw).includes(created.token.split('.')[1]), false);
        assert.equal(listed.shares[0].items[1].pin, true);
    });

    it('refuses states that must not be shared, need a PIN or do not exist, and saves nothing', async () => {
        const result = await ask('createShare', {
            name: 'Bad',
            expiresAt: NOW + HOUR,
            items: [
                { id: 'a.alarm', mode: 'read' },
                { id: 'a.lock', mode: 'write' },
                { id: 'a.missing', mode: 'read' },
            ],
        });
        assert.match(result.error, /never be shared/);
        assert.match(result.error, /needs an action PIN/);
        assert.match(result.error, /not a state that exists/);
        assert.equal(store.saves, 0);
    });

    it('updates, revokes, rotates and deletes', async () => {
        const created = await ask('createShare', {
            name: 'Guests',
            expiresAt: NOW + HOUR,
            items: [{ id: 'a.thermo', mode: 'read' }],
        });
        const id = created.share.id;

        assert.equal((await ask('updateShare', { id, name: 'Family' })).share.name, 'Family');
        assert.equal((await ask('updateShare', { id, revoked: true })).share.status, 'revoked');
        const rotated = await ask('rotateSecret', { id });
        assert.notEqual(rotated.token, created.token);
        assert.ok(rotated.token.startsWith(`${id}.`));

        assert.match((await ask('updateShare', { id: 'nope', name: 'x' })).error, /does not exist/);
        assert.match((await ask('rotateSecret', { id: 'nope' })).error, /does not exist/);
        assert.match((await ask('deleteShare', { id: 'nope' })).error, /does not exist/);
        assert.match((await ask('deleteShare', {})).error, /does not exist/);

        assert.deepEqual(await ask('deleteShare', { id }), { ok: true });
        assert.deepEqual((await ask('listShares')).shares, []);
        assert.deepEqual(store.raw, []);
    });

    it('checks the items only when they change', async () => {
        const created = await ask('createShare', {
            name: 'Guests',
            expiresAt: NOW + HOUR,
            items: [{ id: 'a.thermo', mode: 'read' }],
        });
        // the state became "never share" later: renaming the share still works, new items are checked
        store.objects['a.thermo'] = store.objects['a.alarm'];
        assert.equal((await ask('updateShare', { id: created.share.id, name: 'Renamed' })).ok, true);
        const items = await ask('updateShare', { id: created.share.id, items: [{ id: 'a.thermo', mode: 'read' }] });
        assert.match(items.error, /never be shared/);
    });

    it('does not lose shares when many messages arrive at once', async () => {
        store.readDelayMs = 5;
        const results = await Promise.all(
            ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map(name =>
                ask('createShare', { name, expiresAt: NOW + HOUR, items: [{ id: 'a.thermo', mode: 'read' }] }),
            ),
        );
        assert.ok(
            results.every(r => r.ok === true),
            JSON.stringify(results),
        );
        assert.equal((await ask('listShares')).shares.length, 6);
        assert.equal(new Set(results.map(r => r.share.id)).size, 6);
    });

    it('keeps working after a change failed', async () => {
        const original = store.save.bind(store);
        store.save = (): Promise<void> => Promise.reject(new Error('disk full'));
        await assert.rejects(ask('createShare', { name: 'A', expiresAt: NOW + HOUR, items: [] }), /disk full/);
        store.save = original;
        assert.equal((await ask('createShare', { name: 'B', expiresAt: NOW + HOUR, items: [] })).ok, true);
    });

    it('refuses to change anything while stored shares have errors, so nothing is deleted', async () => {
        const created = await ask('createShare', { name: 'Good', expiresAt: NOW + HOUR, items: [] });
        const stored = store.raw as Record<string, unknown>[];
        store.raw = [...stored, { id: 'broken', secretHash: 'not-a-hash' }];
        const savesBefore = store.saves;
        for (const [command, message] of [
            ['createShare', { name: 'New', expiresAt: NOW + HOUR, items: [] }],
            ['updateShare', { id: created.share.id, name: 'x' }],
            ['rotateSecret', { id: created.share.id }],
            ['deleteShare', { id: created.share.id }],
        ] as const) {
            assert.match((await ask(command, message)).error, /stored shares have errors/, command);
        }
        assert.equal(store.saves, savesBefore);
        const listed = await ask('listShares');
        assert.equal(listed.shares.length, 1);
        assert.equal(listed.problems.length, 1);
    });

    it('reports where states are used, also when stored shares have errors', async () => {
        await ask('createShare', { name: 'Guests', expiresAt: NOW + HOUR, items: [{ id: 'a.thermo', mode: 'write' }] });
        const usages = await ask('getStateUsages', { ids: ['a.thermo', 'other'], lang: 'de' });
        assert.deepEqual(
            usages.usages.map((u: { id: string }) => u.id),
            ['a.thermo'],
        );
        assert.match(usages.usages[0].where[0], /^Freigabe/);
        assert.equal((await ask('getStateUsages', { ids: 'not a list' })).usages.length, 1);
    });
});
