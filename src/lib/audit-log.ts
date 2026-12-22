/** What can happen with a share */
export const LOG_EVENTS = ['set', 'refused', 'wrong-code', 'wrong-pin', 'blocked'] as const;

/** An event as the web extension reports it */
export interface LogReport {
    /** What happened */
    event: (typeof LOG_EVENTS)[number];
    /** The share */
    shareId: string;
    /** The censored address of the guest */
    ip: string;
    /** Name of the login code of the guest */
    code?: string;
    /** The state that was switched */
    stateId?: string;
    /** Name of the state, as the guest sees it */
    name?: string;
    /** The value the guest sent */
    value?: string;
    /** Why it was refused */
    reason?: string;
}

/** Requests with a wrong link from one network */
export interface BadLinks {
    /** The censored address */
    ip: string;
    /** How many there were */
    count: number;
}

/** An event in the log. Wrong links belong to no share. */
export type LogEntry = Omit<LogReport, 'event' | 'shareId'> & {
    /** What happened */
    event: LogReport['event'] | 'bad-link';
    /** The share */
    shareId?: string;
    /** Time in ms since epoch, of the last event if several are in one entry */
    ts: number;
    /** The first value, if quick changes of a state are in one entry */
    from?: string;
    /** Number of wrong links */
    count?: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long entries are kept */
export const KEEP_MS = 30 * DAY_MS;
/** How many entries a share keeps, and the wrong links together */
export const MAX_ENTRIES = 1000;
/** Changes of the same state by the same guest within this time are one entry, like the steps of a slider */
export const MERGE_MS = 10_000;
/** Wrong links from one network are one entry for this time */
const BAD_LINK_MS = 60 * 60 * 1000;
const MAX_TEXT = 100;

/** Where the log is kept */
export interface LogFile {
    /** The content of the file, `null` if there is none yet */
    read(): Promise<string | null>;
    /**
     * Replaces the content of the file
     *
     * @param content The new content
     */
    write(content: string): Promise<void>;
}

function parse(text: string | null): LogEntry[] {
    return (text ? (JSON.parse(text) as { entries?: LogEntry[] }).entries : undefined) ?? [];
}

/**
 * The log of what guests did. It is held in memory and written with `flush()`, so a guest who switches a lot does not
 * cause a write every time.
 */
export class AuditLog {
    private readonly file: LogFile;
    private readonly now: () => number;
    private loading: Promise<LogEntry[]> | undefined;
    /** The entries, the oldest first, once the file is read */
    private entries: LogEntry[] = [];
    private changed = false;

    /**
     * @param file Where the log is kept
     * @param now Clock, for the tests
     */
    public constructor(file: LogFile, now: () => number = Date.now) {
        this.file = file;
        this.now = now;
    }

    /**
     * Takes an event
     *
     * @param report The event, checked by `parseReport()`
     */
    public async add(report: LogReport): Promise<void> {
        await this.load();
        const ts = this.now();
        if (report.event === 'set') {
            const index = this.entries.findLastIndex(e => e.shareId === report.shareId && e.stateId === report.stateId);
            const last = this.entries[index];
            if (
                last?.event === 'set' &&
                last.code === report.code &&
                last.ip === report.ip &&
                ts - last.ts <= MERGE_MS
            ) {
                this.entries.splice(index, 1);
                this.append({ ...report, ts, from: last.from ?? last.value });
                return;
            }
        }
        this.append({ ...report, ts });
    }

    /**
     * Takes requests with a wrong link
     *
     * @param links The network and how many there were
     */
    public async addBadLinks(links: BadLinks): Promise<void> {
        await this.load();
        const ts = this.now();
        const hour = Math.floor(ts / BAD_LINK_MS);
        const index = this.entries.findLastIndex(e => e.event === 'bad-link' && e.ip === links.ip);
        const last = this.entries[index];
        let count = links.count;
        if (last && Math.floor(last.ts / BAD_LINK_MS) === hour) {
            count += last.count ?? 0;
            this.entries.splice(index, 1);
        }
        this.append({ event: 'bad-link', ip: links.ip, count, ts });
    }

    /** All entries, the newest first */
    public async get(): Promise<LogEntry[]> {
        await this.load();
        this.prune();
        return [...this.entries].reverse();
    }

    /**
     * Forgets the log of a share
     *
     * @param shareId The share
     */
    public async remove(shareId: string): Promise<void> {
        await this.load();
        const kept = this.entries.filter(e => e.shareId !== shareId);
        if (kept.length !== this.entries.length) {
            this.entries = kept;
            this.changed = true;
            await this.flush();
        }
    }

    /** Writes the log if something changed */
    public async flush(): Promise<void> {
        await this.load();
        this.prune();
        if (!this.changed) {
            return;
        }
        this.changed = false;
        try {
            await this.file.write(JSON.stringify({ entries: this.entries }));
        } catch (err) {
            this.changed = true;
            throw err;
        }
    }

    private append(entry: LogEntry): void {
        this.entries.push(entry);
        const same = this.entries.filter(e => e.shareId === entry.shareId);
        if (same.length > MAX_ENTRIES) {
            this.entries.splice(this.entries.indexOf(same[0]), 1);
        }
        this.changed = true;
    }

    private async load(): Promise<void> {
        this.loading ??= this.file
            .read()
            .then(text => (this.entries = parse(text)))
            .catch((err: unknown) => {
                // try again next time, so a passing error does not end with an empty log over the old one
                this.loading = undefined;
                throw err;
            });
        await this.loading;
    }

    private prune(): void {
        const oldest = this.now() - KEEP_MS;
        const kept = this.entries.filter(e => e.ts >= oldest);
        if (kept.length !== this.entries.length) {
            this.entries = kept;
            this.changed = true;
        }
    }
}

/**
 * Checks an event that arrived as a message and keeps only what belongs to it
 *
 * @param raw The message
 */
export function parseReport(raw: unknown): LogReport | null {
    const data = (raw ?? {}) as Record<string, unknown>;
    const event = LOG_EVENTS.find(e => e === data.event);
    if (!event || typeof data.shareId !== 'string' || typeof data.ip !== 'string') {
        return null;
    }
    const report: LogReport = { event, shareId: data.shareId, ip: data.ip.substring(0, MAX_TEXT) };
    for (const key of ['code', 'stateId', 'name', 'value', 'reason'] as const) {
        const text = data[key];
        if (typeof text === 'string') {
            report[key] = text.substring(0, MAX_TEXT);
        }
    }
    return report;
}

/**
 * Checks the wrong links that arrived as a message
 *
 * @param raw The message
 */
export function parseBadLinks(raw: unknown): BadLinks[] {
    const sources = (raw as { sources?: unknown } | null | undefined)?.sources;
    return (Array.isArray(sources) ? sources : []).flatMap((source: unknown) => {
        const { ip, count } = (source ?? {}) as Record<string, unknown>;
        return typeof ip === 'string' && typeof count === 'number' && Number.isInteger(count) && count > 0
            ? [{ ip: ip.substring(0, MAX_TEXT), count }]
            : [];
    });
}
