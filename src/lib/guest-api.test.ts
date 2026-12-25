import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Backend, ObjectInfo, StateValue } from './backend';
import { GuestApi, itemKey } from './guest-api';
import { createSecret, hashCode, hashSecret } from './secrets';
import { buildToken } from './shares';
import type { Share, ShareItem } from './types';

const THERMO = 'hm-rpc.0.thermo.SET_TEMPERATURE';
const LAMP = 'hm-rpc.0.lamp.STATE';
const LOCK = 'hm-rpc.0.lock.STATE';
const SECRET_STATE = 'hm-rpc.0.alarm.CODE';
const BROKEN = 'hm-rpc.0.broken.STATE';

class FakeBackend implements Backend {
    public readonly objects = new Map<string, ObjectInfo>();
    public readonly states = new Map<string, StateValue>();
    public readonly sets: { id: string; val: unknown }[] = [];
    public readonly subscribed = new Set<string>();
    public readonly log: ioBroker.Logger = {
        level: 'debug',
        silly: () => {},
        debug: () => {},
        info: () => {},
        warn: () => {},
        error: () => {},
    };

    public getObject(id: string): Promise<ObjectInfo | null> {
        return Promise.resolve(this.objects.get(id) ?? null);
    }
    public getState(id: string): Promise<StateValue | null> {
        return Promise.resolve(this.states.get(id) ?? null);
    }
    public setState(id: string, val: boolean | number | string): Promise<void> {
        this.sets.push({ id, val });
        return Promise.resolve();
    }
    public readonly reports: { command: string; message: any }[] = [];
    public report(_instance: string, command: string, message: object): void {
        this.reports.push({ command, message });
    }
    public subscribe(id: string): Promise<void> {
        this.subscribed.add(id);
        return Promise.resolve();
    }
    public unsubscribe(id: string): Promise<void> {
        this.subscribed.delete(id);
        return Promise.resolve();
    }
    public subscribeObject(): Promise<void> {
        return Promise.resolve();
    }
    public setTimeout(callback: () => void, ms: number): unknown {
        return setTimeout(callback, ms);
    }
    public clearTimeout(timer: unknown): void {
        clearTimeout(timer as NodeJS.Timeout | undefined);
    }
    public setInterval(callback: () => void, ms: number): unknown {
        return setInterval(callback, ms);
    }
    public clearInterval(timer: unknown): void {
        clearInterval(timer as NodeJS.Timeout | undefined);
    }
}

function stateObject(common: Record<string, unknown>): ObjectInfo {
    return { type: 'state', common: { read: true, write: true, ...common }, native: {} };
}

