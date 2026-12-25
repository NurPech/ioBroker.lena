import type { StateInfo } from './types';

/** The parts of an object that LENA looks at */
export interface ObjectInfo {
    /** Type of the object, only `state` can be shared */
    type: string;
    /** The parts of `common` that decide what a guest sees and may do */
    common: StateInfo & {
        /** Name, a string or an object with one text per language */
        name?: unknown;
        /** Role of the state */
        role?: string;
        /** Unit of the state */
        unit?: string;
        /** `common.custom`, where the guardrails are */
        custom?: unknown;
    };
    /** `native` of the object */
    native: Record<string, unknown>;
}

/** A state value as the guest gets it */
export interface StateValue {
    /** The value */
    val: unknown;
    /** Time of the last change in ms since epoch */
    ts: number;
    /** `false` for a command that nobody has confirmed yet */
    ack: boolean;
}

/** Everything the guest API needs from ioBroker. The tests use a fake of it. */
export interface Backend {
    /** Logger */
    log: ioBroker.Logger;
    /**
     * Reads an object
     *
     * @param id ID of the object
     */
    getObject(id: string): Promise<ObjectInfo | null>;
    /**
     * Reads a state
     *
     * @param id ID of the state
     */
    getState(id: string): Promise<StateValue | null>;
    /**
     * Writes a command to a state, so `ack` is `false`
     *
     * @param id ID of the state
     * @param val The value
     */
    setState(id: string, val: boolean | number | string): Promise<void>;
    /**
     * Subscribes to the changes of a state. They arrive at `GuestApi.onStateChange()`.
     *
     * @param id ID of the state
     */
    subscribe(id: string): Promise<void>;
    /**
     * Ends a subscription
     *
     * @param id ID of the state
     */
    unsubscribe(id: string): Promise<void>;
    /**
     * Subscribes to the changes of an object. They arrive at the extension's `objectChange()`.
     *
     * @param id ID of the object
     */
    subscribeObject(id: string): Promise<void>;
    /**
     * Sends something for the log to the LENA instance, without waiting for an answer
     *
     * @param instance The LENA instance, e.g. `lena.0`
     * @param command The command
     * @param message Its message
     */
    report(instance: string, command: 'logEvent' | 'logBadLinks', message: object): void;
    /**
     * Starts a timer
     *
     * @param callback Called when the time is over
     * @param ms Time in ms
     */
    setTimeout: (callback: () => void, ms: number) => unknown;
    /**
     * Stops a timer
     *
     * @param timer What `setTimeout()` returned
     */
    clearTimeout(timer: unknown): void;
    /**
     * Starts a repeating timer
     *
     * @param callback Called every time
     * @param ms Time in ms
     */
    setInterval: (callback: () => void, ms: number) => unknown;
    /**
     * Stops a repeating timer
     *
     * @param timer What `setInterval()` returned
     */
    clearInterval(timer: unknown): void;
}

const COMMON_TYPES: readonly string[] = ['boolean', 'number', 'string', 'object', 'array', 'mixed', 'file'];

function pickString(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}

function pickNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function pickBoolean(value: unknown): boolean | undefined {
    return typeof value === 'boolean' ? value : undefined;
}

/**
 * Takes the parts of an object that LENA uses and drops the rest, so nothing unexpected is passed on
 *
 * @param obj An object from ioBroker
 * @param obj.type Type of the object
 * @param obj.common `common` of the object
 * @param obj.native `native` of the object
 */
export function toObjectInfo(obj: { type?: unknown; common?: unknown; native?: unknown }): ObjectInfo {
    const common = (obj.common ?? {}) as Record<string, unknown>;
    const type = pickString(common.type);
    const info: ObjectInfo = {
        type: typeof obj.type === 'string' ? obj.type : '',
        common: {
            name: common.name,
            custom: common.custom,
            states: common.states as StateInfo['states'],
        },
        native: (obj.native ?? {}) as Record<string, unknown>,
    };
    if (type && COMMON_TYPES.includes(type)) {
        info.common.type = type as ioBroker.CommonType;
    }
    const read = pickBoolean(common.read);
    const write = pickBoolean(common.write);
    const min = pickNumber(common.min);
    const max = pickNumber(common.max);
    const role = pickString(common.role);
    const unit = pickString(common.unit);
    if (read !== undefined) {
        info.common.read = read;
    }
    if (write !== undefined) {
        info.common.write = write;
    }
    if (min !== undefined) {
        info.common.min = min;
    }
    if (max !== undefined) {
        info.common.max = max;
    }
    if (role !== undefined) {
        info.common.role = role;
    }
    if (unit !== undefined) {
        info.common.unit = unit;
    }
    return info;
}

/**
 * The backend that talks to ioBroker through the adapter object of the web instance
 *
 * @param adapter The adapter object that `web` hands to the extension
 */
export function createAdapterBackend(adapter: ioBroker.Adapter): Backend {
    return {
        log: adapter.log,
        async getObject(id) {
            const obj = await adapter.getForeignObjectAsync(id);
            return obj ? toObjectInfo(obj) : null;
        },
        async getState(id) {
            const state = await adapter.getForeignStateAsync(id);
            return state ? { val: state.val, ts: state.ts, ack: state.ack } : null;
        },
        async setState(id, val) {
            await adapter.setForeignStateAsync(id, { val, ack: false });
        },
        async subscribe(id) {
            await adapter.subscribeForeignStatesAsync(id);
        },
        async unsubscribe(id) {
            await adapter.unsubscribeForeignStatesAsync(id);
        },
        async subscribeObject(id) {
            await adapter.subscribeForeignObjectsAsync(id);
        },
        report(instance, command, message) {
            adapter.sendTo(instance, command, message);
        },
        setTimeout: (callback, ms) => adapter.setTimeout(callback, ms),
        clearTimeout: timer => adapter.clearTimeout(timer as ioBroker.Timeout | undefined),
        setInterval: (callback, ms) => adapter.setInterval(callback, ms),
        clearInterval: timer => adapter.clearInterval(timer as ioBroker.Interval | undefined),
    };
}
