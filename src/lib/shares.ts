import { hashSecret, verifySecret } from './secrets';
import type { PersonalCode, Share, ShareItem } from './types';

/** Allowed characters of an ID of a share */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** State of a share at a given time */
export type ShareStatus = 'active' | 'expired' | 'revoked';

/**
 * If a share works right now. Revoked wins over expired.
 *
 * @param share The share
 * @param now Current time in ms since epoch
 */
export function getShareStatus(share: Pick<Share, 'revoked' | 'expiresAt'>, now: number): ShareStatus {
    if (share.revoked) {
        return 'revoked';
    }
    return now >= share.expiresAt ? 'expired' : 'active';
}

/**
 * The token of a link has the form `<shareId>.<secret>`
 *
 * @param shareId ID of the share
 * @param secret Secret of the link
 */
export function buildToken(shareId: string, secret: string): string {
    return `${shareId}.${secret}`;
}

/**
 * Splits a token into the ID of the share and the secret
 *
 * @param token The token from the request
 */
export function parseToken(token: unknown): { shareId: string; secret: string } | null {
    if (typeof token !== 'string' || token.length > 256) {
        return null;
    }
    const dot = token.indexOf('.');
    if (dot < 1) {
        return null;
    }
    const shareId = token.substring(0, dot);
    const secret = token.substring(dot + 1);
    return ID_PATTERN.test(shareId) && /^[A-Za-z0-9_-]{16,}$/.test(secret) ? { shareId, secret } : null;
}

/** Hash that is checked when the share does not exist, so the time does not show which IDs exist */
const DUMMY_HASH = hashSecret('lena-dummy');

/**
 * Finds the share a token belongs to. Returns `null` for an unknown share, a wrong secret, a revoked share and an
 * expired share, the caller must not tell the guest which one it was.
 *
 * @param shares All shares
 * @param token The token from the request
 * @param now Current time in ms since epoch
 */
export function authenticate(shares: readonly Share[], token: unknown, now: number): Share | null {
    const parsed = parseToken(token);
    if (!parsed) {
        return null;
    }
    const share = shares.find(s => s.id === parsed.shareId);
    const secretOk = verifySecret(parsed.secret, share ? share.secretHash : DUMMY_HASH);
    if (!share || !secretOk || getShareStatus(share, now) !== 'active') {
        return null;
    }
    return share;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeItem(raw: unknown): ShareItem | null {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || (raw.mode !== 'read' && raw.mode !== 'write')) {
        return null;
    }
    const item: ShareItem = { id: raw.id, mode: raw.mode };
    for (const key of ['min', 'max'] as const) {
        const value = raw[key];
        if (typeof value === 'number' && Number.isFinite(value)) {
            item[key] = value;
        } else if (value !== undefined && value !== null && value !== '') {
            // a limit that cannot be read must not be dropped, the item is dropped instead
            return null;
        }
    }
    if (typeof raw.pinHash === 'string' && raw.pinHash) {
        item.pinHash = raw.pinHash;
    } else if (raw.pinHash !== undefined && raw.pinHash !== null && raw.pinHash !== '') {
        return null;
    }
    return item;
}

function normalizeCode(raw: unknown): PersonalCode | null {
    if (
        !isRecord(raw) ||
        typeof raw.id !== 'string' ||
        typeof raw.name !== 'string' ||
        typeof raw.hash !== 'string' ||
        !raw.id ||
        !raw.hash
    ) {
        return null;
    }
    return { id: raw.id, name: raw.name, hash: raw.hash };
}

/**
 * Turns the shares from the configuration into valid ones. The configuration is edited by hand and by the admin,
 * so nothing is trusted. A share that is not valid is dropped completely and reported, it never ends up half open.
 * Items with unreadable limits and codes that are not valid are dropped, but the share keeps working.
 *
 * @param raw The value of `native.shares`
 */
export function normalizeShares(raw: unknown): { shares: Share[]; errors: string[] } {
    const shares: Share[] = [];
    const errors: string[] = [];
    if (raw === undefined || raw === null) {
        return { shares, errors };
    }
    if (!Array.isArray(raw)) {
        return { shares, errors: ['shares is not a list'] };
    }
    const seen = new Set<string>();
    raw.forEach((entry: unknown, index: number) => {
        if (!isRecord(entry)) {
            errors.push(`share #${index} is not an object`);
            return;
        }
        const label = typeof entry.id === 'string' ? entry.id : `#${index}`;
        if (typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id)) {
            errors.push(`share ${label}: invalid id`);
        } else if (seen.has(entry.id)) {
            errors.push(`share ${label}: duplicate id`);
        } else if (typeof entry.secretHash !== 'string' || !/^[0-9a-f]{64}$/i.test(entry.secretHash)) {
            errors.push(`share ${label}: invalid secretHash`);
        } else if (typeof entry.expiresAt !== 'number' || !Number.isFinite(entry.expiresAt)) {
            errors.push(`share ${label}: invalid expiresAt`);
        } else if (entry.revoked !== undefined && typeof entry.revoked !== 'boolean') {
            errors.push(`share ${label}: invalid revoked`);
        } else {
            const items = (Array.isArray(entry.items) ? entry.items : []).flatMap((i: unknown) => {
                const item = normalizeItem(i);
                if (!item) {
                    errors.push(`share ${label}: an item was dropped because it is not valid`);
                }
                return item ? [item] : [];
            });
            const rawCodes: unknown[] = Array.isArray(entry.codes) ? entry.codes : [];
            const codes = rawCodes.flatMap(c => {
                const code = normalizeCode(c);
                return code ? [code] : [];
            });
            if (codes.length !== rawCodes.length) {
                // Dropping a code would make the share easier to open, so the share is dropped instead
                errors.push(`share ${label}: invalid login code`);
                return;
            }
            seen.add(entry.id);
            shares.push({
                id: entry.id,
                name: typeof entry.name === 'string' ? entry.name : entry.id,
                createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
                expiresAt: entry.expiresAt,
                revoked: entry.revoked === true,
                secretHash: entry.secretHash.toLowerCase(),
                codes,
                items,
            });
        }
    });
    return { shares, errors };
}
