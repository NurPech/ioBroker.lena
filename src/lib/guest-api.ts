import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { BlockList } from 'node:net';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import type { LogReport } from './audit-log';
import { censorIp, type LocalNetwork } from './censor-ip';
import { checkWrite, parseGuardrails, resolveAccess, type Access } from './access';
import type { Backend, ObjectInfo, StateValue } from './backend';
import { clientIp, parseTrustedProxies } from './client-ip';
import { RateLimiter } from './rate-limiter';
import { isValidCode, verifyCode } from './secrets';
import { authenticate, getShareStatus } from './shares';
import type { Share, ShareItem } from './types';

/** The request as `web` hands it over: a node request, with `originalUrl` when it comes from express */
export type HttpRequest = IncomingMessage & { originalUrl?: string };

/** Hands the request back to `web` */
export type Next = (err?: unknown) => void;

/** Everything of the guest side is below this path */
export const PREFIX = '/lena';

const MAX_BODY_BYTES = 4096;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const KEEPALIVE_MS = 25_000;
const MAX_STREAMS_PER_SHARE = 10;
const MAX_STREAMS = 200;
/** The longest time a timer can wait */
const MAX_TIMER_MS = 2 ** 31 - 1;
/** How long wrong links are counted before they are reported */
const BAD_LINK_REPORT_MS = 60_000;
/** Most networks with wrong links that are told apart in one report */
const MAX_BAD_LINK_SOURCES = 100;

/**
 * States that scripts and users write, often without `ack`. Nothing confirms them, so every change is shown. An alias
 * can point to such a state.
 */
const WITHOUT_ACK = ['0_userdata.', 'javascript.', 'alias.'];

/**
 * If the value of a state is what the device has, and not only a command for it
 *
 * @param id ID of the state
 * @param ack The flag of the state
 */
function isConfirmed(id: string, ack: boolean): boolean {
    return ack || WITHOUT_ACK.some(prefix => id.startsWith(prefix));
}

/** The networks of this server, for the censored addresses of the log */
function ownNetworks(): LocalNetwork[] {
    return Object.values(networkInterfaces())
        .flatMap(list => list ?? [])
        .filter(i => i.cidr)
        .map(i => ({ address: i.address, prefix: Number(i.cidr!.split('/')[1]) }));
}

const FILES: Record<string, { file: string; type: string }> = {
    '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
    '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
    '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' },
};

type VisibleAccess = Extract<Access, { visible: true }>;

/** One state as the guest page gets it */
export interface ViewItem {
    /** Opaque key of the item, the state ID is not shown to the guest */
    key: string;
    /** Name to show */
    name: string;
    /** Type of the state */
    type: string | undefined;
    /** Role of the state */
    role: string | undefined;
    /** Unit of the state */
    unit: string | undefined;
    /** Current value, `null` if unknown or not readable */
    value: unknown;
    /** Time of the last change in ms since epoch */
    ts: number | null;
    /** If the guest may change the state */
    writable: boolean;
    /** If the guest has to enter the action PIN */
    pinRequired: boolean;
    /** Lowest value, only for numbers */
    min?: number;
    /** Highest value, only for numbers */
    max?: number;
    /** The values the guest may choose from */
    states?: { value: string; label: string }[];
}

interface Stream {
    res: ServerResponse;
    share: Share;
    /** The login code the stream was opened with, if the share has codes */
    codeId: string | undefined;
    /** State ID by key */
    keys: Map<string, string>;
    expiryTimer: unknown;
    closed: boolean;
}

/** Options of `GuestApi` */
export interface GuestApiOptions {
    /** Access to ioBroker */
    backend: Backend;
    /** Namespace of the LENA instance, e.g. `lena.0`, the key of the guardrails in `common.custom` */
    namespace: string;
    /** Language for names that exist in several languages */
    language?: string;
    /** Clock, for the tests */
    now?: () => number;
    /** Folder with the guest page */
    wwwDir?: string;
    /** Proxies whose `X-Forwarded-For` header is believed, see `parseTrustedProxies()` */
    trustedProxies?: string;
    /** Networks of the server, for the tests */
    networks?: LocalNetwork[];
}

