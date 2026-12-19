/*
 * Created with @iobroker/create-adapter v4.3.0
 */

// The adapter-core module gives you access to the core ioBroker functions
// you need to create an adapter
import * as utils from '@iobroker/adapter-core';

/**
 * The adapter process of LUNA. The actual work is done by the web extension (`lib/web-extension.ts`), which is loaded
 * by the `web` adapter. This process stays running, so the admin can talk to it later and it can do housekeeping.
 */
class Luna extends utils.Adapter {
    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({
            ...options,
            name: 'luna',
        });
        this.on('ready', this.onReady.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    /**
     * Is called when databases are connected and adapter received configuration.
     */
    private onReady(): void {
        if (!this.config.webInstance) {
            this.log.error(
                'No web instance configured. Select the web instance that should serve LUNA in the settings.',
            );
            return;
        }

        this.log.info(`LUNA is served by the web instance ${this.config.webInstance}`);
    }

    /**
     * Is called when adapter shuts down - callback has to be called under any circumstances!
     *
     * @param callback - Callback function
     */
    private onUnload(callback: () => void): void {
        // Nothing to clean up: timers started with this.setTimeout() are cleared by the adapter core
        callback();
    }
}
if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new Luna(options);
} else {
    // otherwise start the instance directly
    (() => new Luna())();
}
