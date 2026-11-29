import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    outbox: { count: vi.fn(), clear: vi.fn() },
    menuSnapshots: { clear: vi.fn() },
    floorSnapshots: { clear: vi.fn() },
  },
  publishQueueEntries: vi.fn(),
  setQueueState: vi.fn(),
}));

vi.mock("@/lib/offline/db", () => ({ getOfflineDb: () => mocks.db }));
vi.mock("@/lib/offline/queue-events", () => ({
  publishQueueEntries: mocks.publishQueueEntries,
  setQueueState: mocks.setQueueState,
}));
vi.mock("@/lib/orders/actions", () => ({ fetchMenuSnapshotAction: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery: vi.fn() }));

import { clearOfflineData } from "@/lib/offline/menu-cache";

describe("clearOfflineData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("preserves queued writes so they cannot be replayed by another user", async () => {
    mocks.db.outbox.count.mockResolvedValue(2);

    await expect(clearOfflineData()).resolves.toBe(2);

    expect(mocks.db.outbox.clear).not.toHaveBeenCalled();
    expect(mocks.db.menuSnapshots.clear).not.toHaveBeenCalled();
    expect(mocks.db.floorSnapshots.clear).not.toHaveBeenCalled();
    expect(mocks.publishQueueEntries).not.toHaveBeenCalled();
  });

  it("clears per-user snapshots when the queue is empty", async () => {
    mocks.db.outbox.count.mockResolvedValue(0);

    await expect(clearOfflineData()).resolves.toBe(0);

    expect(mocks.db.outbox.clear).not.toHaveBeenCalled();
    expect(mocks.db.menuSnapshots.clear).toHaveBeenCalledTimes(1);
    expect(mocks.db.floorSnapshots.clear).toHaveBeenCalledTimes(1);
    expect(mocks.publishQueueEntries).toHaveBeenCalledWith([]);
    expect(mocks.setQueueState).toHaveBeenCalledWith({
      lastError: null,
      syncing: false,
    });
  });
});
