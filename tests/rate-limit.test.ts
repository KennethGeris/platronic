import { afterEach, describe, expect, it, vi } from "vitest";
import {
  allowRequest,
  createPublicReadRateLimitStore,
  createPublicWriteRateLimitStore,
  createRateLimitStore,
  DenyAllRateLimitStore,
  FallbackRateLimitStore,
  InMemoryRateLimitStore,
  PUBLIC_READ_RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  UpstashRateLimitStore,
  type RateLimitStore,
} from "@/lib/rate-limit";

const originalUrl = process.env.UPSTASH_REDIS_REST_URL;
const originalToken = process.env.UPSTASH_REDIS_REST_TOKEN;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  restoreEnv("UPSTASH_REDIS_REST_URL", originalUrl);
  restoreEnv("UPSTASH_REDIS_REST_TOKEN", originalToken);
});

describe("InMemoryRateLimitStore", () => {
  it("allows five requests then rejects until the bucket expires", () => {
    const store = new InMemoryRateLimitStore();
    const start = 10_000;

    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
      expect(store.consume("token:ip", start + i)).toBe(true);
    }
    expect(store.consume("token:ip", start + 5)).toBe(false);

    // The oldest timestamp is exactly one window old, so it falls out.
    expect(store.consume("token:ip", start + RATE_LIMIT_WINDOW_MS)).toBe(true);
  });

  it("uses a configured limit instead of the default", () => {
    const store = new InMemoryRateLimitStore(3);

    for (let i = 0; i < 3; i += 1) {
      expect(store.consume("token:ip", 3_000 + i)).toBe(true);
    }
    expect(store.consume("token:ip", 3_003)).toBe(false);
  });

  it("enforces the limit per key", () => {
    const store = new InMemoryRateLimitStore();
    const now = 1_000;

    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
      expect(store.consume("token-a:ip", now)).toBe(true);
    }
    expect(store.consume("token-a:ip", now)).toBe(false);
    expect(store.consume("token-b:ip", now)).toBe(true);
  });
});

describe("FallbackRateLimitStore", () => {
  it("uses the injected fallback when the primary store throws", async () => {
    const failing: RateLimitStore = {
      consume: () => {
        throw new Error("primary unavailable");
      },
    };
    const fallback = new InMemoryRateLimitStore();
    const store = new FallbackRateLimitStore(failing, fallback);

    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
      expect(await store.consume("token:ip", 2_000)).toBe(true);
    }
    expect(await store.consume("token:ip", 2_000)).toBe(false);
  });
});

describe("UpstashRateLimitStore", () => {
  it("posts an atomic sliding-window command using fetch", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      return new Response("1", { status: 200 });
    }) as typeof fetch;

    const store = new UpstashRateLimitStore(
      "https://redis.example.invalid",
      "test-token",
      fetchImpl,
    );

    expect(await store.consume("token:ip", 4_242)).toBe(true);
    expect(requests).toHaveLength(1);

    const { url, init } = requests[0];
    expect(url).toBe("https://redis.example.invalid");
    expect(init?.method).toBe("POST");
    expect(init?.cache).toBe("no-store");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-token",
    );

    const command = JSON.parse(String(init?.body)) as unknown[];
    expect(command[0]).toBe("EVAL");
    expect(command[2]).toBe("1");
    expect(command[3]).toBe("platoric:ratelimit:token:ip");
    expect(command[4]).toBe("4242");
  });

  it("reads a denied response as false", async () => {
    const fetchImpl = (async () =>
      new Response("0", { status: 200 })) as typeof fetch;
    const store = new UpstashRateLimitStore(
      "https://redis.example.invalid",
      "test-token",
      fetchImpl,
    );

    expect(await store.consume("token:ip", 1)).toBe(false);
  });

  it("uses scoped keys and the public read limit", async () => {
    let body: string | undefined;
    const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body);
      return new Response("1", { status: 200 });
    }) as typeof fetch;
    const store = new UpstashRateLimitStore(
      "https://redis.example.invalid",
      "test-token",
      fetchImpl,
      PUBLIC_READ_RATE_LIMIT_MAX_REQUESTS,
      "platoric:ratelimit:public-read:",
    );

    expect(await store.consume("token:ip", 5_000)).toBe(true);
    const command = JSON.parse(body ?? "[]") as unknown[];
    expect(command[3]).toBe("platoric:ratelimit:public-read:token:ip");
    expect(command[6]).toBe(String(PUBLIC_READ_RATE_LIMIT_MAX_REQUESTS));
  });
});

describe("allowRequest", () => {
  it("uses an injected store and the current clock", async () => {
    const consume = vi.fn(() => false);
    vi.spyOn(Date, "now").mockReturnValue(7_777);

    expect(await allowRequest("token:ip", { consume })).toBe(false);
    expect(consume).toHaveBeenCalledWith("token:ip", 7_777);
  });

  it("selects the in-memory fallback unless both Upstash keys are set", () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    expect(createRateLimitStore()).toBeInstanceOf(InMemoryRateLimitStore);

    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.invalid";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
    expect(createRateLimitStore()).toBeInstanceOf(FallbackRateLimitStore);

    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    expect(createRateLimitStore()).toBeInstanceOf(InMemoryRateLimitStore);
  });

  it("keeps live-read quota separate from write quota", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;

    const writes = createRateLimitStore();
    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
      expect(await writes.consume("shared:ip", 9_000)).toBe(true);
    }
    expect(await writes.consume("shared:ip", 9_000)).toBe(false);

    const reads = createPublicReadRateLimitStore();
    for (let i = 0; i < PUBLIC_READ_RATE_LIMIT_MAX_REQUESTS; i += 1) {
      expect(await reads.consume("shared:ip", 9_000)).toBe(true);
    }
    expect(await reads.consume("shared:ip", 9_000)).toBe(false);
  });

  it("fails closed for production writes without a shared store", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    vi.stubEnv("NODE_ENV", "production");
    expect(createPublicWriteRateLimitStore()).toBeInstanceOf(
      DenyAllRateLimitStore,
    );
    expect(await allowRequest("write:ip", createPublicWriteRateLimitStore())).toBe(
      false,
    );

    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.invalid";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
    expect(createPublicWriteRateLimitStore()).toBeInstanceOf(
      FallbackRateLimitStore,
    );
  });
});
