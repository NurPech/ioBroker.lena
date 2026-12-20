/**
 * Counts failed attempts per key (an IP, a share, a PIN) in a sliding window. After too many failures the key is
 * blocked until the oldest failure leaves the window. Everything is in memory: a restart clears it.
 */
export class RateLimiter {
    private readonly failures = new Map<string, number[]>();
    private readonly maxFailures: number;
    private readonly windowMs: number;
    private readonly maxKeys: number;

    /**
     * @param maxFailures Number of failures in the window after which the key is blocked
     * @param windowMs Length of the window in ms
     * @param maxKeys Most keys that are remembered, the oldest are forgotten first
     */
    public constructor(maxFailures: number, windowMs: number, maxKeys = 10_000) {
        this.maxFailures = maxFailures;
        this.windowMs = windowMs;
        this.maxKeys = maxKeys;
    }

    /**
     * If the key may try again
     *
     * @param key What is counted
     * @param now Current time in ms since epoch
     */
    public check(key: string, now: number): { allowed: true } | { allowed: false; retryAfterMs: number } {
        const recent = this.prune(key, now);
        if (recent.length >= this.maxFailures) {
            return { allowed: false, retryAfterMs: Math.max(1, recent[0] + this.windowMs - now) };
        }
        return { allowed: true };
    }

    /**
     * Counts a failed attempt
     *
     * @param key What is counted
     * @param now Current time in ms since epoch
     */
    public fail(key: string, now: number): void {
        const recent = this.prune(key, now);
        recent.push(now);
        this.failures.delete(key);
        this.failures.set(key, recent);
        if (this.failures.size > this.maxKeys) {
            const oldest = this.failures.keys().next();
            if (!oldest.done) {
                this.failures.delete(oldest.value);
            }
        }
    }

    /**
     * Forgets the failures of a key, after a success
     *
     * @param key What is counted
     */
    public reset(key: string): void {
        this.failures.delete(key);
    }

    private prune(key: string, now: number): number[] {
        const recent = (this.failures.get(key) ?? []).filter(t => t > now - this.windowMs);
        if (recent.length) {
            this.failures.set(key, recent);
        } else {
            this.failures.delete(key);
        }
        return recent;
    }
}
