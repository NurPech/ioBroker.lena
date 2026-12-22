/*
 * Created with @iobroker/create-adapter v4.3.0
 */

// The adapter-core module gives you access to the core ioBroker functions
// you need to create an adapter
import * as utils from '@iobroker/adapter-core';
import { AuditLog, parseReport } from './lib/audit-log';
import { toObjectInfo } from './lib/backend';
import { ShareService } from './lib/share-service';
import { normalizeShares } from './lib/shares';

/**
 * The adapter process of LENA. The guests are served by the web extension (`lib/web-extension.ts`), which is loaded
 * by the `web` adapter. This process stays running and does the administration: the admin and scripts talk to it
 * with messages to create, change and delete shares, see `lib/share-service.ts`.
 */
/** How long changes of the log are collected before the file is written */
const LOG_WRITE_DELAY_MS = 5000;
const LOG_FILE = 'log.json';

class Lena extends utils.Adapter {
    /** Created in `onReady()`, when the namespace is known */
    private service: ShareService | undefined;

    private auditLog: AuditLog | undefined;
    private logTimer: ioBroker.Timeout | undefined;

    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({
            ...options,
            name: 'lena',
        });
        this.on('ready', this.onReady.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    /**
     * Is called when databases are connected and adapter received configuration.
     */
    private async onReady(): Promise<void> {
        const logId = `${this.namespace}.log`;
        const auditLog = new AuditLog({
            read: async () => {
                if (!(await this.fileExistsAsync(logId, LOG_FILE))) {
                    return null;
                }
                const { file } = await this.readFileAsync(logId, LOG_FILE);
                return file ? file.toString() : null;
            },
            write: content => this.writeFileAsync(logId, LOG_FILE, content),
        });
        this.auditLog = auditLog;
        this.service = new ShareService(
            {
                read: async () => {
                    const obj = await this.getObjectAsync('shares');
                    return normalizeShares(obj?.native?.shares);
                },
                save: async shares => {
                    // Not `extendObject()`: it merges lists by position, so a deleted share or a removed state would
                    // stay in the stored list. The object is replaced as a whole, with everything else kept.
                    const obj = await this.getObjectAsync('shares');
                    if (obj?.type !== 'meta') {
                        throw new Error('The object with the shares does not exist');
                    }
                    await this.setObjectAsync('shares', { ...obj, native: { ...obj.native, shares } });
                },
                getObject: async id => {
                    const obj = await this.getForeignObjectAsync(id);
                    return obj ? toObjectInfo(obj) : null;
                },
                getLog: shareId => auditLog.get(shareId),
                removeLog: shareId => auditLog.remove(shareId),
            },
            this.namespace,
        );
        // The shares live in an object of their own, not in `native`: saving the settings in the admin must never
        // overwrite them. The web extension reads and follows this object.
        await this.setObjectNotExistsAsync('shares', {
            type: 'meta',
            common: { name: 'Shares', type: 'meta.user' },
            native: { shares: [] },
        });
        await this.setObjectNotExistsAsync('log', {
            type: 'meta',
            common: { name: 'Log', type: 'meta.user' },
            native: {},
        });

        if (!this.config.webInstance) {
            await this.setState('info.extension', false, true);
            this.log.error(
                'No web instance configured. Select the web instance that should serve LENA in the settings.',
            );
            return;
        }

        await this.setState('info.extension', true, true);
        this.log.info(`LENA is served by the web instance ${this.config.webInstance}`);
    }

    /**
     * Is called when adapter shuts down - callback has to be called under any circumstances!
     *
     * @param callback - Callback function
     */
    private onUnload(callback: () => void): void {
        // The timers are cleared by the adapter core, only what the log still holds has to be written
        this.writeLog()
            .catch((err: unknown) => this.log.warn(`Cannot write the log: ${String(err)}`))
            .finally(callback);
    }

    private async writeLog(): Promise<void> {
        this.logTimer = undefined;
        await this.auditLog?.flush();
    }

    /**
     * Takes what the web extension reports for the log
     *
     * @param obj The message
     */
    private async record(obj: ioBroker.Message): Promise<void> {
        // only the web extension writes the log, not a script that sends the same message
        if (!this.auditLog || !obj.from.startsWith('system.adapter.web.')) {
            return;
        }
        if (obj.command === 'logBadLinks') {
            const count = Number((obj.message as { count?: unknown } | undefined)?.count);
            if (!Number.isInteger(count) || count < 1) {
                return;
            }
            await this.auditLog.addBadLinks(count);
        } else {
            const report = parseReport(obj.message);
            if (!report) {
                return;
            }
            await this.auditLog.add(report);
        }
        this.logTimer ??= this.setTimeout(() => {
            this.writeLog().catch((err: unknown) => this.log.warn(`Cannot write the log: ${String(err)}`));
        }, LOG_WRITE_DELAY_MS);
    }

    /**
     * A message from the admin, a script or another adapter. Every message with a callback gets an answer.
     *
     * @param obj The message
     */
    private onMessage(obj: ioBroker.Message): void {
        if (typeof obj !== 'object' || !obj.command) {
            return;
        }
        if (obj.command === 'logEvent' || obj.command === 'logBadLinks') {
            this.record(obj).catch((err: unknown) => this.log.warn(`Cannot log: ${String(err)}`));
            return;
        }
        const respond = (answer: object): void => {
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, answer, obj.callback);
            }
        };
        if (!this.service) {
            respond({ error: 'The adapter is not ready yet, try again' });
            return;
        }
        this.service.handle(obj.command, obj.message).then(respond, (err: unknown) => {
            this.log.error(`Cannot answer ${obj.command}: ${err instanceof Error ? err.message : String(err)}`);
            respond({ error: 'Internal error, see the log of the instance' });
        });
    }
}
if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new Lena(options);
} else {
    // otherwise start the instance directly
    (() => new Lena())();
}
