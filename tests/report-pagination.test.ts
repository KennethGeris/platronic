import { describe, expect, it, vi } from "vitest";
import {
  chunkIds,
  fetchAllPages,
  type PagedResult,
} from "@/lib/reports/pagination";

describe("fetchAllPages", () => {
  it("walks every page until a short page ends the result", async () => {
    const pages: number[][] = [
      [1, 2, 3],
      [4, 5, 6],
      [7],
    ];
    const loadPage = vi.fn(
      async (from: number): Promise<PagedResult<number>> => {
        const index = from / 3;
        return { data: pages[index] ?? [], error: null };
      },
    );

    await expect(fetchAllPages(loadPage, 3)).resolves.toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(loadPage.mock.calls).toEqual([
      [0, 2],
      [3, 5],
      [6, 8],
    ]);
  });

  it("treats a null data page as empty", async () => {
    const loadPage = vi.fn(
      async (): Promise<PagedResult<string>> => ({ data: null, error: null }),
    );

    await expect(fetchAllPages(loadPage, 2)).resolves.toEqual([]);
    expect(loadPage).toHaveBeenCalledTimes(1);
  });

  it("throws when a page reports an error", async () => {
    const loadPage = vi.fn(async (): Promise<PagedResult<string>> => ({
      data: null,
      error: { message: "permission denied" },
    }));

    await expect(fetchAllPages(loadPage, 2)).rejects.toThrow(
      "permission denied",
    );
  });

  it("rejects invalid page sizes", async () => {
    const loadPage = vi.fn(async (): Promise<PagedResult<string>> => ({
      data: [],
      error: null,
    }));

    await expect(fetchAllPages(loadPage, 0)).rejects.toThrow(RangeError);
    expect(loadPage).not.toHaveBeenCalled();
  });
});

describe("chunkIds", () => {
  it("splits IDs into ordered batches", () => {
    expect(chunkIds(["a", "b", "c", "d", "e"], 2)).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e"],
    ]);
  });

  it("returns no batches for an empty list", () => {
    expect(chunkIds([], 2)).toEqual([]);
  });

  it("rejects invalid batch sizes", () => {
    expect(() => chunkIds(["a"], 0)).toThrow(RangeError);
  });
});
