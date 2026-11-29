import { describe, expect, it } from "vitest";
import {
  BILL_SPLIT_MODES,
  billBalanceCents,
  billIsSettled,
  billSplitSchema,
  calculateEvenSplits,
  calculateGuestSplits,
  calculateItemSplits,
  clampSplitIndex,
  parseSplitCount,
} from "@/lib/bills/split";

describe("BILL_SPLIT_MODES", () => {
  it("exposes the three supported checkout modes", () => {
    expect(BILL_SPLIT_MODES).toEqual(["even", "byItem", "byGuest"]);
  });
});

describe("split form helpers", () => {
  it("parses only whole in-range split counts", () => {
    expect(parseSplitCount("15")).toBe(15);
    expect(parseSplitCount("1")).toBe(1);
    expect(parseSplitCount("")).toBe(1);
    expect(parseSplitCount("0")).toBe(1);
    expect(parseSplitCount("51")).toBe(1);
    expect(parseSplitCount("1.5")).toBe(1);
  });

  it("keeps assignments in range when the count shrinks", () => {
    expect(clampSplitIndex(4, 3)).toBe(2);
    expect(clampSplitIndex(1, 3)).toBe(1);
    expect(clampSplitIndex(-1, 3)).toBe(0);
  });
});

describe("calculateEvenSplits", () => {
  it("divides cents evenly and gives the remainder to the last split", () => {
    expect(calculateEvenSplits(10_000, 4)).toEqual([2500, 2500, 2500, 2500]);
    expect(calculateEvenSplits(10_000, 3)).toEqual([3333, 3333, 3334]);
    expect(calculateEvenSplits(100, 7)).toEqual([14, 14, 14, 14, 14, 14, 16]);
    expect(calculateEvenSplits(2, 3)).toEqual([0, 0, 2]);
  });

  it("handles zero total and a single split", () => {
    expect(calculateEvenSplits(0, 3)).toEqual([0, 0, 0]);
    expect(calculateEvenSplits(1234, 1)).toEqual([1234]);
  });

  it("rejects invalid counts and negative or fractional totals", () => {
    for (const count of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 51]) {
      expect(() => calculateEvenSplits(100, count)).toThrow(RangeError);
    }
    for (const total of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => calculateEvenSplits(total, 2)).toThrow(RangeError);
    }
  });
});

