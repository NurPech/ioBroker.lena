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
    /** The value the guest sent */
    value?: string;
    /** Why it was refused */
    reason?: string;
}

/** An event in the log */
export type LogEntry = Omit<LogReport, 'shareId'> & {
    /** Time in ms since epoch */
    ts: number;
};

/** The log of one share, and the number of wrong links, which belong to no share */
export interface LogAnswer {
    /** The newest entry first */
    entries: LogEntry[];
    /** Requests with a wrong link in the time the log covers */
    badLinks: number;
}

interface Content {
    shares: Map<string, LogEntry[]>;
    /** Number of wrong links by day */
    badLinks: Map<number, number>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long entries are kept */
export const KEEP_MS = 30 * DAY_MS;
/** How many entries a share keeps */
export const MAX_ENTRIES = 1000;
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

function parse(text: string | null): Content {
    const content: Content = { shares: new Map(), badLinks: new Map() };
    if (text) {
        const raw = JSON.parse(text) as { shares?: [string, LogEntry[]][]; badLinks?: [number, number][] };
        content.shares = new Map(raw.shares);
        content.badLinks = new Map(raw.badLinks);
    }
    return content;
}

/**
 * The log of what guests did. It is held in memory and written with `flush()`, so a guest who switches a lot does not
 * cause a write every time.
 */
export class AuditLog {
    private readonly file: LogFile;
    private readonly now: () => number;
    private loading: Promise<Content> | undefined;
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
        const { shareId, ...rest } = report;
        const content = await this.load();
        const entries = content.shares.get(shareId) ?? [];
        entries.push({ ts: this.now(), ...rest });
        content.shares.set(shareId, entries.slice(-MAX_ENTRIES));
        this.changed = true;
    }

    /**
     * Counts requests with a wrong link
     *
     * @param count How many there were
     */
    public async addBadLinks(count: number): Promise<void> {
        const content = await this.load();
        const day = Math.floor(this.now() / DAY_MS);
        content.badLinks.set(day, (content.badLinks.get(day) ?? 0) + count);
        this.changed = true;
    }

    /**
     * The log of a share
     *
     * @param shareId The share
     */
    public async get(shareId: string): Promise<LogAnswer> {
        const content = await this.load();
        this.prune(content);
        return {
            entries: [...(content.shares.get(shareId) ?? [])].reverse(),
            badLinks: [...content.badLinks.values()].reduce((sum, count) => sum + count, 0),
        };
    }

    /**
     * Forgets the log of a share
     *
     * @param shareId The share
     */
    public async remove(shareId: string): Promise<void> {
        const content = await this.load();
        if (content.shares.delete(shareId)) {
            this.changed = true;
            await this.flush();
        }
    }

    /** Writes the log if something changed */
    public async flush(): Promise<void> {
        const content = await this.load();
        this.prune(content);
        if (!this.changed) {
            return;
        }
        this.changed = false;
        try {
            await this.file.write(JSON.stringify({ shares: [...content.shares], badLinks: [...content.badLinks] }));
        } catch (err) {
            this.changed = true;
            throw err;
        }
    }

    private load(): Promise<Content> {
        this.loading ??= this.file
            .read()
            .then(parse)
            .catch((err: unknown) => {
                // try again next time, so a passing error does not end with an empty log over the old one
                this.loading = undefined;
                throw err;
            });
        return this.loading;
    }

    private prune(content: Content): void {
        const oldest = this.now() - KEEP_MS;
        for (const [shareId, entries] of content.shares) {
            const kept = entries.filter(e => e.ts >= oldest);
            if (kept.length !== entries.length) {
                content.shares.set(shareId, kept);
                this.changed = true;
            }
        }
        for (const day of content.badLinks.keys()) {
            if ((day + 1) * DAY_MS <= oldest) {
                content.badLinks.delete(day);
                this.changed = true;
            }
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
    for (const key of ['code', 'stateId', 'value', 'reason'] as const) {
        const text = data[key];
        if (typeof text === 'string') {
            report[key] = text.substring(0, MAX_TEXT);
        }
    }
    return report;
}
