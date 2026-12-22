const path = require('path');
const assert = require('node:assert/strict');
const { tests } = require('@iobroker/testing');

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        // The shares are stored in an object of the real objects database. Only a real database shows how it merges
        // a changed list into the stored one, a fake store in a unit test cannot.
        suite('Shares in the objects database', getHarness => {
            const DAY = 24 * 60 * 60 * 1000;
            let harness;

            /**
             * Sends a message to the adapter and waits for the answer
             *
             * @param command The command
             * @param message Its message
             */
            function ask(command, message) {
                return new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error(`No answer to ${command}`)), 15000);
                    harness.sendTo('lena.0', command, message, answer => {
                        clearTimeout(timer);
                        resolve(answer);
                    });
                });
            }

            /**
             * Lists the names of the shares
             */
            async function names() {
                const answer = await ask('listShares', {});
                assert.deepEqual(answer.problems, []);
                return answer.shares.map(s => s.name).sort();
            }

            before(async function () {
                this.timeout(60000);
                harness = getHarness();
                for (const name of ['lamp', 'heater', 'blinds']) {
                    await harness.objects.setObjectAsync(`test.0.${name}`, {
                        type: 'state',
                        common: { name, type: 'boolean', role: 'switch', read: true, write: true },
                        native: {},
                    });
                }
                await harness.startAdapterAndWait();
                await harness.enableSendTo();
            });

            it('creates, changes and deletes shares', async function () {
                this.timeout(60000);
                const expiresAt = Date.now() + DAY;

                const first = await ask('createShare', {
                    name: 'first',
                    expiresAt,
                    items: [
                        { id: 'test.0.lamp', mode: 'read' },
                        { id: 'test.0.heater', mode: 'write' },
                    ],
                });
                assert.equal(first.ok, true, JSON.stringify(first));
                const second = await ask('createShare', {
                    name: 'second',
                    expiresAt,
                    items: [{ id: 'test.0.blinds', mode: 'write' }],
                });
                assert.equal(second.ok, true, JSON.stringify(second));
                assert.deepEqual(await names(), ['first', 'second']);

                // A shorter list of states must really get shorter
                const changed = await ask('updateShare', {
                    id: first.share.id,
                    items: [{ id: 'test.0.lamp', mode: 'read' }],
                });
                assert.equal(changed.ok, true, JSON.stringify(changed));
                const afterChange = (await ask('listShares', {})).shares.find(s => s.id === first.share.id);
                assert.deepEqual(
                    afterChange.items.map(i => i.id),
                    ['test.0.lamp'],
                );

                // A PIN that is set must be gone again after it was removed, not merged back from the stored item
                const pinOf = async () =>
                    (await ask('listShares', {})).shares.find(s => s.id === second.share.id).items[0].pin;
                const withPin = await ask('updateShare', {
                    id: second.share.id,
                    items: [{ id: 'test.0.blinds', mode: 'write', pin: '1234' }],
                });
                assert.equal(withPin.ok, true, JSON.stringify(withPin));
                assert.equal(await pinOf(), true);
                const withoutPin = await ask('updateShare', {
                    id: second.share.id,
                    items: [{ id: 'test.0.blinds', mode: 'write', pin: null }],
                });
                assert.equal(withoutPin.ok, true, JSON.stringify(withoutPin));
                assert.equal(await pinOf(), false);

                // What the web extension reports ends up in the file storage. The harness only sends as `test.0`,
                // so the message is pushed with the sender of a web instance.
                harness.states.pushMessage(
                    'system.adapter.lena.0',
                    {
                        command: 'logEvent',
                        from: 'system.adapter.web.0',
                        message: { event: 'set', shareId: first.share.id, ip: '198.51.0.0/16', value: 'true' },
                    },
                    err => err && console.error(err),
                );
                await new Promise(resolve => setTimeout(resolve, 7000));
                const stored = await harness.objects.readFile('lena.0.log', 'log.json');
                assert.match(String(stored.file), /198\.51\.0\.0/);
                assert.equal((await ask('getLog', { id: first.share.id })).entries.length, 1);

                // Delete the first of two shares: the other one must stay, and nothing must be doubled
                assert.deepEqual(await ask('deleteShare', { id: first.share.id }), { ok: true });
                assert.deepEqual(await names(), ['second']);

                // Delete the last share: the list must be empty
                assert.deepEqual(await ask('deleteShare', { id: second.share.id }), { ok: true });
                assert.deepEqual(await names(), []);
            });
        });
    },
});
