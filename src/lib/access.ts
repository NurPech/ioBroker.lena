import type { Guardrails, ShareItem, StateInfo } from './types';

/** Why a state is not shown to the guest */
export type HiddenReason = 'never-share' | 'pin-missing' | 'not-readable';

/** What a guest may do with one state of a share */
export type Access =
    | { visible: false; reason: HiddenReason }
    | {
          visible: true;
          /** If the guest may change the state */
          writable: boolean;
          /** If the guest has to enter an action PIN to change the state */
          pinRequired: boolean;
          /** If the current value may be shown */
          readable: boolean;
          /** Type of the state */
          type: ioBroker.CommonType | undefined;
          /** Lowest value the guest may set, only for numbers */
          min?: number;
          /** Highest value the guest may set, only for numbers */
          max?: number;
          /** Allowed values as strings, if the state has a list of values */
          allowed?: string[];
      };

/** Result of the check of a value the guest wants to set */
export type WriteCheck = { ok: true; value: boolean | number | string } | { ok: false; reason: string };

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Reads the guardrails of a state from its `common.custom`. A value that is present but not valid is treated as
 * "never share", because a broken limit must not open anything.
 *
 * @param custom The `common.custom` of the state object
 * @param namespace The namespace of the LUNA instance, e.g. `luna.0`
 */
export function parseGuardrails(custom: unknown, namespace: string): Guardrails {
    const none: Guardrails = { neverShare: false, requirePin: false };
    if (custom === null || typeof custom !== 'object') {
        return none;
    }
    const raw = (custom as Record<string, unknown>)[namespace];
    if (raw === undefined || raw === null) {
        return none;
    }
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        return { neverShare: true, requirePin: false };
    }
    const { neverShare, min, max, requirePin } = raw as Record<string, unknown>;
    const isFlag = (v: unknown): boolean => v === undefined || v === null || typeof v === 'boolean';
    const isLimit = (v: unknown): boolean => v === undefined || v === null || v === '' || isFiniteNumber(v);
    if (!isFlag(neverShare) || !isFlag(requirePin) || !isLimit(min) || !isLimit(max)) {
        return { neverShare: true, requirePin: false };
    }
    const result: Guardrails = { neverShare: neverShare === true, requirePin: requirePin === true };
    if (isFiniteNumber(min)) {
        result.min = min;
    }
    if (isFiniteNumber(max)) {
        result.max = max;
    }
    return result;
}

/**
 * The keys of `common.states`, if it is a list of values, else `undefined`
 *
 * @param states The `common.states` of the state
 */
function allowedValues(states: unknown): string[] | undefined {
    if (states !== null && typeof states === 'object' && !Array.isArray(states)) {
        const keys = Object.keys(states);
        return keys.length ? keys : undefined;
    }
    return undefined;
}

/**
 * Works out what a guest may do with a state of a share. Combines the rules of the share, the guardrails of the
 * owner and the properties of the state. The strictest limit always wins.
 *
 * @param item The state in the share
 * @param guard The guardrails at the state
 * @param info The `common` of the state
 */
export function resolveAccess(item: ShareItem, guard: Guardrails, info: StateInfo): Access {
    if (guard.neverShare) {
        return { visible: false, reason: 'never-share' };
    }
    const wantsWrite = item.mode === 'write';
    if (wantsWrite && guard.requirePin && !item.pinHash) {
        return { visible: false, reason: 'pin-missing' };
    }
    const readable = info.read !== false;
    if (!wantsWrite && !readable) {
        return { visible: false, reason: 'not-readable' };
    }

    const type = info.type;
    const allowed = allowedValues(info.states);
    const mins = [item.min, guard.min, info.min].filter(isFiniteNumber);
    const maxs = [item.max, guard.max, info.max].filter(isFiniteNumber);
    const min = mins.length ? Math.max(...mins) : undefined;
    const max = maxs.length ? Math.min(...maxs) : undefined;
    const rangeEmpty = min !== undefined && max !== undefined && min > max;

    let typeSupported = false;
    if (type === 'boolean' || type === 'number') {
        typeSupported = true;
    } else if (type === 'string') {
        // free text is never written by a guest, only values from a list
        typeSupported = allowed !== undefined;
    }

    const writable = wantsWrite && info.write !== false && typeSupported && !rangeEmpty;
    const access: Access = {
        visible: true,
        writable,
        pinRequired: writable && (guard.requirePin || !!item.pinHash),
        readable,
        type,
    };
    if (type === 'number') {
        if (min !== undefined) {
            access.min = min;
        }
        if (max !== undefined) {
            access.max = max;
        }
    }
    if (allowed) {
        access.allowed = allowed;
    }
    return access;
}

/**
 * Checks a value the guest wants to set. The value must already have the right type, nothing is converted.
 *
 * @param access Result of `resolveAccess()`
 * @param value The value from the request
 */
export function checkWrite(access: Access, value: unknown): WriteCheck {
    if (!access.visible || !access.writable) {
        return { ok: false, reason: 'not-writable' };
    }
    if (access.type === 'boolean') {
        return typeof value === 'boolean' ? { ok: true, value } : { ok: false, reason: 'wrong-type' };
    }
    if (access.type === 'number') {
        if (!isFiniteNumber(value)) {
            return { ok: false, reason: 'wrong-type' };
        }
        if (access.allowed && !access.allowed.includes(String(value))) {
            return { ok: false, reason: 'not-allowed' };
        }
        if ((access.min !== undefined && value < access.min) || (access.max !== undefined && value > access.max)) {
            return { ok: false, reason: 'out-of-range' };
        }
        return { ok: true, value };
    }
    if (access.type === 'string') {
        if (typeof value !== 'string') {
            return { ok: false, reason: 'wrong-type' };
        }
        return access.allowed?.includes(value) ? { ok: true, value } : { ok: false, reason: 'not-allowed' };
    }
    return { ok: false, reason: 'not-writable' };
}
