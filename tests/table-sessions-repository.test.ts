import { beforeEach, describe, expect, it, vi } from "vitest";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const TARGET_TABLE_ID = "33333333-3333-4333-8333-333333333333";
const TARGET_SESSION_ID = "44444444-4444-4444-8444-444444444444";

const { rpc } = vi.hoisted(() => ({
  rpc: vi.fn(async () => ({
    data: { ok: true, id: "11111111-1111-4111-8111-111111111111" },
    error: null,
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ rpc })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({})),
}));

import {
  closeTableSession,
  mergeTableSession,
  openTableSession,
  transferTableSession,
} from "@/lib/table-sessions/repository";

describe("table session RPC repository", () => {
  beforeEach(() => {
    rpc.mockClear();
    rpc.mockResolvedValue({
      data: { ok: true, id: SESSION_ID },
      error: null,
    });
  });

  const cases = [
    {
      label: "open",
      run: () =>
        openTableSession({
          sessionId: SESSION_ID,
          tableId: TABLE_ID,
          partySize: 2,
          clientCreatedAt: "2026-01-01T00:00:00.000Z",
        }),
      name: "open_table_session",
      args: {
        p_session_id: SESSION_ID,
        p_table_id: TABLE_ID,
        p_party_size: 2,
        p_customer_id: null,
        p_reservation_id: null,
      },
    },
    {
      label: "close",
      run: () =>
        closeTableSession({
          sessionId: SESSION_ID,
          clientCreatedAt: "2026-01-01T00:00:00.000Z",
        }),
      name: "close_table_session",
      args: { p_session_id: SESSION_ID },
    },
    {
      label: "transfer",
      run: () =>
        transferTableSession({
          sessionId: SESSION_ID,
          toTableId: TARGET_TABLE_ID,
        }),
      name: "transfer_table_session",
      args: {
        p_session_id: SESSION_ID,
        p_to_table_id: TARGET_TABLE_ID,
      },
    },
    {
      label: "merge",
      run: () =>
        mergeTableSession({
          sessionId: SESSION_ID,
          targetSessionId: TARGET_SESSION_ID,
        }),
      name: "merge_table_session",
      args: {
        p_session_id: SESSION_ID,
        p_target_session_id: TARGET_SESSION_ID,
      },
    },
  ];

  it.each(cases)("awaits the async server client for $label", async (testCase) => {
    const result = await testCase.run();

    expect(rpc).toHaveBeenCalledWith(testCase.name, testCase.args);
    expect(result.ok).toBe(true);
    expect(result.sessionId).toBe(SESSION_ID);
  });
});
