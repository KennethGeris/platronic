import { beforeEach, describe, expect, it, vi } from "vitest";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const RESTAURANT_ID = "22222222-2222-4222-8222-222222222222";

type QueryResult = { data?: unknown; error?: unknown };

type AuthResult = {
  data: { user: unknown };
  error: unknown;
};

function signedInResult(): AuthResult {
  return {
    data: { user: { id: USER_ID, email: "owner@example.com" } },
    error: null,
  };
}

function createServerMock(
  resultsByTable: Record<string, QueryResult>,
  getUser: () => Promise<AuthResult> = async () => signedInResult(),
) {
  const client = {
    auth: {
      getUser,
    },
    from(table: string) {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "in", "order"]) {
        query[method] = () => query;
      }
      query.then = (
        resolve: (value: QueryResult) => unknown,
        reject?: (reason?: unknown) => unknown,
      ) =>
        Promise.resolve(resultsByTable[table] ?? { data: [], error: null }).then(
          resolve,
          reject,
        );
      return query;
    },
  };
  return { client };
}

const { clientRef } = vi.hoisted(() => ({
  clientRef: { current: null as ReturnType<typeof createServerMock> | null },
}));

vi.mock("react", async (importOriginal) => {
  const original = await importOriginal<typeof import("react")>();
  return { ...original, cache: (fn: unknown) => fn };
});

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => clientRef.current?.client,
}));

vi.mock("@/lib/auth/tenant-cookies", () => ({
  getActiveRestaurantCookie: async () => null,
}));

import { getCurrentUser, getActiveSession, getMemberships } from "@/lib/auth/dal";

function baseline(): Record<string, QueryResult> {
  return {
    memberships: {
      data: [
        {
          id: "membership-1",
          user_id: USER_ID,
          restaurant_id: RESTAURANT_ID,
          role: "owner",
          is_active: true,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
      error: null,
    },
    restaurants: {
      data: [
        {
          id: RESTAURANT_ID,
          name: "Test Diner",
          slug: "test-diner",
          timezone: "America/Toronto",
          is_published: true,
        },
      ],
      error: null,
    },
  };
}

describe("auth DAL tenant lookup failures", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it("returns an empty list only when no active memberships exist", async () => {
    const results = baseline();
    results.memberships = { data: [], error: null };
    clientRef.current = createServerMock(results);

    await expect(getMemberships()).resolves.toEqual([]);
  });

  it("throws when the memberships query fails", async () => {
    const results = baseline();
    results.memberships = {
      data: null,
      error: { message: "memberships failed" },
    };
    clientRef.current = createServerMock(results);

    await expect(getMemberships()).rejects.toThrow("memberships failed");
  });

  it("throws when the restaurants query fails", async () => {
    const results = baseline();
    results.restaurants = {
      data: null,
      error: { message: "restaurants failed" },
    };
    clientRef.current = createServerMock(results);

    await expect(getMemberships()).rejects.toThrow("restaurants failed");
  });

  it("does not turn a tenant lookup failure into a missing active session", async () => {
    const results = baseline();
    results.restaurants = {
      data: null,
      error: { message: "restaurants failed" },
    };
    clientRef.current = createServerMock(results);

    await expect(getActiveSession()).rejects.toThrow("restaurants failed");
  });

  it("still returns a session for a healthy tenant lookup", async () => {
    clientRef.current = createServerMock(baseline());

    const session = await getActiveSession();

    expect(session?.restaurant.id).toBe(RESTAURANT_ID);
    expect(session?.role).toBe("owner");
  });
});

function authError(name: string, status: number, message: string) {
  return Object.assign(new Error(message), {
    __isAuthError: true,
    name,
    status,
  });
}

describe("auth DAL sign-in failures", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it.each([
    authError("AuthSessionMissingError", 400, "Auth session missing!"),
    authError("AuthApiError", 401, "Invalid JWT"),
    authError("AuthApiError", 404, "User not found"),
  ])("returns null for a confirmed signed-out error", async (error) => {
    clientRef.current = createServerMock(baseline(), async () => ({
      data: { user: null },
      error,
    }));

    await expect(getCurrentUser()).resolves.toBeNull();
  });

  it.each([
    authError("AuthApiError", 500, "Auth service unavailable"),
    authError("AuthApiError", 429, "Too many requests"),
  ])("throws for an operational auth error", async (error) => {
    clientRef.current = createServerMock(baseline(), async () => ({
      data: { user: null },
      error,
    }));

    await expect(getCurrentUser()).rejects.toThrow(error.message);
  });

  it("throws when the auth request itself fails", async () => {
    clientRef.current = createServerMock(baseline(), async () => {
      throw new TypeError("network down");
    });

    await expect(getCurrentUser()).rejects.toThrow("network down");
  });
});
