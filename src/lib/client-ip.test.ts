import assert from 'node:assert/strict';
import { clientIp, parseTrustedProxies } from './client-ip';

describe('client IP', () => {
    const { list } = parseTrustedProxies('127.0.0.1, ::1 10.0.0.0/8;fd00::/8');

    it('ignores the header of an address that is no trusted proxy', () => {
        assert.equal(clientIp('192.0.2.7', '198.51.100.1', list), '192.0.2.7');
        assert.equal(clientIp('127.0.0.1', '198.51.100.1', parseTrustedProxies('').list), '127.0.0.1');
    });

    it('takes the address a trusted proxy reports', () => {
        assert.equal(clientIp('127.0.0.1', '198.51.100.1', list), '198.51.100.1');
        assert.equal(clientIp('::ffff:10.1.2.3', '2001:db8::5', list), '2001:db8::5');
        assert.equal(clientIp('::1', '[2001:db8::5]:4711', list), '2001:db8::5');
        assert.equal(clientIp('fd00::2', '198.51.100.1:4711', list), '198.51.100.1');
    });

    it('reads a chain from the end and does not believe what the guest wrote in front', () => {
        assert.equal(clientIp('127.0.0.1', '203.0.113.9, 198.51.100.1, 10.0.0.2', list), '198.51.100.1');
        assert.equal(clientIp('127.0.0.1', ['203.0.113.9', '198.51.100.1'], list), '198.51.100.1');
    });

    it('stays at the last proxy when the header is missing or broken', () => {
        assert.equal(clientIp('127.0.0.1', undefined, list), '127.0.0.1');
        assert.equal(clientIp('127.0.0.1', 'nonsense', list), '127.0.0.1');
        assert.equal(clientIp('127.0.0.1', '198.51.100.1, nonsense, 10.0.0.2', list), '10.0.0.2');
        assert.equal(clientIp(undefined, '198.51.100.1', list), 'unknown');
    });

    it('reports entries it cannot use, also one that would trust everybody', () => {
        const entries = ['proxy.local', '10.0.0.0/33', '0.0.0.0/0', '::/0', '10.0.0.0/', '10.0.0.0/8/1'];
        assert.deepEqual(parseTrustedProxies(entries.join(',')).invalid, entries);
        assert.deepEqual(parseTrustedProxies(undefined).invalid, []);
    });
});
