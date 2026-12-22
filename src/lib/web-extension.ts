import type { Server as HttpServer, ServerResponse } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import type { Http2SecureServer } from 'node:http2';
import type { Express } from 'express';
import { createAdapterBackend, type Backend } from './backend';
import { GuestApi, PREFIX, type HttpRequest, type Next } from './guest-api';
import { normalizeShares } from './shares';

/** Settings of the web instance that loads the extension */
export interface WebSettings {
    /** If the web instance serves https */
    secure: boolean;
    /** Port of the web instance */
    port: number | string;
    /** Language of the web instance */
    language?: string;
}

/** A path that web hands to the extension without its own login */
export interface PublicRoute {
    /** The path, it matches itself and everything below it */
    path: string;
    /** Answers the request */
    handler: (req: HttpRequest, res: ServerResponse, next: Next) => unknown;
}

/**
 * LENA web extension. It is loaded by the `web` adapter (io-package.json: `common.webExtension`), not by the adapter
 * process of LENA itself, and uses the adapter object, the server and the express app of the web instance.
 *
 * The shares are kept in the object `<namespace>.shares` (`native.shares`), which the adapter process of LENA
 * maintains. The extension reads it at the start and follows its changes, so a revoked share stops working at once.
 */
export default class LenaWebExtension {
    /** web reloads the extension in place when its settings change, see `unload()` */
    public readonly supportsHotReload = true;

    private readonly backend: Backend;
    private readonly api: GuestApi;
    private readonly sharesId: string;
    private readonly ready: Promise<void>;
    private unloaded = false;

    /**
     * @param _server HTTP server of the web instance
     * @param webSettings Settings of the web instance
     * @param adapter The adapter object of the web instance
     * @param instanceSettings Instance object of LENA with `common` and `native`
     * @param app Express app of the web instance, the routes of LENA are added to it
     */
    public constructor(
        _server: HttpServer | HttpsServer | Http2SecureServer,
        webSettings: WebSettings,
        adapter: ioBroker.Adapter,
        instanceSettings: (Pick<ioBroker.InstanceObject, '_id'> & { native?: Partial<ioBroker.AdapterConfig> }) | null,
        app: Express,
    ) {
        const namespace = instanceSettings ? instanceSettings._id.substring('system.adapter.'.length) : 'lena.0';
        this.sharesId = `${namespace}.shares`;
        this.backend = this.createBackend(adapter);
        this.api = new GuestApi({
            backend: this.backend,
            namespace,
            language: webSettings.language,
            trustedProxies: instanceSettings?.native?.trustedProxies,
        });

        // Without the public path, web lets only logged in users through when its authentication is on.
        // The route on the app answers when web has no authentication; with it, the public path is needed (web >= 9.3.0).
        app.use(PREFIX, (req, res, next) => {
            void this.api.handle(req, res, next);
        });

        this.ready = this.loadShares().catch(err => {
            this.backend.log.error(`LENA cannot read the shares: ${err instanceof Error ? err.message : String(err)}`);
        });
        this.backend.log.info(`LENA web extension (${namespace}) loaded, the guest page is below ${PREFIX}/`);
    }

    /**
     * Creates the access to ioBroker. The tests replace it.
     *
     * @param adapter The adapter object of the web instance
     */
    protected createBackend(adapter: ioBroker.Adapter): Backend {
        return createAdapterBackend(adapter);
    }

    /** Paths that web hands to LENA without its own login: the guests have no account */
    public publicRoutes(): PublicRoute[] {
        return [{ path: PREFIX, handler: this.api.handle }];
    }

    /**
     * web waits until the shares are loaded, so no guest meets an extension that does not know its shares yet
     *
     * @param onReady Called when the extension is ready
     */
    public waitForReady(onReady: () => void): void {
        void this.ready.then(onReady);
    }

    /**
     * A state has changed
     *
     * @param id ID of the state
     * @param state The new state
     */
    public stateChange(id: string, state: ioBroker.State | null | undefined): void {
        if (!this.unloaded) {
            this.api.onStateChange(id, state);
        }
    }

    /**
     * An object has changed
     *
     * @param id ID of the object
     * @param obj The new object, `null` when it was deleted
     */
    public objectChange(id: string, obj: ioBroker.Object | null | undefined): void {
        if (id === this.sharesId && !this.unloaded) {
            this.applyShares(obj?.native?.shares);
        }
    }

    /** Ends all streams of guests. web waits at most 5 seconds for it. */
    public unload(): Promise<void> {
        this.unloaded = true;
        this.api.unload();
        this.backend.log.debug('LENA web extension unloaded');
        return Promise.resolve();
    }

    private async loadShares(): Promise<void> {
        await this.backend.subscribeObject(this.sharesId);
        const obj = await this.backend.getObject(this.sharesId);
        this.applyShares(obj?.native.shares);
    }

    private applyShares(raw: unknown): void {
        const { shares, errors } = normalizeShares(raw);
        for (const error of errors) {
            this.backend.log.warn(`LENA ignores a share: ${error}`);
        }
        this.api.setShares(shares);
    }
}
