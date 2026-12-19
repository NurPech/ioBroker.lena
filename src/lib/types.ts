/** Whether a guest may only see a state or also change it */
export type ShareMode = 'read' | 'write';

/** One state that is part of a share, with the rules that apply to this share only */
export interface ShareItem {
    /** ID of the state, e.g. `hm-rpc.0.ABC123.1.SET_TEMPERATURE` */
    id: string;
    /** Whether the guest may only read the state or also write it */
    mode: ShareMode;
    /** Lowest value the guest may set, only for numbers */
    min?: number;
    /** Highest value the guest may set, only for numbers */
    max?: number;
    /** Hash of the action PIN. If set, every change of the state needs this PIN */
    pinHash?: string;
}

/** A personal login code, one per person, that is asked when the share is opened */
export interface PersonalCode {
    /** ID of the code, unique within the share */
    id: string;
    /** Name of the person, shown to the owner only */
    name: string;
    /** Hash of the code, see `hashCode()` */
    hash: string;
}

/** A share, the thing a link points to */
export interface Share {
    /** Stable ID, the first part of the link token */
    id: string;
    /** Name for the owner, e.g. "Guests in July" */
    name: string;
    /** Creation time in ms since epoch */
    createdAt: number;
    /** Time in ms since epoch after which the share does not work any more */
    expiresAt: number;
    /** If the owner has switched the share off */
    revoked: boolean;
    /** SHA-256 of the secret of the link, as hex. The secret itself is never stored */
    secretHash: string;
    /** Personal login codes. If the list is not empty, the guest must enter one of them */
    codes: PersonalCode[];
    /** The states of the share */
    items: ShareItem[];
}

/**
 * Limits that the owner sets at a state itself (`common.custom.<namespace>`).
 * No share can go beyond them.
 */
export interface Guardrails {
    /** The state must never be shared */
    neverShare: boolean;
    /** Lowest value that may be set, whatever a share says */
    min?: number;
    /** Highest value that may be set, whatever a share says */
    max?: number;
    /** Every change needs an action PIN. A share that does not have one for this state does not show it */
    requirePin: boolean;
}

/** The parts of `common` of a state that decide what a guest may do */
export type StateInfo = Partial<Pick<ioBroker.StateCommon, 'type' | 'read' | 'write' | 'min' | 'max' | 'states'>>;
