import assert from 'node:assert/strict';
import { AuditLog, KEEP_MS, MAX_ENTRIES, parseReport, type LogFile } from './audit-log';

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
        await log.add({ ...report, value: 'true' });
        now += 1000;
        await log.add({ ...report, value: 'false' });
        await log.addBadLinks(3);
        await log.flush();
        await log.flush();
        assert.equal(writes, 1);
        const answer = await new AuditLog(file, () => now).get('anna');
        assert.deepEqual(
            answer.entries.map(e => e.value),
            ['false', 'true'],
        );
        assert.equal(answer.badLinks, 3);
    });

    it('forgets old entries, entries over the limit and removed shares', async () => {
        const log = new AuditLog(file, () => now);
        for (let i = 0; i <= MAX_ENTRIES; i++) {
            await log.add(report);
        }
        assert.equal((await log.get('anna')).entries.length, MAX_ENTRIES);
        await log.addBadLinks(1);
        now += KEEP_MS + 2 * 24 * 60 * 60 * 1000;
        assert.deepEqual(await log.get('anna'), { entries: [], badLinks: 0 });
        await log.add(report);
        await log.remove('anna');
        assert.deepEqual((await log.get('anna')).entries, []);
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
