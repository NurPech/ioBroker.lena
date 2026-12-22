import assert from 'node:assert/strict';
import type { Express } from 'express';
import type { Server } from 'node:http';
import type { Backend, ObjectInfo } from './backend';
import { PREFIX } from './guest-api';
import { createSecret, hashSecret } from './secrets';
import { buildToken } from './shares';
import LenaWebExtension from './web-extension';

class TestExtension extends LenaWebExtension {
    public static backend: Backend;

    protected createBackend(): Backend {
        return TestExtension.backend;
    }
}

describe('LenaWebExtension', () => {
    const messages: string[] = [];
    let sharesObject: ObjectInfo | null;
    let subscribed: string[];
    const secret = createSecret();

    function validShare(extra: Record<string, unknown> = {}): Record<string, unknown> {
        return {
            id: 'anna',
            name: 'Anna',
            createdAt: 1,
            expiresAt: Date.now() + 3_600_000,
            revoked: false,
            secretHash: hashSecret(secret),
            codes: [],
            items: [],
            ...extra,
        };
    }

    function createExtension(): LenaWebExtension {
        return new TestExtension(
            {} as Server,
            { secure: false, port: 8082 },
            {} as ioBroker.Adapter,
            { _id: 'system.adapter.lena.0' },
            { use: () => undefined } as unknown as Express,
        );
    }

    async function ask(extension: LenaWebExtension): Promise<number> {
        const route = extension.publicRoutes()[0];
        let status = 0;
        const req = {
            method: 'GET',
            url: `${PREFIX}/api/view`,
            headers: { authorization: `Bearer ${buildToken('anna', secret)}` },
            socket: { remoteAddress: '127.0.0.1' },
        };
        const res = {
            setHeader: () => undefined,
            removeHeader: () => undefined,
            writeHead: (code: number) => {
                status = code;
            },
            end: () => undefined,
            headersSent: false,
        };
        await route.handler(req as never, res as never, () => undefined);
        return status;
    }

    beforeEach(() => {
        messages.length = 0;
        subscribed = [];
        sharesObject = { type: 'meta', common: {}, native: { shares: [validShare()] } };
        const add = (msg: string): void => {
            messages.push(msg);
        };
        TestExtension.backend = {
            log: { level: 'debug', silly: add, debug: add, info: add, warn: add, error: add },
            getObject: () => Promise.resolve(sharesObject),
            getState: () => Promise.resolve(null),
            setState: () => Promise.resolve(),
            subscribe: () => Promise.resolve(),
            unsubscribe: () => Promise.resolve(),
            subscribeObject: id => {
                subscribed.push(id);
                return Promise.resolve();
            },
            setTimeout: (cb, ms) => setTimeout(cb, ms),
            clearTimeout: t => clearTimeout(t as NodeJS.Timeout),
            setInterval: (cb, ms) => setInterval(cb, ms),
            clearInterval: t => clearInterval(t as NodeJS.Timeout),
            report: () => undefined,
        };
    });

    it('supports hot reload and answers the guest path without the login of web', () => {
        const extension = createExtension();
        assert.equal(extension.supportsHotReload, true);
        assert.deepEqual(
            extension.publicRoutes().map(r => r.path),
            ['/lena'],
        );
    });

    it('loads the shares before it is ready and follows the shares object', async () => {
        const extension = createExtension();
        await new Promise<void>(resolve => extension.waitForReady(resolve));
        assert.deepEqual(subscribed, ['lena.0.shares']);
        assert.equal(await ask(extension), 200);
    });

    it('stops accepting a share the moment the shares object changes', async () => {
        const extension = createExtension();
        await new Promise<void>(resolve => extension.waitForReady(resolve));
        extension.objectChange('lena.0.shares', { native: { shares: [validShare({ revoked: true })] } } as never);
        assert.equal(await ask(extension), 401);
        extension.objectChange('lena.0.shares', { native: { shares: [validShare()] } } as never);
        assert.equal(await ask(extension), 200);
        extension.objectChange('lena.0.shares', null);
        assert.equal(await ask(extension), 401);
    });

    it('ignores changes of other objects and reports shares that are not valid', async () => {
        const extension = createExtension();
        await new Promise<void>(resolve => extension.waitForReady(resolve));
        extension.objectChange('lena.0.other', { native: { shares: [] } } as never);
        assert.equal(await ask(extension), 200);
        extension.objectChange('lena.0.shares', { native: { shares: [validShare({ secretHash: 'bad' })] } } as never);
        assert.equal(await ask(extension), 401);
        assert.ok(messages.some(m => m.includes('ignores a share')));
    });

    it('knows no shares when the shares object is missing', async () => {
        sharesObject = null;
        const extension = createExtension();
        await new Promise<void>(resolve => extension.waitForReady(resolve));
        assert.equal(await ask(extension), 401);
    });

    it('can be unloaded', async () => {
        const extension = createExtension();
        await assert.doesNotReject(extension.unload());
    });
});
