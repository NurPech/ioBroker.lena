import assert from 'node:assert/strict';
import { AuditLog, KEEP_MS, MAX_ENTRIES, MERGE_MS, parseBadLinks, parseReport, type LogFile } from './audit-log';

describe('audit log', () => {
    let content: string | null;
    let writes: number;
    let now: number;
    const file: LogFile = {
        read: () => Promise.resolve(content),
        write: text => {
            writes++;
            content = text;
            return Promise.resolve();
        },
    };
    const report = { event: 'set', shareId: 'anna', ip: '198.51.0.0/16' } as const;

    beforeEach(() => {
        content = null;
        writes = 0;
        now = 1_800_000_000_000;
    });

    it('keeps entries over a restart, the newest first, and writes only changes', async () => {
        const log = new AuditLog(file, () => now);
        await log.add({ ...report, code: 'Tom' });
        now += 1000;
        await log.add({ ...report, code: 'Eva' });
        await log.flush();
        await log.flush();
        assert.equal(writes, 1);
        const entries = await new AuditLog(file, () => now).get();
        assert.deepEqual(
            entries.map(e => e.code),
            ['Eva', 'Tom'],
        );
    });

    it('puts quick changes of one state into one entry', async () => {
        const log = new AuditLog(file, () => now);
        const dim = { ...report, stateId: 'a.dimmer' };
        for (const value of ['10', '11', '12']) {
            await log.add({ ...dim, value });
            now += 1000;
        }
        now += MERGE_MS;
        await log.add({ ...dim, value: '13' });
        assert.deepEqual(
            (await log.get()).map(e => [e.from, e.value]),
            [
                [undefined, '13'],
                ['10', '12'],
            ],
        );
    });

    it('counts wrong links of one network in one entry per hour', async () => {
        const log = new AuditLog(file, () => now);
        await log.addBadLinks({ ip: '203.0.0.0/16', count: 2 });
        await log.addBadLinks({ ip: '198.51.0.0/16', count: 1 });
        await log.addBadLinks({ ip: '203.0.0.0/16', count: 3 });
        now += 60 * 60 * 1000;
        await log.addBadLinks({ ip: '203.0.0.0/16', count: 1 });
        assert.deepEqual(
            (await log.get()).map(e => [e.ip, e.count]),
            [
                ['203.0.0.0/16', 1],
                ['203.0.0.0/16', 5],
                ['198.51.0.0/16', 1],
            ],
        );
    });

    it('forgets old entries, entries over the limit and removed shares', async () => {
        const log = new AuditLog(file, () => now);
        for (let i = 0; i <= MAX_ENTRIES; i++) {
            await log.add({ ...report, event: 'wrong-code' });
        }
        assert.equal((await log.get()).length, MAX_ENTRIES);
        now += KEEP_MS + 1;
        assert.deepEqual(await log.get(), []);
        await log.add(report);
        await log.remove('anna');
        assert.deepEqual(await log.get(), []);
    });

    it('takes only usable wrong links from a message', () => {
        const good = { ip: '203.0.0.0/16', count: 2 };
        assert.deepEqual(parseBadLinks({ sources: [good, { ip: 'x', count: 0 }, null, { count: 1 }] }), [good]);
        assert.deepEqual(parseBadLinks(undefined), []);
    });

    it('takes only known events and fields from a message', () => {
        assert.equal(parseReport({ ...report, event: 'nonsense' }), null);
        assert.equal(parseReport(undefined), null);
        assert.deepEqual(parseReport({ ...report, value: 'x'.repeat(500), extra: 1 }), {
            ...report,
            value: 'x'.repeat(100),
        });
    });
});
