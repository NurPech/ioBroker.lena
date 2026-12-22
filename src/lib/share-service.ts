import type { LogEntry } from './audit-log';
import type { ObjectInfo } from './backend';
import { COMMANDS, HELP } from './help';
import {
    checkItems,
    createShare,
    deleteShare,
    rotateSecret,
    summarize,
    updateShare,
    usagesOf,
    type Failure,
} from './share-admin';
import type { Share, ShareItem } from './types';

/** Where the shares are kept and how objects are read */
export interface ShareStore {
    /** Reads the shares. `errors` lists the entries that could not be read. */
    read(): Promise<{ shares: Share[]; errors: string[] }>;
    /**
     * Saves the complete list of shares
     *
     * @param shares The new list
     */
    save(shares: Share[]): Promise<void>;
    /**
     * Reads an object
     *
     * @param id ID of the object
     */
    getObject(id: string): Promise<ObjectInfo | null>;
    /** Reads the log, the newest entry first */
    getLog(): Promise<LogEntry[]>;
    /**
     * Forgets the log of a share
     *
     * @param shareId The share
     */
    removeLog(shareId: string): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Answers the messages of the admin, of scripts and of agents: list, create, change, rotate and delete shares.
 * It knows nothing about ioBroker except the `ShareStore`, so it can be tested on its own.
 */
export class ShareService {
    private readonly store: ShareStore;
    private readonly namespace: string;
    private readonly now: () => number;
    /** Changes run one after the other, so two messages cannot overwrite each other */
    private queue: Promise<unknown> = Promise.resolve();

    /**
     * @param store Where the shares are kept
     * @param namespace Namespace of the LENA instance, e.g. `lena.0`
     * @param now Clock, for the tests
     */
    public constructor(store: ShareStore, namespace: string, now: () => number = Date.now) {
        this.store = store;
        this.namespace = namespace;
        this.now = now;
    }

    /**
     * Answers one message. Never throws for a bad request, the answer then has an `error`.
     *
     * @param command The command
     * @param rawMessage The message of the command
     */
    public async handle(command: string, rawMessage: unknown): Promise<object> {
        const message = isRecord(rawMessage) ? rawMessage : {};
        switch (command) {
            case 'help':
                return { help: HELP, commands: COMMANDS };
            case 'listShares': {
                const { shares, errors } = await this.store.read();
                const now = this.now();
                return { shares: shares.map(s => summarize(s, now)), problems: errors };
            }
            case 'getStateUsages': {
                const { shares } = await this.store.read();
                const ids = Array.isArray(message.ids)
                    ? message.ids.filter((i): i is string => typeof i === 'string')
                    : undefined;
                const lang = typeof message.lang === 'string' ? message.lang : undefined;
                return usagesOf(shares, { ids, lang }, this.namespace, this.now());
            }
            case 'getLog': {
                const { shares } = await this.store.read();
                const names = new Map(shares.map(share => [share.id, share.name]));
                const id = typeof message.id === 'string' ? message.id : '';
                const entries = (await this.store.getLog()).filter(e => !id || e.shareId === id);
                return { entries: entries.map(e => (e.shareId ? { ...e, share: names.get(e.shareId) } : e)) };
            }
            case 'createShare':
                return this.change(async shares => {
                    const result = await createShare(shares, message, this.now());
                    return this.finish(result, 'share' in result ? result.share.items : [], {
                        token: 'token' in result ? result.token : undefined,
                    });
                });
            case 'updateShare':
                return this.change(async shares => {
                    const result = await updateShare(shares, typeof message.id === 'string' ? message.id : '', message);
                    const changed = message.items !== undefined && 'share' in result ? result.share.items : [];
                    return this.finish(result, changed, {});
                });
            case 'rotateSecret':
                return this.change(async shares => {
                    const result = rotateSecret(shares, typeof message.id === 'string' ? message.id : '');
                    return this.finish(result, [], { token: 'token' in result ? result.token : undefined });
                });
            case 'deleteShare':
                return this.change(async shares => {
                    const id = typeof message.id === 'string' ? message.id : '';
                    const result = deleteShare(shares, id);
                    if ('error' in result) {
                        return result;
                    }
                    await this.store.save(result.shares);
                    await this.store.removeLog(id);
                    return { ok: true };
                });
            default:
                return { error: `Unknown command: ${command}` };
        }
    }

    /**
     * Checks the items of a changed share against their objects and saves the result
     *
     * @param result What the change returned
     * @param items The items that have to be checked, none if they did not change
     * @param extra More fields for the answer, `undefined` ones are left out
     */
    private async finish(
        result: ({ shares: Share[]; share: Share } & Record<string, unknown>) | Failure,
        items: ShareItem[],
        extra: Record<string, unknown>,
    ): Promise<object> {
        if ('error' in result) {
            return result;
        }
        const problems = await checkItems(items, this.namespace, id => this.store.getObject(id));
        if (problems.length) {
            return { error: problems.join('; ') };
        }
        await this.store.save(result.shares);
        return {
            ok: true,
            share: summarize(result.share, this.now()),
            ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)),
        };
    }

    /**
     * Runs a change of the shares after the changes before it. A change does not start when the stored shares have
     * errors, because saving would delete what could not be read.
     *
     * @param action Gets the shares and returns the answer
     */
    private change(action: (shares: Share[]) => Promise<object>): Promise<object> {
        const run = async (): Promise<object> => {
            const { shares, errors } = await this.store.read();
            if (errors.length) {
                return { error: `The stored shares have errors, fix them first: ${errors.join('; ')}` };
            }
            return action(shares);
        };
        const next = this.queue.then(run, run);
        this.queue = next.catch(() => undefined);
        return next;
    }
}
