/** A share as the adapter reports it (no hashes, no secrets) */
export interface ShareSummary {
    id: string;
    name: string;
    createdAt: number;
    expiresAt: number;
    revoked: boolean;
    status: 'active' | 'expired' | 'revoked';
    codes: { id: string; name: string }[];
    items: { id: string; mode: 'read' | 'write'; min?: number; max?: number; pin: boolean }[];
}

/** What the dialog sends for one state */
export interface ItemDraft {
    id: string;
    mode: 'read' | 'write';
    /** Text of the field, empty = no limit */
    min: string;
    max: string;
    /** The share has a PIN for this state already */
    hasPin: boolean;
    /** A new PIN, empty = leave it as it is */
    newPin: string;
    /** Remove the PIN that is set */
    removePin: boolean;
}

/** What the dialog sends for one login code */
export interface CodeDraft {
    /** Set for a code that exists already */
    id?: string;
    name: string;
    /** A new code, empty = leave it as it is (only for existing codes) */
    code: string;
}

/** Answer of `listShares` */
export interface ListAnswer {
    shares: ShareSummary[];
    problems: string[];
}

/** Answer of `getLog` */
export interface LogAnswer {
    entries: LogEntry[];
}

/** One line of the log */
export interface LogEntry {
    ts: number;
    event: 'set' | 'refused' | 'wrong-code' | 'wrong-pin' | 'blocked' | 'bad-link';
    ip: string;
    shareId?: string;
    /** Name of the share */
    share?: string;
    code?: string;
    stateId?: string;
    name?: string;
    from?: string;
    value?: string;
    reason?: string;
    count?: number;
}

/** Every command can answer with an error */
export interface ErrorAnswer {
    error: string;
}

/**
 * Tells if an answer of the adapter is an error
 *
 * @param answer What `sendTo` returned
 */
export function isError(answer: unknown): answer is ErrorAnswer {
    return !!answer && typeof answer === 'object' && typeof (answer as ErrorAnswer).error === 'string';
}

/**
 * Makes the messages for the items of a share
 *
 * @param items The items of the dialog
 */
export function itemsToMessage(items: ItemDraft[]): Record<string, unknown>[] {
    return items.map(item => {
        const entry: Record<string, unknown> = { id: item.id, mode: item.mode };
        if (item.min.trim() !== '') {
            entry.min = Number(item.min.replace(',', '.'));
        }
        if (item.max.trim() !== '') {
            entry.max = Number(item.max.replace(',', '.'));
        }
        if (item.mode === 'write') {
            if (item.newPin) {
                entry.pin = item.newPin;
            } else if (item.removePin) {
                entry.pin = null;
            }
        }
        return entry;
    });
}

/**
 * Makes the messages for the login codes of a share
 *
 * @param codes The codes of the dialog
 */
export function codesToMessage(codes: CodeDraft[]): Record<string, unknown>[] {
    return codes.map(code => ({
        ...(code.id ? { id: code.id } : {}),
        name: code.name,
        ...(code.code ? { code: code.code } : {}),
    }));
}

/**
 * Makes the link a guest opens. The secret goes behind the `#`, so it is never sent to a server by the browser.
 *
 * @param base Address of the web instance, e.g. `https://home.example.org:8082`
 * @param token Secret of the share
 */
export function buildLink(base: string, token: string): string {
    return `${base.replace(/\/+$/, '')}/lena/#${token}`;
}

/**
 * Tells if a link is without encryption
 *
 * @param base Address of the web instance
 */
export function isInsecure(base: string): boolean {
    return /^http:\/\//i.test(base);
}
