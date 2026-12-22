import assert from 'node:assert/strict';
import { censorIp } from './censor-ip';

describe('censored IP', () => {
    const networks = [
        { address: '192.168.5.10', prefix: 24 },
        { address: '10.8.0.1', prefix: 32 },
        { address: 'fd00:1:2:3::10', prefix: 48 },
    ];

    it('zeroes the last two octets or the last four blocks of a foreign address', () => {
        assert.equal(censorIp('198.51.100.23', networks), '198.51.0.0/16');
        assert.equal(censorIp('2001:db8:1:2:3:4:5:6', networks), '2001:db8:1:2::/64');
        assert.equal(censorIp('2001:db8::1', []), '2001:db8::/64');
    });

    it('takes the mask of an own network, but never keeps a single host', () => {
        assert.equal(censorIp('192.168.5.77', networks), '192.168.5.0/24');
        assert.equal(censorIp('10.8.0.1', networks), '10.8.0.0/24');
        assert.equal(censorIp('fd00:1:2:99::5', networks), 'fd00:1:2::/48');
    });

    it('does not fail on what is no address', () => {
        assert.equal(censorIp('unknown', networks), 'unknown');
    });
});
