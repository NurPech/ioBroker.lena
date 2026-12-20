import { parseGuardrails } from './access';
import type { ObjectInfo } from './backend';
import { createSecret, hashCode, hashSecret, isValidCode } from './secrets';
import { buildToken, getShareStatus, type ShareStatus } from './shares';
import type { PersonalCode, Share, ShareItem } from './types';

/** Most items in one share */
export const MAX_ITEMS = 200;
/** Most login codes in one share */
export const MAX_CODES = 20;

/** A share as the admin sees it: no hashes */
export interface ShareSummary {
    /** ID of the share */
    id: string;
    /** Name of the share */
    name: string;
    /** Creation time in ms since epoch */
    createdAt: number;
    /** Expiry time in ms since epoch */
    expiresAt: number;
    /** If the owner has switched the share off */
    revoked: boolean;
    /** `active`, `expired` or `revoked` */
    status: ShareStatus;
    /** The login codes, without the codes */
    codes: { id: string; name: string }[];
    /** The states of the share, `pin` tells if an action PIN is set */
    items: { id: string; mode: 'read' | 'write'; min?: number; max?: number; pin: boolean }[];
}

/** A failed operation, `error` is meant for the person in the admin */
export interface Failure {
    /** What went wrong */
    error: string;
}

/**
 * Takes a share apart for the admin
 *
 * @param share The share
 * @param now Current time in ms since epoch
 */
export function summarize(share: Share, now: number): ShareSummary {
    return {
        id: share.id,
        name: share.name,
        createdAt: share.createdAt,
        expiresAt: share.expiresAt,
        revoked: share.revoked,
        status: getShareStatus(share, now),
        codes: share.codes.map(c => ({ id: c.id, name: c.name })),
        items: share.items.map(i => ({
            id: i.id,
            mode: i.mode,
            ...(i.min !== undefined ? { min: i.min } : {}),
            ...(i.max !== undefined ? { max: i.max } : {}),
            pin: !!i.pinHash,
        })),
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === '';
}

function parseName(value: unknown): string | Failure {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || name.length > 100) {
        return { error: 'The name must have 1 to 100 characters' };
    }
    return name;
}

function parseExpiry(value: unknown): number | Failure {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return { error: 'The expiry must be a time in ms since epoch' };
    }
    return Math.floor(value);
}

/**
 * Makes the items of a share from the input of the admin. An item without `pin` keeps the PIN it had, `pin: null`
 * removes it, a text sets a new one. A PIN on an item that only reads is dropped, nothing is asked there.
 *
 * @param raw The items from the message
 * @param existing The items the share has now
 */
export async function parseItems(raw: unknown, existing: readonly ShareItem[] = []): Promise<ShareItem[] | Failure> {
    if (!Array.isArray(raw) || raw.length > MAX_ITEMS) {
        return { error: `The items must be a list of at most ${MAX_ITEMS} entries` };
    }
    const items: ShareItem[] = [];
    const seen = new Set<string>();
    for (const entry of raw as unknown[]) {
        if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id || entry.id.length > 256) {
            return { error: 'Every item needs the ID of a state' };
        }
        if (seen.has(entry.id)) {
            return { error: `The state ${entry.id} is in the list twice` };
        }
        seen.add(entry.id);
        if (entry.mode !== 'read' && entry.mode !== 'write') {
            return { error: `The mode of ${entry.id} must be "read" or "write"` };
        }
        const item: ShareItem = { id: entry.id, mode: entry.mode };
        for (const key of ['min', 'max'] as const) {
            const value = entry[key];
            if (isEmpty(value)) {
                continue;
            }
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                return { error: `The ${key} of ${entry.id} must be a number` };
            }
            item[key] = value;
        }
        if (item.min !== undefined && item.max !== undefined && item.min > item.max) {
            return { error: `The minimum of ${entry.id} is higher than the maximum` };
        }
        if (entry.mode === 'write') {
            if (entry.pin === undefined) {
                const old = existing.find(i => i.id === entry.id);
                if (old?.pinHash) {
                    item.pinHash = old.pinHash;
                }
            } else if (entry.pin !== null && entry.pin !== '') {
                if (!isValidCode(entry.pin)) {
                    return { error: `The PIN of ${entry.id} must have 4 to 64 characters` };
                }
                item.pinHash = await hashCode(entry.pin);
            }
        }
        items.push(item);
    }
    return items;
}