/**
 * The key a guest sees instead of the ID of a state
 *
 * @param shareId ID of the share
 * @param stateId ID of the state
 */
export function itemKey(shareId: string, stateId: string): string {
    return createHash('sha256').update(`${shareId}\n${stateId}`).digest('hex').substring(0, 16);
}

function displayName(name: unknown, language: string, fallbackId: string): string {
    if (typeof name === 'string' && name) {
        return name;
    }
    if (name !== null && typeof name === 'object') {
        const texts = name as Record<string, unknown>;
        const preferred = texts[language] ?? texts.en;
        const text = typeof preferred === 'string' ? preferred : Object.values(texts).find(v => typeof v === 'string');
        if (typeof text === 'string' && text) {
            return text;
        }
    }
    return fallbackId.substring(fallbackId.lastIndexOf('.') + 1);
}

/**
 * The guest side of LENA: serves the guest page and answers its requests. It is plain node code, so it can be tested
 * with a real HTTP server and a fake backend.
 */
export class GuestApi {
    private readonly backend: Backend;
    private readonly namespace: string;
    private readonly language: string;
    private readonly now: () => number;
    private readonly wwwDir: string;
    private readonly trustedProxies: BlockList;
    private readonly networks: LocalNetwork[];
    /** Refused and blocked requests are only logged a few times, so nobody can flood the log */
    private readonly refusedLog = new RateLimiter(20, 15 * 60_000);
    private readonly blockedLog = new RateLimiter(1, 15 * 60_000);
    /** Number of wrong links by censored address, not yet reported */
    private readonly badLinks = new Map<string, number>();
    private badLinkTimer: unknown;
    private shares: Share[] = [];
    private readonly streams = new Set<Stream>();
    /** The states of all shares, subscribed so the last confirmed value is known when a command is not confirmed */
    private watched = new Set<string>();
    /** The last confirmed value by state ID */
    private readonly confirmed = new Map<string, { val: unknown; ts: number }>();
    private pingTimer: unknown;
    private readonly sessionKey = randomBytes(32);
    private readonly files = new Map<string, Buffer>();
    private readonly ipLimiter = new RateLimiter(30, 10 * 60_000);
    private readonly codeIpLimiter = new RateLimiter(5, 15 * 60_000);
    private readonly codeShareLimiter = new RateLimiter(20, 15 * 60_000);
    private readonly pinIpLimiter = new RateLimiter(5, 15 * 60_000);
    private readonly pinShareLimiter = new RateLimiter(20, 15 * 60_000);

    /** @param options See `GuestApiOptions` */
    public constructor(options: GuestApiOptions) {
        this.backend = options.backend;
        this.namespace = options.namespace;
        this.language = options.language ?? 'en';
        this.now = options.now ?? ((): number => Date.now());
        this.wwwDir = options.wwwDir ?? path.join(__dirname, '..', '..', 'www');
        this.networks = options.networks ?? ownNetworks();
        const proxies = parseTrustedProxies(options.trustedProxies);
        this.trustedProxies = proxies.list;
        if (proxies.invalid.length) {
            this.backend.log.warn(
                `LENA ignores these trusted proxies, use IP addresses or networks like 10.0.0.0/24: ${proxies.invalid.join(', ')}`,
            );
        }
    }

    /**
     * Takes the current shares. Streams of shares that are gone, revoked or expired are ended at once, the others
     * learn about changes of their items.
     *
     * @param shares The valid shares
     */
    public setShares(shares: Share[]): void {
        this.shares = shares;
        this.watch(shares.filter(s => getShareStatus(s, this.now()) === 'active'));
        for (const stream of [...this.streams]) {
            const fresh = shares.find(s => s.id === stream.share.id);
            const stillValid =
                !!fresh &&
                fresh.secretHash === stream.share.secretHash &&
                getShareStatus(fresh, this.now()) === 'active' &&
                (fresh.codes.length === 0 || (!!stream.codeId && fresh.codes.some(c => c.id === stream.codeId)));
            if (!fresh || !stillValid) {
                this.endStream(stream, true);
                continue;
            }
            const changed = JSON.stringify(fresh.items) !== JSON.stringify(stream.share.items);
            stream.share = fresh;
            stream.keys = this.keysOf(fresh);
            this.scheduleExpiry(stream);
            if (changed) {
                this.writeEvent(stream, 'reload', {});
            }
        }
    }

