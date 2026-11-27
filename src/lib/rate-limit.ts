import { randomUUID } from "node:crypto";

/** Sliding-window limits used by the public QR order route. */
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_REQUESTS = 5;
const MAX_KEYS = 1_000;
const UPSTASH_KEY_PREFIX = "platoric:ratelimit:";

/**
 * A store only needs to answer "may this key consume one slot now?". `now` is
 * supplied by the caller so the sliding window can be tested deterministically
 * and both implementations share the same clock semantics.
 */
export interface RateLimitStore {
  consume(key: string, now: number): boolean | Promise<boolean>;
}

/**
 * Original per-instance bucket. Kept as the no-config fallback and as the
 * best-effort fallback when a shared store is temporarily unavailable.
 */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, number[]>();

  consume(key: string, now: number): boolean {
    const recent = (this.buckets.get(key) ?? []).filter(
      (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS,
    );

    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
      this.buckets.set(key, recent);
      return false;
    }

    recent.push(now);
    this.buckets.set(key, recent);

    if (this.buckets.size > MAX_KEYS) {
      for (const [bucketKey, timestamps] of this.buckets) {
        if (
          timestamps.every(
            (timestamp) => now - timestamp >= RATE_LIMIT_WINDOW_MS,
          )
        ) {
          this.buckets.delete(bucketKey);
        }
      }
    }

    return true;
  }

  /** Exposed for tests that verify expired buckets are pruned. */
  get size(): number {
    return this.buckets.size;
  }
}

// Upstash accepts a command array at the REST endpoint root. EVAL keeps trim,
// count, add and expiry atomic across concurrently running app instances.
const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
if redis.call('ZCARD', key) >= limit then
  redis.call('PEXPIRE', key, window)
  return 0
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return 1
`;

/** Shared store backed by Upstash Redis REST. Uses fetch; no SDK dependency. */
export class UpstashRateLimitStore implements RateLimitStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async consume(key: string, now: number): Promise<boolean> {
    const response = await this.fetchImpl(this.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        SLIDING_WINDOW_SCRIPT,
        "1",
        `${UPSTASH_KEY_PREFIX}${key}`,
        String(now),
        String(RATE_LIMIT_WINDOW_MS),
        String(RATE_LIMIT_MAX_REQUESTS),
        randomUUID(),
      ]),
      cache: "no-store",
    });

    // Never include the URL, token, or response body in an error message.
    if (!response.ok) {
      throw new Error(
        `Upstash rate limit request failed with status ${response.status}`,
      );
    }

    const result: unknown = await response.json();
    if (result === 1 || result === "1") {
      return true;
    }
    if (result === 0 || result === "0") {
      return false;
    }
    throw new Error("Unexpected Upstash rate limit response");
  }
}

/** Prefer the shared store; degrade to the in-memory bucket if it fails. */
export class FallbackRateLimitStore implements RateLimitStore {
  constructor(
    private readonly primary: RateLimitStore,
    private readonly fallback: RateLimitStore,
  ) {}

  async consume(key: string, now: number): Promise<boolean> {
    try {
      return await this.primary.consume(key, now);
    } catch {
      return await this.fallback.consume(key, now);
    }
  }
}

// One fallback bucket per server instance, matching the previous behaviour.
const inMemoryFallbackStore = new InMemoryRateLimitStore();

/** Resolve the store at call time so environment changes are respected. */
export function createRateLimitStore(): RateLimitStore {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    return new FallbackRateLimitStore(
      new UpstashRateLimitStore(url, token),
      inMemoryFallbackStore,
    );
  }

  return inMemoryFallbackStore;
}

/** Check and consume one request slot; injectable for tests. */
export async function allowRequest(
  key: string,
  store: RateLimitStore = createRateLimitStore(),
): Promise<boolean> {
  return await store.consume(key, Date.now());
}
