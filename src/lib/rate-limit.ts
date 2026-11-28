import { randomUUID } from "node:crypto";

/** Sliding-window limits used by public routes. */
export const RATE_LIMIT_WINDOW_MS = 60_000;
/** Writes stay strict because they create real orders and reservations. */
export const RATE_LIMIT_MAX_REQUESTS = 5;
/**
 * Live availability polls every 20 seconds and refreshes after each party/day
 * change, so reads need a separate, higher bucket. Otherwise a few quick
 * changes exhaust the write quota and the guest sees a false outage.
 */
export const PUBLIC_READ_RATE_LIMIT_MAX_REQUESTS = 30;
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

  constructor(private readonly maxRequests = RATE_LIMIT_MAX_REQUESTS) {}

  consume(key: string, now: number): boolean {
    const recent = (this.buckets.get(key) ?? []).filter(
      (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS,
    );

    if (recent.length >= this.maxRequests) {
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

/** Production writes deny when no shared store is configured or reachable. */
export class DenyAllRateLimitStore implements RateLimitStore {
  consume(): boolean {
    return false;
  }
}

/** Shared store backed by Upstash Redis REST. Uses fetch; no SDK dependency. */
export class UpstashRateLimitStore implements RateLimitStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly maxRequests = RATE_LIMIT_MAX_REQUESTS,
    private readonly keyPrefix = UPSTASH_KEY_PREFIX,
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
        `${this.keyPrefix}${key}`,
        String(now),
        String(RATE_LIMIT_WINDOW_MS),
        String(this.maxRequests),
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

interface RateLimitStoreOptions {
  /** Isolates buckets so live reads cannot consume write quota. */
  scope?: string;
  maxRequests?: number;
  /** Writes must never degrade to a per-instance bucket in production. */
  failClosed?: boolean;
}

// One fallback bucket per scope and limit on this server instance.
const inMemoryFallbackStores = new Map<string, InMemoryRateLimitStore>();

function getInMemoryFallbackStore(
  scope: string,
  maxRequests: number,
): InMemoryRateLimitStore {
  const cacheKey = `${scope}:${maxRequests}`;
  let store = inMemoryFallbackStores.get(cacheKey);
  if (!store) {
    store = new InMemoryRateLimitStore(maxRequests);
    inMemoryFallbackStores.set(cacheKey, store);
  }
  return store;
}

function denyInProduction(failClosed: boolean): boolean {
  return failClosed && process.env.NODE_ENV === "production";
}

/** Resolve the store at call time so environment changes are respected. */
export function createRateLimitStore({
  scope = "public",
  maxRequests = RATE_LIMIT_MAX_REQUESTS,
  failClosed = false,
}: RateLimitStoreOptions = {}): RateLimitStore {
  const fallback = denyInProduction(failClosed)
    ? new DenyAllRateLimitStore()
    : getInMemoryFallbackStore(scope, maxRequests);
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    // Keep the legacy prefix for writes; add a namespace for new scopes.
    const keyPrefix =
      scope === "public"
        ? UPSTASH_KEY_PREFIX
        : `${UPSTASH_KEY_PREFIX}${scope}:`;
    return new FallbackRateLimitStore(
      new UpstashRateLimitStore(url, token, fetch, maxRequests, keyPrefix),
      fallback,
    );
  }

  return fallback;
}

/** Higher-quota bucket for no-store guest availability polling. */
export function createPublicReadRateLimitStore(): RateLimitStore {
  return createRateLimitStore({
    scope: "public-read",
    maxRequests: PUBLIC_READ_RATE_LIMIT_MAX_REQUESTS,
  });
}

/** Shared-only bucket for order and reservation writes. */
export function createPublicWriteRateLimitStore(): RateLimitStore {
  return createRateLimitStore({ scope: "public-write", failClosed: true });
}

/** Check and consume one request slot; injectable for tests. */
export async function allowRequest(
  key: string,
  store: RateLimitStore = createRateLimitStore(),
): Promise<boolean> {
  return await store.consume(key, Date.now());
}
