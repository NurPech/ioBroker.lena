import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import type { Http2SecureServer } from 'node:http2';
import type { Express } from 'express';

/** Settings of the web instance that loads the extension */
export interface WebSettings {
    /** If the web instance serves https */
    secure: boolean;
    /** Port of the web instance */
    port: number | string;
}

/** The part of the adapter object of the web instance that the extension uses */
export interface WebAdapter {
    /** Logger of the web instance */
    log: ioBroker.Logger;
}

/**
 * LUNA web extension. It is loaded by the `web` adapter (io-package.json: `common.webExtension`), not by the adapter
 * process of LUNA itself, and uses the adapter object, the server and the express app of the web instance.
 */
export default class LunaWebExtension {
    /** web reloads the extension in place when its settings change, see `unload()` */
    public readonly supportsHotReload = true;

    private readonly adapter: WebAdapter;

    /**
     * @param _server HTTP server of the web instance
     * @param _webSettings Settings of the web instance
     * @param adapter The adapter object of the web instance
     * @param instanceSettings Instance object of LUNA with `common` and `native`
     * @param _app Express app of the web instance, the routes of LUNA are added to it
     */
    public constructor(
        _server: HttpServer | HttpsServer | Http2SecureServer,
        _webSettings: WebSettings,
        adapter: WebAdapter,
        instanceSettings: Pick<ioBroker.InstanceObject, '_id'> | null,
        _app: Express,
    ) {
        this.adapter = adapter;
        const instance = instanceSettings ? instanceSettings._id.substring('system.adapter.'.length) : 'luna';
        this.adapter.log.info(`LUNA web extension (${instance}) loaded`);
    }

    /** Stops everything the extension started. web waits at most 5 seconds for it. */
    public unload(): Promise<void> {
        this.adapter.log.debug('LUNA web extension unloaded');
        return Promise.resolve();
    }
}
