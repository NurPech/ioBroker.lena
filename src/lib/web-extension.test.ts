import assert from 'node:assert/strict';
import type { Express } from 'express';
import type { Server } from 'node:http';
import LunaWebExtension from './web-extension';

describe('LunaWebExtension', () => {
    function createLog(messages: string[]): ioBroker.Logger {
        const add = (msg: string): void => {
            messages.push(msg);
        };
        return { level: 'debug', silly: add, debug: add, info: add, warn: add, error: add };
    }

    function createExtension(messages: string[]): LunaWebExtension {
        return new LunaWebExtension(
            {} as Server,
            { secure: false, port: 8082 },
            { log: createLog(messages) },
            { _id: 'system.adapter.luna.0' },
            {} as Express,
        );
    }

    it('logs the instance it was loaded for', () => {
        const messages: string[] = [];
        createExtension(messages);
        assert.deepEqual(messages, ['LUNA web extension (luna.0) loaded']);
    });

    it('can be unloaded and supports hot reload', async () => {
        const extension = createExtension([]);
        assert.equal(extension.supportsHotReload, true);
        await assert.doesNotReject(extension.unload());
    });
});
