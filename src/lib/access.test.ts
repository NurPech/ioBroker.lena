import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { checkWrite, parseGuardrails, resolveAccess } from './access';
import type { Guardrails, ShareItem } from './types';

const open: Guardrails = { neverShare: false, requirePin: false };

describe('parseGuardrails', () => {
    it('allows everything without custom data', () => {
        assert.deepEqual(parseGuardrails(undefined, 'luna.0'), open);
        assert.deepEqual(parseGuardrails({}, 'luna.0'), open);
        assert.deepEqual(parseGuardrails({ 'history.0': { enabled: true } }, 'luna.0'), open);
    });

    it('reads the limits of the own instance only', () => {
        const custom = {
            'luna.0': { neverShare: false, min: 16, max: 26, requirePin: true },
            'luna.1': { neverShare: true },
        };
        assert.deepEqual(parseGuardrails(custom, 'luna.0'), { neverShare: false, requirePin: true, min: 16, max: 26 });
    });

    it('treats empty limits from the admin as not set', () => {
        assert.deepEqual(parseGuardrails({ 'luna.0': { min: '', max: null } }, 'luna.0'), open);
    });

    it('does not share a state whose limits are broken', () => {
        for (const broken of [
            'yes',
            5,
            [],
            { neverShare: 'true' },
            { min: 'abc' },
            { max: Infinity },
            { requirePin: 1 },
        ]) {
            assert.equal(parseGuardrails({ 'luna.0': broken }, 'luna.0').neverShare, true, JSON.stringify(broken));
        }
    });
});

describe('resolveAccess', () => {
    const thermostat = { type: 'number', read: true, write: true, min: 5, max: 30 } as const;
    const writeItem = (extra: Partial<ShareItem> = {}): ShareItem => ({ id: 'x.y', mode: 'write', ...extra });

    it('hides a state that must never be shared', () => {
        assert.deepEqual(resolveAccess(writeItem(), { ...open, neverShare: true }, thermostat), {
            visible: false,
            reason: 'never-share',
        });
    });

    it('hides a state that needs a PIN when the share has none', () => {
        const access = resolveAccess(writeItem(), { ...open, requirePin: true }, thermostat);
        assert.deepEqual(access, { visible: false, reason: 'pin-missing' });
    });

    it('shows a state that needs a PIN when the share has one', () => {
        const access = resolveAccess(writeItem({ pinHash: 'h' }), { ...open, requirePin: true }, thermostat);
        assert.ok(access.visible && access.writable && access.pinRequired);
    });

    it('does not ask for a PIN to look at a state that needs one to change', () => {
        const access = resolveAccess({ id: 'x.y', mode: 'read' }, { ...open, requirePin: true }, thermostat);
        assert.ok(access.visible && !access.writable && !access.pinRequired);
    });

    it('asks for a PIN when the share has one, even without requirePin', () => {
        const access = resolveAccess(writeItem({ pinHash: 'h' }), open, thermostat);
        assert.ok(access.visible && access.pinRequired);
    });

    it('uses the strictest limits of share, guardrails and state', () => {
        const access = resolveAccess(writeItem({ min: 19, max: 23 }), { ...open, min: 16, max: 26 }, thermostat);
        assert.ok(access.visible);
        assert.equal(access.type === 'number' && access.min, 19);
        assert.equal(access.type === 'number' && access.max, 23);
        const wide = resolveAccess(writeItem({ min: 0, max: 100 }), { ...open, min: 16, max: 26 }, thermostat);
        assert.ok(wide.visible && wide.min === 16 && wide.max === 26);
        const stateOnly = resolveAccess(writeItem({ min: 0, max: 100 }), open, thermostat);
        assert.ok(stateOnly.visible && stateOnly.min === 5 && stateOnly.max === 30);
    });

    it('does not let a share that only reads write', () => {
        const access = resolveAccess({ id: 'x.y', mode: 'read' }, open, thermostat);
        assert.ok(access.visible && !access.writable);
    });

    it('does not let a guest write a state that is not writable', () => {
        const access = resolveAccess(writeItem(), open, { ...thermostat, write: false });
        assert.ok(access.visible && !access.writable);
    });

    it('does not let a guest write when the limits do not leave a value', () => {
        const access = resolveAccess(writeItem({ min: 25 }), { ...open, max: 20 }, thermostat);
        assert.ok(access.visible && !access.writable);
    });

    it('does not let a guest write free text or unknown types', () => {
        assert.ok(!(resolveAccess(writeItem(), open, { type: 'string' }) as { writable: boolean }).writable);
        assert.ok(!(resolveAccess(writeItem(), open, { type: 'object' }) as { writable: boolean }).writable);
        assert.ok(!(resolveAccess(writeItem(), open, {}) as { writable: boolean }).writable);
    });

    it('hides a read-only share of a state that cannot be read', () => {
        const access = resolveAccess({ id: 'x.y', mode: 'read' }, open, { type: 'boolean', read: false });
        assert.deepEqual(access, { visible: false, reason: 'not-readable' });
    });
});