/**
 * Makes the login codes of a share. An entry with an `id` is an existing code: it keeps its hash unless a new `code`
 * is given. An entry without `id` is new and needs a `code`. Codes that are not in the list are removed.
 *
 * @param raw The codes from the message
 * @param existing The codes the share has now
 */
export async function parseCodes(
    raw: unknown,
    existing: readonly PersonalCode[] = [],
): Promise<PersonalCode[] | Failure> {
    if (!Array.isArray(raw) || raw.length > MAX_CODES) {
        return { error: `The login codes must be a list of at most ${MAX_CODES} entries` };
    }
    const codes: PersonalCode[] = [];
    for (const entry of raw as unknown[]) {
        const name = isRecord(entry) ? parseName(entry.name) : { error: 'Every login code needs a name' };
        if (typeof name !== 'string' || !isRecord(entry)) {
            return { error: 'Every login code needs a name of 1 to 100 characters' };
        }
        const old = typeof entry.id === 'string' ? existing.find(c => c.id === entry.id) : undefined;
        if (typeof entry.id === 'string' && !old) {
            return { error: 'A login code in the list does not exist (any more)' };
        }
        if (old && isEmpty(entry.code)) {
            codes.push({ id: old.id, name, hash: old.hash });
        } else if (isValidCode(entry.code)) {
            const id = old ? old.id : createSecret().substring(0, 8);
            codes.push({ id, name, hash: await hashCode(entry.code) });
        } else {
            return { error: `The login code of ${name} must have 4 to 64 characters` };
        }
    }
    if (new Set(codes.map(c => c.id)).size !== codes.length) {
        return { error: 'A login code is in the list twice' };
    }
    return codes;
}

