import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const OPEN_SESSION_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_OPEN_SESSION_ID = "33333333-3333-4333-8333-333333333333";
const CLOSED_SESSION_ID = "44444444-4444-4444-8444-444444444444";
const TABLE_ID = "55555555-5555-4555-8555-555555555555";
const OTHER_TABLE_ID = "66666666-6666-4666-8666-666666666666";

const { requireSession, getFloorSnapshot, linkOrdersToSession, revalidatePath } =
  vi.hoisted(() => ({
    requireSession: vi.fn(async () => ({
      role: "manager",
      restaurant: { id: "11111111-1111-4111-8111-111111111111" },
    })),
    getFloorSnapshot: vi.fn(async () => ({ sessions: [] })),
    linkOrdersToSession: vi.fn(async () => 0),
    revalidatePath: vi.fn(),
  }));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/auth/dal", () => ({ requireSession }));
vi.mock("@/lib/modules/access", () => ({ canAccessModule: () => true }));
vi.mock("@/lib/auth/roles", () => ({
  canManageTableSession: () => true,
  canViewBillTotals: () => true,
}));
vi.mock("@/lib/tables/repository", () => ({ tableBelongsToTenant: vi.fn() }));
vi.mock("@/lib/reservations/repository", () => ({ getReservation: vi.fn() }));
vi.mock("@/lib/floor-plans/repository", () => ({ getFloorSnapshot }));
vi.mock("@/lib/table-sessions/repository", () => ({
  closeTableSession: vi.fn(),
  getSessionDetail: vi.fn(),
  linkOrdersToSession,
  linkOrderToSession: vi.fn(),
  mergeTableSession: vi.fn(),
  openTableSession: vi.fn(),
  transferTableSession: vi.fn(),
}));

import { reconcileOpenSessionOrdersAction } from "@/lib/table-sessions/actions";

describe("reconcileOpenSessionOrdersAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue({
      role: "manager",
      restaurant: { id: TENANT_ID },
    } as never);
    linkOrdersToSession.mockResolvedValue(1);
  });

  it("adopts sessionless orders for every open session only", async () => {
    getFloorSnapshot.mockResolvedValue({
      sessions: [
        {
          id: OPEN_SESSION_ID,
          table_id: TABLE_ID,
          status: "open",
        },
        {
          id: CLOSED_SESSION_ID,
          table_id: OTHER_TABLE_ID,
          status: "closed",
        },
        {
          id: OTHER_OPEN_SESSION_ID,
          table_id: OTHER_TABLE_ID,
          status: "open",
        },
      ],
    } as never);

    await reconcileOpenSessionOrdersAction();

    expect(getFloorSnapshot).toHaveBeenCalledWith(TENANT_ID);
    expect(linkOrdersToSession).toHaveBeenCalledTimes(2);
    expect(linkOrdersToSession).toHaveBeenCalledWith(
      TENANT_ID,
      TABLE_ID,
      OPEN_SESSION_ID,
    );
    expect(linkOrdersToSession).toHaveBeenCalledWith(
      TENANT_ID,
      OTHER_TABLE_ID,
      OTHER_OPEN_SESSION_ID,
    );
    expect(revalidatePath).toHaveBeenCalledWith("/floor");
  });

  it("does not revalidate when nothing was linked", async () => {
    getFloorSnapshot.mockResolvedValue({
      sessions: [
        { id: OPEN_SESSION_ID, table_id: TABLE_ID, status: "open" },
      ],
    } as never);
    linkOrdersToSession.mockResolvedValue(0);

    await reconcileOpenSessionOrdersAction();

    expect(linkOrdersToSession).toHaveBeenCalledTimes(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
