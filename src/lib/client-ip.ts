import { BlockList, isIP } from 'node:net';

/** The proxies whose `X-Forwarded-For` header is believed */
export interface TrustedProxies {
    /** The addresses and networks of the proxies */
    list: BlockList;
    /** The entries of the setting that are neither an address nor a network */
    invalid: string[];
}

/**
 * Takes the port and the IPv4-in-IPv6 prefix away
 *
 * @param raw An address as a socket or a proxy gives it
 * @returns The bare address, `undefined` if it is no IP address
 */
function toAddress(raw: string): string | undefined {
    let text = raw.trim();
    // some proxies add the port: `[2001:db8::1]:4711` or `192.0.2.1:4711`
    const withPort = /^\[([^\]]+)\](?::\d+)?$/.exec(text) ?? /^([\d.]+):\d+$/.exec(text);
    if (withPort) {
        text = withPort[1];
    }
    if (text.toLowerCase().startsWith('::ffff:') && isIP(text.substring(7)) === 4) {
        text = text.substring(7);
    }
    return isIP(text) ? text : undefined;
}

function contains(list: BlockList, address: string): boolean {
    return list.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Reads the setting with the trusted proxies
 *
 * @param setting Addresses and networks (`10.0.0.0/8`), separated by commas or spaces
 */
export function parseTrustedProxies(setting: unknown): TrustedProxies {
    const list = new BlockList();
    const invalid: string[] = [];
    const entries = typeof setting === 'string' ? setting.split(/[\s,;]+/).filter(Boolean) : [];
    for (const entry of entries) {
        const [address, prefix, ...rest] = entry.split('/');
        const version = isIP(address);
        const type = version === 6 ? 'ipv6' : 'ipv4';
        const bits = Number(prefix);
        if (!version || rest.length) {
            invalid.push(entry);
        } else if (prefix === undefined) {
            list.addAddress(address, type);
        } else if (/^\d+$/.test(prefix) && bits > 0 && bits <= (version === 6 ? 128 : 32)) {
            // a prefix of 0 would trust everybody, so that every guest could make up an address
            list.addSubnet(address, bits, type);
        } else {
            invalid.push(entry);
        }
    }
    return { list, invalid };
}

/**
 * The address of the guest, used for the rate limits. `X-Forwarded-For` is only believed when the request comes from a
 * trusted proxy, because everybody else can write what they like into it. Each proxy appends the address it got the
 * request from, so the list is read from the end up to the first address that is not a trusted proxy.
 *
 * @param remoteAddress Address of the connection
 * @param forwardedFor The `X-Forwarded-For` header
 * @param trusted The trusted proxies
 */
export function clientIp(
    remoteAddress: string | undefined,
    forwardedFor: string | string[] | undefined,
    trusted: BlockList,
): string {
    let current = toAddress(remoteAddress ?? '');
    if (!current) {
        return 'unknown';
    }
    const hops = [forwardedFor ?? []].flat().join(',').split(',');
    while (contains(trusted, current)) {
        const previous = toAddress(hops.pop() ?? '');
        if (!previous) {
            break;
        }
        current = previous;
    }
    return current;
}