function makeId(name: string, taken: readonly Share[]): string {
    const slug =
        name
            .normalize('NFKD')
            .replace(/[^A-Za-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .substring(0, 20)
            .toLowerCase() || 'share';
    for (;;) {
        const id = `${slug}-${createSecret()
            .substring(0, 6)
            .replace(/[^A-Za-z0-9]/g, 'x')}`;
        if (!taken.some(s => s.id === id)) {
            return id;
        }
    }
}

/** What the admin sends to create a share */
export interface CreateInput {
    /** Name of the share */
    name?: unknown;
    /** Expiry in ms since epoch */
    expiresAt?: unknown;
    /** The states */
    items?: unknown;
    /** The login codes */
    codes?: unknown;
}

/**
 * Creates a share and the secret of its link. The secret is only returned here, it is not stored.
 *
 * @param shares The shares that exist
 * @param input What the admin sent
 * @param now Current time in ms since epoch
 */
export async function createShare(
    shares: readonly Share[],
    input: CreateInput,
    now: number,
): Promise<{ shares: Share[]; share: Share; token: string } | Failure> {
    const name = parseName(input.name);
    if (typeof name !== 'string') {
        return name;
    }
    const expiresAt = parseExpiry(input.expiresAt);
    if (typeof expiresAt !== 'number') {
        return expiresAt;
    }
    if (expiresAt <= now) {
        return { error: 'The expiry must be in the future' };
    }
    const items = await parseItems(input.items ?? []);
    if ('error' in items) {
        return items;
    }
    const codes = await parseCodes(input.codes ?? []);
    if ('error' in codes) {
        return codes;
    }
    const secret = createSecret();
    const share: Share = {
        id: makeId(name, shares),
        name,
        createdAt: now,
        expiresAt,
        revoked: false,
        secretHash: hashSecret(secret),
        codes,
        items,
    };
    return { shares: [...shares, share], share, token: buildToken(share.id, secret) };
}

/** What the admin sends to change a share. What is missing stays as it is. */
export interface UpdateInput {
    /** New name */
    name?: unknown;
    /** New expiry in ms since epoch */
    expiresAt?: unknown;
    /** Switch the share off or on */
    revoked?: unknown;
    /** The complete new list of items */
    items?: unknown;
    /** The complete new list of login codes */
    codes?: unknown;
}

/**
 * Changes a share
 *
 * @param shares The shares that exist
 * @param id ID of the share
 * @param patch What the admin sent
 */
export async function updateShare(
    shares: readonly Share[],
    id: string,
    patch: UpdateInput,
): Promise<{ shares: Share[]; share: Share } | Failure> {
    const old = shares.find(s => s.id === id);
    if (!old) {
        return { error: 'The share does not exist' };
    }
    const share: Share = { ...old };
    if (patch.name !== undefined) {
        const name = parseName(patch.name);
        if (typeof name !== 'string') {
            return name;
        }
        share.name = name;
    }
    if (patch.expiresAt !== undefined) {
        const expiresAt = parseExpiry(patch.expiresAt);
        if (typeof expiresAt !== 'number') {
            return expiresAt;
        }
        share.expiresAt = expiresAt;
    }
    if (patch.revoked !== undefined) {
        if (typeof patch.revoked !== 'boolean') {
            return { error: 'revoked must be true or false' };
        }
        share.revoked = patch.revoked;
    }
    if (patch.items !== undefined) {
        const items = await parseItems(patch.items, old.items);
        if ('error' in items) {
            return items;
        }
        share.items = items;
    }
    if (patch.codes !== undefined) {
        const codes = await parseCodes(patch.codes, old.codes);
        if ('error' in codes) {
            return codes;
        }
        share.codes = codes;
    }
    return { shares: shares.map(s => (s.id === id ? share : s)), share };
}

/**
 * Gives a share a new secret. The old link stops working at once.
 *
 * @param shares The shares that exist
 * @param id ID of the share
 */
export function rotateSecret(
    shares: readonly Share[],
    id: string,
): { shares: Share[]; share: Share; token: string } | Failure {
    const old = shares.find(s => s.id === id);
    if (!old) {
        return { error: 'The share does not exist' };
    }
    const secret = createSecret();
    const share: Share = { ...old, secretHash: hashSecret(secret) };
    return { shares: shares.map(s => (s.id === id ? share : s)), share, token: buildToken(id, secret) };
}

/**
 * Deletes a share
 *
 * @param shares The shares that exist
 * @param id ID of the share
 */
export function deleteShare(shares: readonly Share[], id: string): { shares: Share[] } | Failure {
    if (!shares.some(s => s.id === id)) {
        return { error: 'The share does not exist' };
    }
    return { shares: shares.filter(s => s.id !== id) };
}

/**
 * Checks the items of a share against the objects they point to, so the admin hears about a problem now and not
 * when a guest finds a device missing. The server enforces the same rules when a guest asks.
 *
 * @param items The items of the share
 * @param namespace Namespace of the LUNA instance, the key of the guardrails
 * @param getObject Reads an object
 */
export async function checkItems(
    items: readonly ShareItem[],
    namespace: string,
    getObject: (id: string) => Promise<ObjectInfo | null>,
): Promise<string[]> {
    const problems: string[] = [];
    for (const item of items) {
        const obj = await getObject(item.id);
        if (!obj || obj.type !== 'state') {
            problems.push(`${item.id} is not a state that exists`);
            continue;
        }
        const guard = parseGuardrails(obj.common.custom, namespace);
        if (guard.neverShare) {
            problems.push(`${item.id} must never be shared (see its LUNA settings)`);
        } else if (item.mode === 'write' && guard.requirePin && !item.pinHash) {
            problems.push(`${item.id} needs an action PIN (see its LUNA settings)`);
        }
    }
    return problems;
}

const SHARE_WORD: Partial<Record<string, string>> = { en: 'Share', de: 'Freigabe' };

/**
 * The places where LUNA uses states, for the message `getStateUsages`
 *
 * @param shares The shares
 * @param request What admin asked for
 * @param request.ids Only the usages of these IDs
 * @param request.lang Language of the texts
 * @param instance The LUNA instance, e.g. `luna.0`
 * @param now Current time in ms since epoch
 */
export function usagesOf(
    shares: readonly Share[],
    request: { ids?: string[]; lang?: string },
    instance: string,
    now: number,
): {
    version: 1;
    usages: {
        id: string;
        access: ('read' | 'write')[];
        where: string[];
        objectId: string;
        link: string;
        active: boolean;
    }[];
} {
    const wanted = Array.isArray(request.ids) ? new Set(request.ids) : null;
    const word = SHARE_WORD[request.lang ?? 'en'] ?? SHARE_WORD.en;
    const usages = [];
    for (const share of shares) {
        for (const item of share.items) {
            if (wanted && !wanted.has(item.id)) {
                continue;
            }
            usages.push({
                id: item.id,
                access:
                    item.mode === 'write'
                        ? (['read', 'write'] as ('read' | 'write')[])
                        : (['read'] as ('read' | 'write')[]),
                where: [`${word} "${share.name}"`],
                objectId: `${instance}.shares`,
                link: `#tab-instances/config/system.adapter.${instance}`,
                active: getShareStatus(share, now) === 'active',
            });
        }
    }
    return { version: 1, usages };
}