describe('GuestApi', () => {
    let backend: FakeBackend;
    let api: GuestApi;
    let server: Server;
    let base: string;
    let secret: string;
    let token: string;
    let pinHash: string;

    function makeShare(extra: Partial<Share> = {}): Share {
        const items: ShareItem[] = [
            { id: THERMO, mode: 'write', min: 19, max: 23 },
            { id: LAMP, mode: 'write' },
            { id: LOCK, mode: 'write', pinHash },
            { id: SECRET_STATE, mode: 'read' },
            { id: BROKEN, mode: 'write' },
        ];
        return {
            id: 'anna',
            name: 'Anna',
            createdAt: Date.now(),
            expiresAt: Date.now() + 3_600_000,
            revoked: false,
            secretHash: hashSecret(secret),
            codes: [],
            items,
            ...extra,
        };
    }

    async function call(
        method: string,
        path: string,
        options: { token?: string | null; session?: string; body?: unknown; raw?: string; contentType?: string } = {},
    ): Promise<{ status: number; body: any; headers: Headers }> {
        const headers: Record<string, string> = {};
        const useToken = options.token === undefined ? token : options.token;
        if (useToken) {
            headers.Authorization = `Bearer ${useToken}`;
        }
        if (options.session) {
            headers['X-Lena-Session'] = options.session;
        }
        let body: string | undefined;
        if (options.raw !== undefined) {
            body = options.raw;
            headers['Content-Type'] = options.contentType ?? 'application/json';
        } else if (options.body !== undefined) {
            body = JSON.stringify(options.body);
            headers['Content-Type'] = 'application/json';
        }
        const res = await fetch(`${base}${path}`, { method, headers, body });
        const text = await res.text();
        let parsed: unknown = text;
        try {
            parsed = JSON.parse(text);
        } catch {
            // not JSON
        }
        return { status: res.status, body: parsed, headers: res.headers };
    }

    beforeEach(async () => {
        secret = createSecret();
        token = buildToken('anna', secret);
        pinHash = await hashCode('4711');
        backend = new FakeBackend();
        backend.objects.set(
            THERMO,
            stateObject({
                type: 'number',
                name: { en: 'Thermostat', de: 'Thermostat' },
                unit: '°C',
                min: 5,
                max: 30,
                custom: { 'lena.0': { min: 16, max: 26 } },
            }),
        );
        backend.objects.set(LAMP, stateObject({ type: 'boolean', name: 'Lamp', role: 'switch' }));
        backend.objects.set(
            LOCK,
            stateObject({ type: 'boolean', name: 'Front door', custom: { 'lena.0': { requirePin: true } } }),
        );
        backend.objects.set(
            SECRET_STATE,
            stateObject({ type: 'string', name: 'Alarm code', custom: { 'lena.0': { neverShare: true } } }),
        );
        backend.objects.set(
            BROKEN,
            stateObject({ type: 'boolean', name: 'Broken', custom: { 'lena.0': { min: 'abc' } } }),
        );
        backend.states.set(THERMO, { val: 21, ts: 1000, ack: true });
        backend.states.set(LAMP, { val: false, ts: 2000, ack: true });
        backend.states.set(LOCK, { val: true, ts: 3000, ack: true });
        backend.states.set(SECRET_STATE, { val: 'topsecret', ts: 4000, ack: true });
        api = new GuestApi({ backend, namespace: 'lena.0', language: 'en' });
        api.setShares([makeShare()]);
        server = createServer((req, res) => {
            // what web does for all paths
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Credentials', 'true');
            void api.handle(req, res, () => {
                res.statusCode = 404;
                res.end('next');
            });
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterEach(async () => {
        api.unload();
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
    });

    describe('the guest page', () => {
        it('serves the page with strict headers', async () => {
            const res = await call('GET', '/lena/', { token: null });
            assert.equal(res.status, 200);
            assert.match(String(res.body), /LENA/);
            assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
            assert.equal(res.headers.get('cache-control'), 'no-store');
            assert.equal(res.headers.get('x-frame-options'), 'DENY');
            assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
            assert.doesNotMatch(res.headers.get('content-security-policy') ?? '', /unsafe-inline/);
        });

        it('does not let other sites read the answers, whatever web allows', async () => {
            for (const path of ['/lena/', '/lena/api/view', '/lena/api/nothing']) {
                const res = await call('GET', path);
                assert.equal(res.headers.get('access-control-allow-origin'), null, path);
                assert.equal(res.headers.get('access-control-allow-credentials'), null, path);
            }
        });

        it('serves the script and the style, and nothing else from the folder', async () => {
            assert.equal((await call('GET', '/lena/app.js', { token: null })).status, 200);
            assert.equal((await call('GET', '/lena/style.css', { token: null })).status, 200);
            assert.equal((await call('GET', '/lena/package.json', { token: null })).body, 'next');
            assert.equal((await call('GET', '/lena/../package.json', { token: null })).body, 'next');
            assert.equal((await call('GET', '/lena/%2e%2e/package.json', { token: null })).body, 'next');
        });

        it('redirects /lena to /lena/ and leaves other paths to web', async () => {
            const res = await fetch(`${base}/lena`, { redirect: 'manual' });
            assert.equal(res.status, 302);
            assert.equal(res.headers.get('location'), 'lena/');
            assert.equal((await call('GET', '/admin/', { token: null })).body, 'next');
            assert.equal((await call('GET', '/lenatic', { token: null })).body, 'next');
        });
    });

    describe('authentication', () => {
        it('answers a missing, wrong and unknown token the same way', async () => {
            const answers = [
                await call('GET', '/lena/api/view', { token: null }),
                await call('GET', '/lena/api/view', { token: buildToken('anna', createSecret()) }),
                await call('GET', '/lena/api/view', { token: buildToken('bob', secret) }),
                await call('GET', '/lena/api/view', { token: 'rubbish' }),
            ];
            for (const answer of answers) {
                assert.equal(answer.status, 401);
                assert.deepEqual(answer.body, { error: 'unauthorized' });
            }
        });

        it('rejects a revoked and an expired share like an unknown one', async () => {
            api.setShares([makeShare({ revoked: true })]);
            assert.deepEqual((await call('GET', '/lena/api/view')).body, { error: 'unauthorized' });
            api.setShares([makeShare({ expiresAt: Date.now() - 1 })]);
            assert.deepEqual((await call('GET', '/lena/api/view')).body, { error: 'unauthorized' });
        });

        it('blocks an address after too many wrong tokens', async () => {
            for (let i = 0; i < 30; i++) {
                await call('GET', '/lena/api/view', { token: buildToken('anna', createSecret()) });
            }
            const blocked = await call('GET', '/lena/api/view');
            assert.equal(blocked.status, 429);
            assert.ok(Number(blocked.headers.get('retry-after')) > 0);
        });

        it('blocks only the guest behind a trusted proxy, not everybody behind it', async () => {
            api.unload();
            api = new GuestApi({ backend, namespace: 'lena.0', trustedProxies: '127.0.0.1' });
            api.setShares([makeShare()]);
            const view = async (ip: string, token: string): Promise<number> => {
                const res = await fetch(`${base}/lena/api/view`, {
                    headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': ip },
                });
                await res.text();
                return res.status;
            };
            for (let i = 0; i < 30; i++) {
                await view('198.51.100.1', buildToken('anna', createSecret()));
            }
            assert.equal(await view('198.51.100.1', buildToken('anna', secret)), 429);
            assert.equal(await view('198.51.100.2', buildToken('anna', secret)), 200);
        });

        it('reports switching with a censored address, and wrong links only as a number', async () => {
            await call('GET', '/lena/api/view', { token: buildToken('anna', createSecret()) });
            await call('POST', '/lena/api/set', { body: { key: itemKey('anna', LAMP), value: true } });
            await call('POST', '/lena/api/set', { body: { key: itemKey('anna', LAMP), value: 'x' } });
            api.unload();
            assert.deepEqual(
                backend.reports.map(r => [r.command, r.message.event, r.message.stateId, r.message.value]),
                [
                    ['logEvent', 'set', LAMP, 'true'],
                    ['logEvent', 'refused', LAMP, '"x"'],
                    ['logBadLinks', undefined, undefined, undefined],
                ],
            );
            assert.match(backend.reports[0].message.ip, /^127\.0\.0\.0\/\d+$/);
            assert.equal(backend.reports[2].message.sources[0].count, 1);
        });

        it('only knows the documented endpoints and methods', async () => {
            assert.equal((await call('GET', '/lena/api/nothing')).status, 404);
            assert.equal((await call('GET', '/lena/api/constructor')).status, 404);
            assert.equal((await call('GET', '/lena/api/__proto__')).status, 404);
            assert.equal((await call('POST', '/lena/api/view', { body: {} })).status, 405);
            assert.equal((await call('GET', '/lena/api/set')).status, 405);
        });
    });

    describe('view', () => {
        it('shows what the guest may see and nothing else', async () => {
            const res = await call('GET', '/lena/api/view');
            assert.equal(res.status, 200);
            assert.equal(res.body.share.name, 'Anna');
            const names = res.body.items.map((i: { name: string }) => i.name);
            assert.deepEqual(names, ['Thermostat', 'Lamp', 'Front door']);
        });

        it('does not show states that must never be shared or whose limits are broken', async () => {
            const text = JSON.stringify((await call('GET', '/lena/api/view')).body);
            assert.doesNotMatch(text, /Alarm code|topsecret|Broken/);
        });

        it('does not tell the guest the IDs of the states', async () => {
            const text = JSON.stringify((await call('GET', '/lena/api/view')).body);
            for (const id of [THERMO, LAMP, LOCK, 'hm-rpc']) {
                assert.equal(text.includes(id), false, id);
            }
        });

        it('applies the limits of share and guardrails', async () => {
            const items = (await call('GET', '/lena/api/view')).body.items;
            const thermo = items.find((i: { name: string }) => i.name === 'Thermostat');
            assert.equal(thermo.min, 19);
            assert.equal(thermo.max, 23);
            assert.equal(thermo.value, 21);
            assert.equal(thermo.writable, true);
            assert.equal(thermo.pinRequired, false);
            const lock = items.find((i: { name: string }) => i.name === 'Front door');
            assert.equal(lock.pinRequired, true);
        });

        it('hides a lock that needs a PIN when the share has none', async () => {
            const share = makeShare();
            share.items = share.items.map(i => (i.id === LOCK ? { id: LOCK, mode: 'write' } : i));
            api.setShares([share]);
            const names = (await call('GET', '/lena/api/view')).body.items.map((i: { name: string }) => i.name);
            assert.equal(names.includes('Front door'), false);
        });

        it('skips objects that are not states', async () => {
            backend.objects.set(LAMP, { type: 'channel', common: {}, native: {} });
            const names = (await call('GET', '/lena/api/view')).body.items.map((i: { name: string }) => i.name);
            assert.equal(names.includes('Lamp'), false);
        });
    });

    describe('set', () => {
        const key = (id: string): string => itemKey('anna', id);

        it('writes a value inside the limits as a command', async () => {
            const res = await call('POST', '/lena/api/set', { body: { key: key(THERMO), value: 22 } });
            assert.equal(res.status, 200);
            assert.deepEqual(backend.sets, [{ id: THERMO, val: 22 }]);
        });

        it('rejects values outside the limits and of the wrong type', async () => {
            for (const value of [18.9, 23.1, 30, '22', null, true, NaN]) {
                const res = await call('POST', '/lena/api/set', { body: { key: key(THERMO), value } });
                assert.equal(res.status, 400, String(value));
            }
            assert.deepEqual(backend.sets, []);
        });

        it('writes a boolean', async () => {
            assert.equal((await call('POST', '/lena/api/set', { body: { key: key(LAMP), value: true } })).status, 200);
            assert.equal(
                (await call('POST', '/lena/api/set', { body: { key: key(LAMP), value: 'true' } })).status,
                400,
            );
            assert.deepEqual(backend.sets, [{ id: LAMP, val: true }]);
        });

        it('does not write a state of a share that only reads', async () => {
            const share = makeShare();
            share.items = [{ id: LAMP, mode: 'read' }];
            api.setShares([share]);
            const res = await call('POST', '/lena/api/set', { body: { key: key(LAMP), value: true } });
            assert.equal(res.status, 403);
            assert.deepEqual(backend.sets, []);
        });

        it('treats hidden and unknown items as not found', async () => {
            for (const id of [SECRET_STATE, BROKEN, 'system.adapter.admin.0.alive']) {
                const res = await call('POST', '/lena/api/set', { body: { key: key(id), value: true } });
                assert.equal(res.status, 404, id);
            }
            assert.equal((await call('POST', '/lena/api/set', { body: { key: THERMO, value: 21 } })).status, 404);
            assert.deepEqual(backend.sets, []);
        });

        it('rejects a body that is too big, not JSON or of the wrong type', async () => {
            assert.equal(
                (
                    await call('POST', '/lena/api/set', {
                        raw: JSON.stringify({ key: key(LAMP), value: true, pad: 'x'.repeat(5000) }),
                    })
                ).status,
                400,
            );
            assert.equal((await call('POST', '/lena/api/set', { raw: '{nope' })).status, 400);
            assert.equal((await call('POST', '/lena/api/set', { raw: '[]' })).status, 400);
            assert.equal(
                (await call('POST', '/lena/api/set', { raw: 'key=1', contentType: 'text/plain' })).status,
                400,
            );
            assert.deepEqual(backend.sets, []);
        });

        it('asks for the PIN before it switches something that needs one', async () => {
            const missing = await call('POST', '/lena/api/set', { body: { key: key(LOCK), value: false } });
            assert.equal(missing.status, 403);
            assert.deepEqual(missing.body, { error: 'pin-required' });
            const wrong = await call('POST', '/lena/api/set', { body: { key: key(LOCK), value: false, pin: '0000' } });
            assert.deepEqual(wrong.body, { error: 'wrong-pin' });
            assert.deepEqual(backend.sets, []);
            const right = await call('POST', '/lena/api/set', { body: { key: key(LOCK), value: false, pin: '4711' } });
            assert.equal(right.status, 200);
            assert.deepEqual(backend.sets, [{ id: LOCK, val: false }]);
        });

        it('checks the value before the PIN, so a bad value never counts as a wrong PIN', async () => {
            const res = await call('POST', '/lena/api/set', { body: { key: key(LOCK), value: 'open', pin: '0000' } });
            assert.equal(res.status, 400);
        });

        it('blocks the PIN after too many wrong tries, even for the right PIN', async () => {
            for (let i = 0; i < 5; i++) {
                await call('POST', '/lena/api/set', { body: { key: key(LOCK), value: false, pin: '0000' } });
            }
            const res = await call('POST', '/lena/api/set', { body: { key: key(LOCK), value: false, pin: '4711' } });
            assert.equal(res.status, 429);
            assert.deepEqual(backend.sets, []);
        });

        it('asks for a PIN that the share sets even if the state does not require one', async () => {
            const share = makeShare();
            share.items = [{ id: LAMP, mode: 'write', pinHash }];
            api.setShares([share]);
            const without = await call('POST', '/lena/api/set', { body: { key: key(LAMP), value: true } });
            assert.deepEqual(without.body, { error: 'pin-required' });
            const withPin = await call('POST', '/lena/api/set', { body: { key: key(LAMP), value: true, pin: '4711' } });
            assert.equal(withPin.status, 200);
        });
    });

    describe('login codes', () => {
        let codeHash: string;
        let share: Share;

        beforeEach(async () => {
            codeHash = await hashCode('anna-code');
            share = makeShare({ codes: [{ id: 'c1', name: 'Anna', hash: codeHash }] });
            api.setShares([share]);
        });

        it('wants a code for everything but the login', async () => {
            const view = await call('GET', '/lena/api/view');
            assert.equal(view.status, 401);
            assert.deepEqual(view.body, { error: 'code-required' });
            assert.equal(
                (await call('POST', '/lena/api/set', { body: { key: itemKey('anna', LAMP), value: true } })).status,
                401,
            );
            assert.equal((await call('GET', '/lena/api/stream')).status, 401);
        });

        it('opens with the right code only', async () => {
            const wrong = await call('POST', '/lena/api/login', { body: { code: 'nope-nope' } });
            assert.equal(wrong.status, 401);
            assert.deepEqual(wrong.body, { error: 'wrong-code' });
            const right = await call('POST', '/lena/api/login', { body: { code: 'anna-code' } });
            assert.equal(right.status, 200);
            const view = await call('GET', '/lena/api/view', { session: right.body.session });
            assert.equal(view.status, 200);
        });

        it('needs the secret of the link as well as the code', async () => {
            const res = await call('POST', '/lena/api/login', {
                token: buildToken('anna', createSecret()),
                body: { code: 'anna-code' },
            });
            assert.equal(res.status, 401);
            assert.deepEqual(res.body, { error: 'unauthorized' });
        });

        it('rejects a forged session and a session of another share', async () => {
            const { body } = await call('POST', '/lena/api/login', { body: { code: 'anna-code' } });
            const parts = (body.session as string).split('.');
            const forged = [
                `${parts[0]}.${parts[1]}.${Number(parts[2]) + 1000}.${parts[3]}`,
                `${parts[0]}.${parts[1]}.${parts[2]}.${`${parts[3][0] === 'A' ? 'B' : 'A'}${parts[3].substring(1)}`}`,
                'x.y.z.w',
                '',
            ];
            for (const session of forged) {
                assert.equal((await call('GET', '/lena/api/view', { session })).status, 401, session);
            }
            const bobSecret = createSecret();
            api.setShares([
                share,
                makeShare({
                    id: 'bob',
                    secretHash: hashSecret(bobSecret),
                    codes: [{ id: 'c1', name: 'Bob', hash: codeHash }],
                }),
            ]);
            const res = await call('GET', '/lena/api/view', {
                token: buildToken('bob', bobSecret),
                session: body.session,
            });
            assert.equal(res.status, 401);
        });

        it('ends the session when the code is taken away', async () => {
            const { body } = await call('POST', '/lena/api/login', { body: { code: 'anna-code' } });
            api.setShares([makeShare({ codes: [{ id: 'c2', name: 'Other', hash: codeHash }] })]);
            assert.equal((await call('GET', '/lena/api/view', { session: body.session })).status, 401);
        });

        it('blocks the login after too many wrong codes', async () => {
            for (let i = 0; i < 5; i++) {
                await call('POST', '/lena/api/login', { body: { code: 'wrong-code' } });
            }
            const res = await call('POST', '/lena/api/login', { body: { code: 'anna-code' } });
            assert.equal(res.status, 429);
        });

        it('says no code is needed for a share without codes', async () => {
            api.setShares([makeShare()]);
            assert.equal((await call('POST', '/lena/api/login', { body: { code: 'whatever' } })).status, 400);
        });
    });

    describe('live stream', () => {
        async function openStream(session?: string): Promise<{
            next: (timeoutMs?: number) => Promise<string>;
            closed: () => Promise<boolean>;
            close: () => void;
            status: number;
        }> {
            const abort = new AbortController();
            const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
            if (session) {
                headers['X-Lena-Session'] = session;
            }
            const res = await fetch(`${base}/lena/api/stream`, { headers, signal: abort.signal });
            const reader = res.body?.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let done = false;
            const readBlock = async (): Promise<string | null> => {
                for (;;) {
                    const end = buffer.indexOf('\n\n');
                    if (end >= 0) {
                        const block = buffer.substring(0, end);
                        buffer = buffer.substring(end + 2);
                        if (block.includes('event:')) {
                            return block;
                        }
                        continue;
                    }
                    if (done || !reader) {
                        return null;
                    }
                    const chunk = await reader.read();
                    if (chunk.done) {
                        done = true;
                    } else {
                        buffer += decoder.decode(chunk.value, { stream: true });
                    }
                }
            };
            return {
                status: res.status,
                next: async (timeoutMs = 2000) => {
                    const timeout = new Promise<string>((_, reject) =>
                        setTimeout(() => reject(new Error('no event')), timeoutMs),
                    );
                    return Promise.race([readBlock().then(b => b ?? 'closed'), timeout]);
                },
                closed: async () => (await readBlock()) === null,
                close: () => abort.abort(),
            };
        }

        it('says it is ready and subscribes to the states of the share', async () => {
            const stream = await openStream();
            assert.equal(stream.status, 200);
            assert.match(await stream.next(), /event: ready/);
            assert.ok(backend.subscribed.has(THERMO) && backend.subscribed.has(LAMP));
            stream.close();
        });

        it('pushes changes of shown states with the opaque key', async () => {
            const stream = await openStream();
            await stream.next();
            api.onStateChange(THERMO, { val: 22, ts: 5000, ack: true, from: 'x', lc: 5000 });
            const block = await stream.next();
            assert.match(block, /event: state/);
            const data = JSON.parse(block.split('data: ')[1]);
            assert.deepEqual(data, { key: itemKey('anna', THERMO), value: 22, ts: 5000 });
            assert.equal(block.includes(THERMO), false);
            stream.close();
        });

        it('never pushes states that are hidden or not in the share', async () => {
            const stream = await openStream();
            await stream.next();
            api.onStateChange(SECRET_STATE, { val: 'changed', ts: 1, ack: true, from: 'x', lc: 1 });
            api.onStateChange('other.0.state', { val: 1, ts: 1, ack: true, from: 'x', lc: 1 });
            api.onStateChange(LAMP, { val: true, ts: 6000, ack: true, from: 'x', lc: 6000 });
            const block = await stream.next();
            assert.match(block, new RegExp(itemKey('anna', LAMP)));
            stream.close();
        });

        it('shows a change of a device only when it is confirmed', async () => {
            const stream = await openStream();
            await stream.next();
            api.onStateChange(THERMO, { val: 22, ts: 5000, ack: false, from: 'x', lc: 5000 });
            api.onStateChange(THERMO, { val: 23, ts: 6000, ack: true, from: 'x', lc: 6000 });
            assert.match(await stream.next(), /"value":23/);
            stream.close();
        });

        it('shows every change of a state of the user, which nothing confirms', async () => {
            const id = '0_userdata.0.note';
            backend.objects.set(id, stateObject({ type: 'number', name: 'Note' }));
            api.setShares([makeShare({ items: [{ id, mode: 'read' }] })]);
            const stream = await openStream();
            await stream.next();
            api.onStateChange(id, { val: 7, ts: 5000, ack: false, from: 'x', lc: 5000 });
            assert.match(await stream.next(), /"value":7/);
            stream.close();
        });

        it('ends the stream at once when the share is revoked', async () => {
            const stream = await openStream();
            await stream.next();
            api.setShares([makeShare({ revoked: true })]);
            assert.match(await stream.next(), /event: end/);
            assert.equal(await stream.closed(), true);
        });

        it('ends the stream when the share is removed or its secret changes', async () => {
            const stream = await openStream();
            await stream.next();
            api.setShares([makeShare({ secretHash: hashSecret(createSecret()) })]);
            assert.match(await stream.next(), /event: end/);
        });

        it('ends the stream when the share expires', async () => {
            api.setShares([makeShare({ expiresAt: Date.now() + 300 })]);
            const stream = await openStream();
            await stream.next();
            assert.match(await stream.next(3000), /event: end/);
        });

        it('tells the page to reload when the items change, and keeps the stream', async () => {
            const stream = await openStream();
            await stream.next();
            const changed = makeShare();
            changed.items = [{ id: LAMP, mode: 'read' }];
            api.setShares([changed]);
            assert.match(await stream.next(), /event: reload/);
            assert.equal(backend.subscribed.has(THERMO), false);
            assert.ok(backend.subscribed.has(LAMP));
            stream.close();
        });

        it('keeps the subscriptions while a share needs them', async () => {
            const stream = await openStream();
            await stream.next();
            stream.close();
            await new Promise(resolve => setTimeout(resolve, 100));
            assert.ok(backend.subscribed.has(THERMO) && backend.subscribed.has(LAMP));
            api.setShares([makeShare({ revoked: true })]);
            assert.equal(backend.subscribed.size, 0);
        });

        it('gives back the subscriptions when it is unloaded', () => {
            api.unload();
            assert.equal(backend.subscribed.size, 0);
        });

        it('keeps the value from before while a command is not confirmed', async () => {
            const thermostat = async (): Promise<unknown> => (await call('GET', '/lena/api/view')).body.items[0].value;
            assert.equal(await thermostat(), 21);
            backend.states.set(THERMO, { val: 22, ts: 5000, ack: false });
            api.onStateChange(THERMO, { val: 22, ts: 5000, ack: false, from: 'x', lc: 5000 });
            assert.equal(await thermostat(), 21);
            backend.states.set(THERMO, { val: 22, ts: 6000, ack: true });
            api.onStateChange(THERMO, { val: 22, ts: 6000, ack: true, from: 'x', lc: 6000 });
            assert.equal(await thermostat(), 22);
        });

        it('has no value when no confirmed one is known', async () => {
            const id = 'hm-rpc.0.new.STATE';
            backend.objects.set(id, stateObject({ type: 'boolean', name: 'New' }));
            backend.states.set(id, { val: true, ts: 5000, ack: false });
            api.setShares([makeShare({ items: [{ id, mode: 'write' }] })]);
            assert.equal((await call('GET', '/lena/api/view')).body.items[0].value, null);
        });

        it('limits the streams per share', async () => {
            const streams = [];
            for (let i = 0; i < 10; i++) {
                streams.push(await openStream());
            }
            const eleventh = await openStream();
            assert.equal(eleventh.status, 503);
            streams.forEach(s => s.close());
        });

        it('ends all streams when the extension is unloaded', async () => {
            const stream = await openStream();
            await stream.next();
            api.unload();
            assert.equal(await stream.closed(), true);
        });
    });
});