describe('checkWrite', () => {
    const item = (extra: Partial<ShareItem> = {}): ShareItem => ({ id: 'x.y', mode: 'write', ...extra });

    it('accepts values inside the range and rejects values outside', () => {
        const access = resolveAccess(item({ min: 19, max: 23 }), open, { type: 'number' });
        assert.deepEqual(checkWrite(access, 21), { ok: true, value: 21 });
        assert.deepEqual(checkWrite(access, 19), { ok: true, value: 19 });
        assert.deepEqual(checkWrite(access, 23), { ok: true, value: 23 });
        assert.deepEqual(checkWrite(access, 18.9), { ok: false, reason: 'out-of-range' });
        assert.deepEqual(checkWrite(access, 23.1), { ok: false, reason: 'out-of-range' });
    });

    it('lets another share go lower', () => {
        const access = resolveAccess(item({ min: 18, max: 23 }), open, { type: 'number' });
        assert.deepEqual(checkWrite(access, 18), { ok: true, value: 18 });
    });

    it('does not convert types', () => {
        const number = resolveAccess(item(), open, { type: 'number' });
        for (const bad of ['21', null, undefined, NaN, Infinity, true, [21], {}]) {
            assert.equal(checkWrite(number, bad).ok, false, inspect(bad));
        }
        const bool = resolveAccess(item(), open, { type: 'boolean' });
        for (const bad of ['true', 1, 0, null]) {
            assert.equal(checkWrite(bool, bad).ok, false, inspect(bad));
        }
        assert.deepEqual(checkWrite(bool, true), { ok: true, value: true });
    });

    it('only accepts values from a list of values', () => {
        const states = { 0: 'off', 1: 'eco', 2: 'comfort' };
        const number = resolveAccess(item(), open, { type: 'number', states });
        assert.deepEqual(checkWrite(number, 2), { ok: true, value: 2 });
        assert.deepEqual(checkWrite(number, 3), { ok: false, reason: 'not-allowed' });
        const text = resolveAccess(item(), open, { type: 'string', states: { a: 'A', b: 'B' } });
        assert.deepEqual(checkWrite(text, 'a'), { ok: true, value: 'a' });
        assert.deepEqual(checkWrite(text, 'c'), { ok: false, reason: 'not-allowed' });
    });

    it('rejects everything when the guest may not write', () => {
        const access = resolveAccess({ id: 'x.y', mode: 'read' }, open, { type: 'boolean' });
        assert.deepEqual(checkWrite(access, true), { ok: false, reason: 'not-writable' });
        assert.deepEqual(checkWrite({ visible: false, reason: 'never-share' }, true), {
            ok: false,
            reason: 'not-writable',
        });
    });
});
