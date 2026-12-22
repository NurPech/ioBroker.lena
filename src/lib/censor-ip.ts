import { BlockList, isIP } from 'node:net';

/** A network the server itself is part of */
export interface LocalNetwork {
    /** An address in the network */
    address: string;
    /** Length of the network prefix */
    prefix: number;
}

/** What is kept of an address outside the own networks, and at most of one inside */
const KEPT = { ipv4: { foreign: 16, local: 24 }, ipv6: { foreign: 48, local: 64 } };

/**
 * The 16 bytes of an IPv6 address, or the 4 of an IPv4 address
 *
 * @param address A valid IP address
 */
function toBytes(address: string): number[] {
    if (isIP(address) === 4) {
        return address.split('.').map(Number);
    }
    const groups = (part: string): number[] =>
        part
            ? part.split(':').flatMap(group => {
                  if (group.includes('.')) {
                      return toBytes(group);
                  }
                  const value = parseInt(group, 16);
                  return [value >> 8, value & 0xff];
              })
            : [];
    const [head, tail] = address.split('%')[0].split('::');
    const start = groups(head);
    const end = groups(tail ?? '');
    return [...start, ...new Array<number>(16 - start.length - end.length).fill(0), ...end];
}

/**
 * Cuts an address down to its network, so the log does not name a single device. Is the address in a network of the
 * server, the mask of that network is used. Otherwise the last two octets (IPv4) or everything after the first three blocks (IPv6) is zeroed.
 *
 * @param address The address of the guest
 * @param networks The networks of the server
 * @returns The network with its prefix length, e.g. `198.51.0.0/16`, or `unknown`
 */
export function censorIp(address: string, networks: LocalNetwork[]): string {
    const version = isIP(address);
    if (!version) {
        return 'unknown';
    }
    const type = version === 4 ? 'ipv4' : 'ipv6';
    let prefix = KEPT[type].foreign;
    for (const network of networks) {
        if (isIP(network.address.split('%')[0]) !== version || network.prefix <= 0) {
            continue;
        }
        const list = new BlockList();
        list.addSubnet(network.address.split('%')[0], network.prefix, type);
        if (list.check(address, type)) {
            // a mask of one single host, like of a VPN, must not keep the whole address
            prefix = Math.min(network.prefix, KEPT[type].local);
            break;
        }
    }
    const bytes = toBytes(address).map((byte, i) => {
        const bits = Math.min(8, Math.max(0, prefix - i * 8));
        return byte & (0xff << (8 - bits)) & 0xff;
    });
    if (version === 4) {
        return `${bytes.join('.')}/${prefix}`;
    }
    const groups = Array.from({ length: 8 }, (_, i) => ((bytes[i * 2] << 8) | bytes[i * 2 + 1]).toString(16));
    // the URL writes the address in its short form
    return `${new URL(`http://[${groups.join(':')}]`).hostname.slice(1, -1)}/${prefix}`;
}