    /**
     * A state that someone subscribed to has changed
     *
     * @param id ID of the state
     * @param state The new state, `null` when it is gone
     */
    public onStateChange(id: string, state: ioBroker.State | null | undefined): void {
        if (!this.watched.has(id)) {
            return;
        }
        if (!state) {
            this.confirmed.delete(id);
        } else if (isConfirmed(id, state.ack)) {
            this.confirmed.set(id, { val: state.val, ts: state.ts });
        } else {
            // a command that the device has not confirmed yet is not its value, the one before stays
            return;
        }
        this.pushState(id, state).catch(err => this.backend.log.debug(`Cannot push ${id}: ${String(err)}`));
    }

    /** Ends all streams and gives back all subscriptions */
    public unload(): void {
        for (const stream of [...this.streams]) {
            this.endStream(stream, false);
        }
        this.watch([]);
        if (this.pingTimer !== undefined) {
            this.backend.clearInterval(this.pingTimer);
            this.pingTimer = undefined;
        }
        this.backend.clearTimeout(this.badLinkTimer);
        this.reportBadLinks();
    }

    /**
     * Answers a request below `/lena`, hands everything else back
     *
     * @param req The request
     * @param res The response
     * @param next Hands the request back to web
     */
    public readonly handle = async (req: HttpRequest, res: ServerResponse, next: Next): Promise<void> => {
        let pathname: string;
        try {
            pathname = new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost').pathname;
        } catch {
            next();
            return;
        }
        if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) {
            next();
            return;
        }
        const rest = pathname.substring(PREFIX.length);
        this.applySecurityHeaders(res);
        try {
            if (rest === '') {
                res.statusCode = 302;
                res.setHeader('Location', 'lena/');
                res.end();
            } else if (rest.startsWith('/api/')) {
                await this.handleApi(rest.substring('/api/'.length), req, res);
            } else if (FILES[rest]) {
                await this.serveFile(rest, req, res);
            } else {
                next();
            }
        } catch (err) {
            this.backend.log.warn(
                `Error while answering ${req.method} ${rest}: ${err instanceof Error ? err.message : String(err)}`,
            );
            if (!res.headersSent) {
                this.sendJson(res, 500, { error: 'internal' });
            } else {
                res.end();
            }
        }
    };

    private applySecurityHeaders(res: ServerResponse): void {
        // web allows every origin for all of its paths. The guest API is for its own page only, so a page of another
        // site must not be able to read the answers.
        for (const header of [
            'Access-Control-Allow-Origin',
            'Access-Control-Allow-Methods',
            'Access-Control-Allow-Headers',
            'Access-Control-Allow-Credentials',
            'Access-Control-Expose-Headers',
        ]) {
            res.removeHeader(header);
        }
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader(
            'Content-Security-Policy',
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        );
    }

    private sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
        const data = Buffer.from(JSON.stringify(body));
        res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': data.length,
            ...headers,
        });
        res.end(data);
    }

    private async serveFile(name: string, req: HttpRequest, res: ServerResponse): Promise<void> {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            this.sendJson(res, 405, { error: 'method-not-allowed' }, { Allow: 'GET, HEAD' });
            return;
        }
        const { file, type } = FILES[name];
        let data = this.files.get(file);
        if (!data) {
            data = await readFile(path.join(this.wwwDir, file));
            this.files.set(file, data);
        }
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length });
        res.end(req.method === 'HEAD' ? undefined : data);
    }

    private async readJson(req: HttpRequest): Promise<Record<string, unknown> | null> {
        if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
            return null;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
            size += buffer.length;
            if (size > MAX_BODY_BYTES) {
                return null;
            }
            chunks.push(buffer);
        }
        try {
            const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            return body !== null && typeof body === 'object' && !Array.isArray(body)
                ? (body as Record<string, unknown>)
                : null;
        } catch {
            return null;
        }
    }

    private clientIp(req: HttpRequest): string {
        return clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for'], this.trustedProxies);
    }

    private tooMany(res: ServerResponse, retryAfterMs: number): void {
        this.sendJson(
            res,
            429,
            { error: 'too-many-attempts' },
            { 'Retry-After': String(Math.ceil(retryAfterMs / 1000)) },
        );
    }

    private record(
        event: LogReport['event'],
        req: HttpRequest,
        share: Share,
        codeId?: string,
        details: Pick<LogReport, 'stateId' | 'name' | 'value' | 'reason'> = {},
    ): void {
        const limiter = event === 'refused' ? this.refusedLog : event === 'blocked' ? this.blockedLog : undefined;
        if (limiter) {
            const key = `${share.id}:${event}`;
            if (!limiter.check(key, this.now()).allowed) {
                return;
            }
            limiter.fail(key, this.now());
        }
        const report: LogReport = {
            event,
            shareId: share.id,
            ip: censorIp(this.clientIp(req), this.networks),
            ...details,
        };
        const code = share.codes.find(c => c.id === codeId)?.name;
        if (code !== undefined) {
            report.code = code;
        }
        this.backend.report(this.namespace, 'logEvent', report);
    }

    private countBadLink(req: HttpRequest): void {
        if (!this.badLinks.size) {
            this.badLinkTimer = this.backend.setTimeout(() => this.reportBadLinks(), BAD_LINK_REPORT_MS);
        }
        let ip = censorIp(this.clientIp(req), this.networks);
        if (!this.badLinks.has(ip) && this.badLinks.size >= MAX_BAD_LINK_SOURCES) {
            ip = 'unknown';
        }
        this.badLinks.set(ip, (this.badLinks.get(ip) ?? 0) + 1);
    }

    private reportBadLinks(): void {
        if (this.badLinks.size) {
            const sources = [...this.badLinks].map(([ip, count]) => ({ ip, count }));
            this.badLinks.clear();
            this.backend.report(this.namespace, 'logBadLinks', { sources });
        }
    }

    private createSession(share: Share, codeId: string): string {
        const exp = Math.min(share.expiresAt, this.now() + SESSION_TTL_MS);
        const payload = `${share.id}.${Buffer.from(codeId).toString('base64url')}.${exp}`;
        const mac = createHmac('sha256', this.sessionKey).update(payload).digest('base64url');
        return `${payload}.${mac}`;
    }

    /**
     * The ID of the login code a session was created with, or `undefined` if the session is not valid for the share
     *
     * @param share The share the token belongs to
     * @param session The session from the request header
     */
    private checkSession(share: Share, session: unknown): string | undefined {
        if (typeof session !== 'string' || session.length > 512) {
            return undefined;
        }
        const parts = session.split('.');
        if (parts.length !== 4) {
            return undefined;
        }
        const [shareId, codeIdEncoded, exp, mac] = parts;
        const expected = createHmac('sha256', this.sessionKey).update(`${shareId}.${codeIdEncoded}.${exp}`).digest();
        const actual = Buffer.from(mac, 'base64url');
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
            return undefined;
        }
        const codeId = Buffer.from(codeIdEncoded, 'base64url').toString();
        if (shareId !== share.id || Number(exp) <= this.now() || !share.codes.some(c => c.id === codeId)) {
            return undefined;
        }
        return codeId;
    }

    /**
     * Checks the token of the request and, if the share has login codes, the session. Answers the request when it
     * is refused.
     *
     * @param req The request
     * @param res The response, answered here when the request is refused
     * @param needSession If the share has login codes, the request also needs a session
     */
    private authorize(
        req: HttpRequest,
        res: ServerResponse,
        needSession: boolean,
    ): { share: Share; codeId: string | undefined } | null {
        const ip = this.clientIp(req);
        const limit = this.ipLimiter.check(ip, this.now());
        if (!limit.allowed) {
            this.tooMany(res, limit.retryAfterMs);
            return null;
        }
        const header = req.headers.authorization ?? '';
        const share = header.startsWith('Bearer ') ? authenticate(this.shares, header.substring(7), this.now()) : null;
        if (!share) {
            this.ipLimiter.fail(ip, this.now());
            this.countBadLink(req);
            this.sendJson(res, 401, { error: 'unauthorized' });
            return null;
        }
        if (!needSession || share.codes.length === 0) {
            return { share, codeId: undefined };
        }
        const codeId = this.checkSession(share, req.headers['x-lena-session']);
        if (codeId === undefined) {
            this.sendJson(res, 401, { error: 'code-required' });
            return null;
        }
        return { share, codeId };
    }

    private async handleApi(name: string, req: HttpRequest, res: ServerResponse): Promise<void> {
        const routes: Record<string, { method: string; needSession: boolean }> = {
            login: { method: 'POST', needSession: false },
            view: { method: 'GET', needSession: true },
            set: { method: 'POST', needSession: true },
            stream: { method: 'GET', needSession: true },
        };
        const route = routes[name];
        if (!route || !Object.hasOwn(routes, name)) {
            this.sendJson(res, 404, { error: 'not-found' });
            return;
        }
        if (req.method !== route.method) {
            this.sendJson(res, 405, { error: 'method-not-allowed' }, { Allow: route.method });
            return;
        }
        const auth = this.authorize(req, res, route.needSession);
        if (!auth) {
            return;
        }
        if (name === 'login') {
            await this.handleLogin(req, res, auth.share);
        } else if (name === 'view') {
            this.sendJson(res, 200, {
                share: { name: auth.share.name, expiresAt: auth.share.expiresAt },
                items: await this.buildItems(auth.share),
            });
        } else if (name === 'set') {
            await this.handleSet(req, res, auth.share, auth.codeId);
        } else {
            this.handleStream(req, res, auth.share, auth.codeId);
        }
    }

    private async handleLogin(req: HttpRequest, res: ServerResponse, share: Share): Promise<void> {
        if (share.codes.length === 0) {
            this.sendJson(res, 400, { error: 'no-code-needed' });
            return;
        }
        const ipKey = `${share.id}:${this.clientIp(req)}`;
        const ipLimit = this.codeIpLimiter.check(ipKey, this.now());
        const shareLimit = this.codeShareLimiter.check(share.id, this.now());
        if (!ipLimit.allowed || !shareLimit.allowed) {
            this.record('blocked', req, share, undefined, { reason: 'code' });
            this.tooMany(
                res,
                Math.max(ipLimit.allowed ? 0 : ipLimit.retryAfterMs, shareLimit.allowed ? 0 : shareLimit.retryAfterMs),
            );
            return;
        }
        const body = await this.readJson(req);
        const code = body?.code;
        if (!isValidCode(code)) {
            this.codeIpLimiter.fail(ipKey, this.now());
            this.codeShareLimiter.fail(share.id, this.now());
            this.record('wrong-code', req, share);
            this.sendJson(res, 401, { error: 'wrong-code' });
            return;
        }
        let matched: string | undefined;
        for (const entry of share.codes) {
            if (await verifyCode(code, entry.hash)) {
                matched = entry.id;
                break;
            }
        }
        if (matched === undefined) {
            this.codeIpLimiter.fail(ipKey, this.now());
            this.codeShareLimiter.fail(share.id, this.now());
            this.record('wrong-code', req, share);
            this.sendJson(res, 401, { error: 'wrong-code' });
            return;
        }
        this.codeIpLimiter.reset(ipKey);
        this.sendJson(res, 200, { session: this.createSession(share, matched) });
    }

    private async handleSet(
        req: HttpRequest,
        res: ServerResponse,
        share: Share,
        codeId: string | undefined,
    ): Promise<void> {
        const body = await this.readJson(req);
        if (!body || typeof body.key !== 'string') {
            this.sendJson(res, 400, { error: 'bad-request' });
            return;
        }
        const item = share.items.find(i => itemKey(share.id, i.id) === body.key);
        const resolved = item ? await this.resolve(item) : null;
        if (!item || !resolved) {
            this.sendJson(res, 404, { error: 'not-found' });
            return;
        }
        const name = displayName(resolved.obj.common.name, this.language, item.id);
        const check = checkWrite(resolved.access, body.value);
        if (!check.ok) {
            this.record('refused', req, share, codeId, {
                stateId: item.id,
                name,
                value: JSON.stringify(body.value),
                reason: check.reason,
            });
            this.sendJson(res, check.reason === 'not-writable' ? 403 : 400, { error: check.reason });
            return;
        }
        if (resolved.access.pinRequired) {
            if (!item.pinHash) {
                this.sendJson(res, 403, { error: 'pin-missing' });
                return;
            }
            if (typeof body.pin !== 'string' || !body.pin) {
                this.sendJson(res, 403, { error: 'pin-required' });
                return;
            }
            const shareKey = `${share.id}:${String(body.key)}`;
            const ipKey = `${shareKey}:${this.clientIp(req)}`;
            const ipLimit = this.pinIpLimiter.check(ipKey, this.now());
            const shareLimit = this.pinShareLimiter.check(shareKey, this.now());
            if (!ipLimit.allowed || !shareLimit.allowed) {
                this.record('blocked', req, share, codeId, { stateId: item.id, name, reason: 'pin' });
                this.tooMany(
                    res,
                    Math.max(
                        ipLimit.allowed ? 0 : ipLimit.retryAfterMs,
                        shareLimit.allowed ? 0 : shareLimit.retryAfterMs,
                    ),
                );
                return;
            }
            if (!(await verifyCode(body.pin, item.pinHash))) {
                this.pinIpLimiter.fail(ipKey, this.now());
                this.pinShareLimiter.fail(shareKey, this.now());
                this.record('wrong-pin', req, share, codeId, { stateId: item.id, name });
                this.sendJson(res, 403, { error: 'wrong-pin' });
                return;
            }
            this.pinIpLimiter.reset(ipKey);
        }
        await this.backend.setState(item.id, check.value);
        this.record('set', req, share, codeId, { stateId: item.id, name, value: String(check.value) });
        this.sendJson(res, 200, { ok: true });
    }

    private handleStream(req: HttpRequest, res: ServerResponse, share: Share, codeId: string | undefined): void {
        const ofShare = [...this.streams].filter(s => s.share.id === share.id).length;
        if (this.streams.size >= MAX_STREAMS || ofShare >= MAX_STREAMS_PER_SHARE) {
            this.sendJson(res, 503, { error: 'too-many-streams' }, { 'Retry-After': '30' });
            return;
        }
        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
        });
        const stream: Stream = { res, share, codeId, keys: this.keysOf(share), expiryTimer: undefined, closed: false };
        this.streams.add(stream);
        this.scheduleExpiry(stream);
        if (this.pingTimer === undefined) {
            this.pingTimer = this.backend.setInterval(() => {
                for (const s of this.streams) {
                    this.write(s, ': ping\n\n');
                }
            }, KEEPALIVE_MS);
        }
        res.on('close', () => this.endStream(stream, false));
        this.write(stream, 'retry: 3000\n\n');
        this.writeEvent(stream, 'ready', {});
    }

    private keysOf(share: Share): Map<string, string> {
        return new Map(share.items.map(i => [itemKey(share.id, i.id), i.id]));
    }

    private write(stream: Stream, text: string): void {
        if (stream.closed) {
            return;
        }
        stream.res.write(text);
        (stream.res as ServerResponse & { flush?: () => void }).flush?.();
    }

    private writeEvent(stream: Stream, event: string, data: unknown): void {
        this.write(stream, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }

    private endStream(stream: Stream, announce: boolean): void {
        if (stream.closed) {
            return;
        }
        if (announce) {
            this.writeEvent(stream, 'end', {});
        }
        stream.closed = true;
        this.backend.clearTimeout(stream.expiryTimer);
        this.streams.delete(stream);
        stream.res.end();
        if (this.streams.size === 0 && this.pingTimer !== undefined) {
            this.backend.clearInterval(this.pingTimer);
            this.pingTimer = undefined;
        }
    }

    private scheduleExpiry(stream: Stream): void {
        this.backend.clearTimeout(stream.expiryTimer);
        const left = stream.share.expiresAt - this.now();
        if (left <= 0) {
            this.endStream(stream, true);
            return;
        }
        stream.expiryTimer = this.backend.setTimeout(() => this.scheduleExpiry(stream), Math.min(left, MAX_TIMER_MS));
    }

    /**
     * Subscribes to the states of these shares and lets go of all others
     *
     * @param shares The shares that work
     */
    private watch(shares: Share[]): void {
        const wanted = new Set(shares.flatMap(s => s.items.map(i => i.id)));
        for (const id of wanted) {
            if (!this.watched.has(id)) {
                this.backend
                    .subscribe(id)
                    .then(() => this.currentState(id))
                    .catch(err => this.backend.log.debug(`Cannot subscribe ${id}: ${String(err)}`));
            }
        }
        for (const id of this.watched) {
            if (!wanted.has(id)) {
                this.confirmed.delete(id);
                this.backend
                    .unsubscribe(id)
                    .catch(err => this.backend.log.debug(`Cannot unsubscribe ${id}: ${String(err)}`));
            }
        }
        this.watched = wanted;
    }

    /**
     * The value of a state as far as it is confirmed: while a command waits for the device, the value before it.
     * `null` if there is none, or if no confirmed value is known since the start.
     *
     * @param id ID of the state
     */
    private async currentState(id: string): Promise<Omit<StateValue, 'ack'> | null> {
        const state = await this.backend.getState(id);
        if (!state) {
            return null;
        }
        if (!isConfirmed(id, state.ack)) {
            return this.confirmed.get(id) ?? null;
        }
        const value = { val: state.val, ts: state.ts };
        if (this.watched.has(id)) {
            this.confirmed.set(id, value);
        }
        return value;
    }

    private async pushState(id: string, state: ioBroker.State | null | undefined): Promise<void> {
        for (const stream of [...this.streams]) {
            const item = stream.share.items.find(i => i.id === id);
            if (!item) {
                continue;
            }
            const resolved = await this.resolve(item);
            if (resolved?.access.readable && !stream.closed) {
                this.writeEvent(stream, 'state', {
                    key: itemKey(stream.share.id, id),
                    value: state ? state.val : null,
                    ts: state ? state.ts : this.now(),
                });
            }
        }
    }

    /**
     * What the guest may see and do with an item, or `null` if the item is not shown at all
     *
     * @param item The item of the share
     */
    private async resolve(item: ShareItem): Promise<{ access: VisibleAccess; obj: ObjectInfo } | null> {
        const obj = await this.backend.getObject(item.id);
        if (!obj || obj.type !== 'state') {
            return null;
        }
        const access = resolveAccess(item, parseGuardrails(obj.common.custom, this.namespace), obj.common);
        return access.visible ? { access, obj } : null;
    }

    private async buildItems(share: Share): Promise<ViewItem[]> {
        const items = await Promise.all(
            share.items.map(async (item): Promise<ViewItem | null> => {
                const resolved = await this.resolve(item);
                if (!resolved) {
                    return null;
                }
                const { access, obj } = resolved;
                const state = access.readable ? await this.currentState(item.id) : null;
                const view: ViewItem = {
                    key: itemKey(share.id, item.id),
                    name: displayName(obj.common.name, this.language, item.id),
                    type: access.type,
                    role: obj.common.role,
                    unit: obj.common.unit,
                    value: state ? state.val : null,
                    ts: state ? state.ts : null,
                    writable: access.writable,
                    pinRequired: access.pinRequired,
                };
                if (access.min !== undefined) {
                    view.min = access.min;
                }
                if (access.max !== undefined) {
                    view.max = access.max;
                }
                if (access.allowed) {
                    const texts = obj.common.states as Record<string, unknown>;
                    view.states = access.allowed.map(value => ({
                        value,
                        label: typeof texts[value] === 'string' ? texts[value] : value,
                    }));
                }
                return view;
            }),
        );
        return items.filter((i): i is ViewItem => i !== null);
    }
}