describe("calculateItemSplits", () => {
  it("assigns a whole line total when no quantity is supplied", () => {
    const items = [
      { id: "item-1", quantity: 2, lineTotalCents: 2000 },
      { id: "item-2", quantity: 1, lineTotalCents: 500 },
    ];
    expect(
      calculateItemSplits(
        items,
        [
          { orderItemId: "item-2", splitIndex: 0 },
          { orderItemId: "item-1", splitIndex: 1 },
        ],
        3,
      ),
    ).toEqual([500, 2000, 0]);
  });

  it("splits a line proportionally with the remainder on the last assignment", () => {
    const items = [{ id: "item-1", quantity: 3, lineTotalCents: 1000 }];
    expect(
      calculateItemSplits(
        items,
        [
          { orderItemId: "item-1", splitIndex: 0, quantity: 1 },
          { orderItemId: "item-1", splitIndex: 1, quantity: 2 },
        ],
        2,
      ),
    ).toEqual([333, 667]);

    expect(
      calculateItemSplits(
        [{ id: "item-1", quantity: 3, lineTotalCents: 100 }],
        [
          { orderItemId: "item-1", splitIndex: 1, quantity: 1 },
          { orderItemId: "item-1", splitIndex: 0, quantity: 1 },
          { orderItemId: "item-1", splitIndex: 2, quantity: 1 },
        ],
        3,
      ),
    ).toEqual([33, 33, 34]);
  });

  it("adds multiple items and multiple assignments into the same split", () => {
    const items = [
      { id: "item-1", quantity: 2, lineTotalCents: 900 },
      { id: "item-2", quantity: 2, lineTotalCents: 301 },
    ];
    const splits = calculateItemSplits(
      items,
      [
        { orderItemId: "item-1", splitIndex: 0, quantity: 1 },
        { orderItemId: "item-1", splitIndex: 1, quantity: 1 },
        { orderItemId: "item-2", splitIndex: 0 },
      ],
      2,
    );
    expect(splits).toEqual([450 + 301, 450]);
    expect(splits.reduce((sum, cents) => sum + cents, 0)).toBe(1201);
  });

  it("returns zeroed splits when there are no bill items", () => {
    expect(calculateItemSplits([], [], 3)).toEqual([0, 0, 0]);
  });

  it("rejects unknown items, unassigned items, and out-of-range split indexes", () => {
    const items = [
      { id: "item-1", quantity: 1, lineTotalCents: 100 },
      { id: "item-2", quantity: 1, lineTotalCents: 200 },
    ];
    expect(() =>
      calculateItemSplits(
        items,
        [{ orderItemId: "missing", splitIndex: 0 }],
        2,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        items,
        [
          { orderItemId: "item-1", splitIndex: 0 },
          { orderItemId: "item-2", splitIndex: 2 },
        ],
        2,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(items, [{ orderItemId: "item-1", splitIndex: -1 }], 2),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        items,
        [{ orderItemId: "item-1", splitIndex: 0 }],
        2,
      ),
    ).toThrow(RangeError);
  });

  it("rejects invalid quantities, duplicate whole-line assignments, and mixed styles", () => {
    const items = [{ id: "item-1", quantity: 3, lineTotalCents: 900 }];
    expect(() =>
      calculateItemSplits(
        items,
        [{ orderItemId: "item-1", splitIndex: 0, quantity: 0 }],
        2,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        items,
        [{ orderItemId: "item-1", splitIndex: 0, quantity: 4 }],
        2,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        items,
        [{ orderItemId: "item-1", splitIndex: 0, quantity: 1.5 }],
        2,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        [{ id: "item-1", quantity: 1, lineTotalCents: 900 }],
        [
          { orderItemId: "item-1", splitIndex: 0, quantity: 1 },
          { orderItemId: "item-1", splitIndex: 1, quantity: 1 },
        ],
        2,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        items,
        [
          { orderItemId: "item-1", splitIndex: 0 },
          { orderItemId: "item-1", splitIndex: 1 },
        ],
        2,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        items,
        [
          { orderItemId: "item-1", splitIndex: 0 },
          { orderItemId: "item-1", splitIndex: 1, quantity: 1 },
        ],
        2,
      ),
    ).toThrow(RangeError);
  });

  it("rejects invalid item amounts and split counts", () => {
    expect(() =>
      calculateItemSplits(
        [{ id: "item-1", quantity: 1, lineTotalCents: -100 }],
        [{ orderItemId: "item-1", splitIndex: 0 }],
        1,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateItemSplits(
        [{ id: "item-1", quantity: 1, lineTotalCents: 100 }],
        [{ orderItemId: "item-1", splitIndex: 0 }],
        0,
      ),
    ).toThrow(RangeError);
  });
});

describe("calculateGuestSplits", () => {
  it("matches by-item splitting for guest-numbered splits", () => {
    const items = [
      { id: "item-1", quantity: 2, lineTotalCents: 1000 },
      { id: "item-2", quantity: 1, lineTotalCents: 250 },
    ];
    const assignments = [
      { orderItemId: "item-1", splitIndex: 0, quantity: 1 },
      { orderItemId: "item-1", splitIndex: 1, quantity: 1 },
      { orderItemId: "item-2", splitIndex: 1 },
    ];
    expect(calculateGuestSplits(items, assignments, 3)).toEqual(
      calculateItemSplits(items, assignments, 3),
    );
    expect(calculateGuestSplits(items, assignments, 3)).toEqual([500, 750, 0]);
  });
});

describe("billBalanceCents", () => {
  it("subtracts payments and clamps at zero", () => {
    expect(billBalanceCents(1000, 300)).toBe(700);
    expect(billBalanceCents(1000, 1000)).toBe(0);
    expect(billBalanceCents(1000, 1200)).toBe(0);
  });
});

describe("billIsSettled", () => {
  it("hides checkout controls only when nothing is owing", () => {
    expect(billIsSettled(billBalanceCents(1000, 400))).toBe(false);
    expect(billIsSettled(billBalanceCents(1000, 1000))).toBe(true);
    expect(billIsSettled(billBalanceCents(0, 0))).toBe(true);
  });
});

describe("billSplitSchema", () => {
  it("accepts each split mode with an optional assignment list", () => {
    for (const mode of BILL_SPLIT_MODES) {
      const parsed = billSplitSchema.parse({ mode, splitCount: 3 });
      expect(parsed.mode).toBe(mode);
      expect(parsed.assignments).toBeUndefined();
    }
    const parsed = billSplitSchema.parse({
      mode: "byGuest",
      splitCount: 2,
      assignments: [{ orderItemId: "item-1", splitIndex: 1, quantity: 2 }],
    });
    expect(parsed.assignments?.[0]).toEqual({
      orderItemId: "item-1",
      splitIndex: 1,
      quantity: 2,
    });
  });

  it("rejects invalid modes, split counts, and assignments", () => {
    expect(
      billSplitSchema.safeParse({ mode: "thirds", splitCount: 2 }).success,
    ).toBe(false);
    for (const splitCount of [0, 51, 1.5, -2]) {
      expect(
        billSplitSchema.safeParse({ mode: "even", splitCount }).success,
      ).toBe(false);
    }
    expect(
      billSplitSchema.safeParse({
        mode: "byItem",
        splitCount: 2,
        assignments: [{ orderItemId: "item-1", splitIndex: 2 }],
      }).success,
    ).toBe(false);
    expect(
      billSplitSchema.safeParse({
        mode: "byItem",
        splitCount: 2,
        assignments: [{ orderItemId: "item-1", splitIndex: 0, quantity: 0 }],
      }).success,
    ).toBe(false);
  });
});
