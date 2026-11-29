import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const DATE = "2026-11-28";

type QueryResult = { data?: unknown; error?: unknown };

function createAdminMock(resultsByTable: Record<string, QueryResult>) {
  const client = {
    from(table: string) {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "lte", "gte"]) {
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
  clientRef: { current: null as ReturnType<typeof createAdminMock> | null },
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => clientRef.current?.client,
}));

import { loadPublicSchedule } from "@/lib/hours/public-schedule";

function baseline(): Record<string, QueryResult> {
  return {
    restaurant_opening_hours: { data: [], error: null },
    restaurant_closures: { data: [], error: null },
  };
}

describe("loadPublicSchedule", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it.each(["restaurant_opening_hours", "restaurant_closures"])(
    "marks hours unavailable when %s fails",
    async (table) => {
      const results = baseline();
      results[table] = { data: null, error: { message: `${table} failed` } };
      clientRef.current = createAdminMock(results);

      const schedule = await loadPublicSchedule(TENANT_ID, DATE);

      expect(schedule.today.unavailable).toBe(true);
      expect(schedule.today.closed).toBe(false);
      expect(schedule.weeklyHours).toEqual([]);
    },
  );

  it("keeps the legacy week when no hours were saved yet", async () => {
    clientRef.current = createAdminMock(baseline());

    const schedule = await loadPublicSchedule(TENANT_ID, DATE);

    expect(schedule.today.unavailable).toBeUndefined();
    expect(schedule.weeklyHours).toHaveLength(7);
    expect(schedule.today.windows).toEqual([
      { open: "10:00", close: "22:00" },
    ]);
  });

  it("uses stored hours and closures when the queries succeed", async () => {
    const results = baseline();
    results.restaurant_opening_hours = {
      data: [
        {
          restaurant_id: TENANT_ID,
          weekday: 6,
          open_time: "09:00:00",
          close_time: "17:00:00",
          is_closed: false,
        },
      ],
      error: null,
    };
    results.restaurant_closures = {
      data: [
        {
          id: "closure-1",
          restaurant_id: TENANT_ID,
          starts_on: DATE,
          ends_on: DATE,
          reason: "Private event",
          created_at: DATE,
          updated_at: DATE,
        },
      ],
      error: null,
    };
    clientRef.current = createAdminMock(results);

    const schedule = await loadPublicSchedule(TENANT_ID, DATE);

    expect(schedule.today.closed).toBe(true);
    expect(schedule.today.reason).toBe("Private event");
    expect(schedule.today.unavailable).toBeUndefined();
  });
});
