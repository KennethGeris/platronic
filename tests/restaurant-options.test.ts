import { describe, expect, it } from "vitest";
import { uniqueRestaurantOptions } from "@/lib/auth/restaurant-options";

describe("uniqueRestaurantOptions", () => {
  it("keeps one option per restaurant id", () => {
    expect(
      uniqueRestaurantOptions([
        { id: "r1", name: "First", role: "owner" },
        { id: "r1", name: "First", role: "server" },
        { id: "r2", name: "Second", role: "manager" },
      ]),
    ).toEqual([
      { id: "r1", name: "First", role: "owner" },
      { id: "r2", name: "Second", role: "manager" },
    ]);
  });

  it("returns an empty list unchanged", () => {
    expect(uniqueRestaurantOptions([])).toEqual([]);
  });
});
