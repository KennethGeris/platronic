import { describe, expect, it } from "vitest";
import {
  TABLE_SHAPES,
  chairPositions,
  clampPlacement,
  floorPlanSchema,
  liveTileBox,
  snapToGrid,
  type FloorTablePlacement,
} from "@/lib/floor-plans/geometry";

const basePlacement: FloorTablePlacement = {
  id: "table-1",
  label: "T1",
  seats: 4,
  x: 123,
  y: 137,
  width: 100,
  height: 60,
  shape: "round",
  rotation: 22,
  isActive: true,
};

describe("TABLE_SHAPES", () => {
  it("supports round and rectangle tables", () => {
    expect(TABLE_SHAPES).toEqual(["round", "rectangle"]);
  });
});

describe("snapToGrid", () => {
  it("rounds to the nearest grid line", () => {
    expect(snapToGrid(13, 10)).toBe(10);
    expect(snapToGrid(16, 10)).toBe(20);
    expect(snapToGrid(15, 10)).toBe(20);
    expect(snapToGrid(-13, 10)).toBe(-10);
    expect(snapToGrid(123, 25)).toBe(125);
  });

  it("rejects non-finite values and non-positive grids", () => {
    expect(() => snapToGrid(10, 0)).toThrow(RangeError);
    expect(() => snapToGrid(10, -10)).toThrow(RangeError);
    expect(() => snapToGrid(Number.NaN, 10)).toThrow(RangeError);
  });
});

describe("clampPlacement", () => {
  it("snaps coordinates and rotation while preserving identity fields", () => {
    const clamped = clampPlacement(basePlacement, 800, 600, 10);
    expect(clamped).toEqual({
      ...basePlacement,
      x: 120,
      y: 140,
      rotation: 15,
    });
  });

  it("keeps tables inside the plan with a one-cell margin", () => {
    const clamped = clampPlacement(
      { ...basePlacement, x: 790, y: 599 },
      800,
      600,
      10,
    );
    expect(clamped.x).toBe(690);
    expect(clamped.y).toBe(530);
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(800 - 10);
    expect(clamped.y + clamped.height).toBeLessThanOrEqual(600 - 10);
  });

  it("lifts negative coordinates and shrinks oversized tables", () => {
    const clamped = clampPlacement(
      { ...basePlacement, x: -50, y: -25, width: 900, height: 700 },
      800,
      600,
      10,
    );
    expect(clamped.x).toBe(10);
    expect(clamped.y).toBe(10);
    expect(clamped.width).toBe(780);
    expect(clamped.height).toBe(580);
    expect(clamped.x + clamped.width).toBe(790);
    expect(clamped.y + clamped.height).toBe(590);
  });

  it("clamps rotation to 15-degree steps in the 0-345 range", () => {
    expect(clampPlacement({ ...basePlacement, rotation: -22 }, 800, 600, 10).rotation).toBe(0);
    expect(clampPlacement({ ...basePlacement, rotation: 350 }, 800, 600, 10).rotation).toBe(345);
    expect(clampPlacement({ ...basePlacement, rotation: 400 }, 800, 600, 10).rotation).toBe(345);
    expect(clampPlacement({ ...basePlacement, rotation: 31 }, 800, 600, 10).rotation).toBe(30);
  });

  it("rejects invalid plan dimensions, grids, and placement values", () => {
    expect(() => clampPlacement(basePlacement, 0, 600, 10)).toThrow(RangeError);
    expect(() => clampPlacement(basePlacement, 800, -1, 10)).toThrow(RangeError);
    expect(() => clampPlacement(basePlacement, 800, 600, 0)).toThrow(RangeError);
    expect(() =>
      clampPlacement({ ...basePlacement, x: Number.NaN }, 800, 600, 10),
    ).toThrow(RangeError);
    expect(() =>
      clampPlacement({ ...basePlacement, rotation: Number.POSITIVE_INFINITY }, 800, 600, 10),
    ).toThrow(RangeError);
  });
});

describe("liveTileBox", () => {
  it("enlarges the live hit target beyond the stored plan geometry", () => {
    const tile = liveTileBox(
      { x: 16.6667, y: 15, width: 100, height: 60 },
      1000,
      600,
    );

    expect(tile.left).toBeCloseTo(0, 4);
    expect(tile.top).toBeCloseTo(0, 4);
    expect(tile.width).toBeCloseTo(15, 4);
    expect(tile.height).toBeCloseTo(15, 4);
    expect(tile.width).toBeGreaterThan(10);
    expect(tile.height).toBeGreaterThan(10);
  });

  it("enforces tap-friendly minimums for tiny tables", () => {
    const tile = liveTileBox(
      { x: 500, y: 300, width: 10, height: 8 },
      1000,
      600,
    );

    expect(tile.width).toBe(14);
    expect(tile.height).toBe(11);
    expect(tile.left + tile.width).toBeLessThanOrEqual(100);
    expect(tile.top + tile.height).toBeLessThanOrEqual(100);
  });

  it("keeps enlarged tiles inside the plan near the edges", () => {
    const tile = liveTileBox(
      { x: 990, y: 590, width: 10, height: 8 },
      1000,
      600,
    );

    expect(tile.left).toBeGreaterThanOrEqual(0);
    expect(tile.top).toBeGreaterThanOrEqual(0);
    expect(tile.left + tile.width).toBeLessThanOrEqual(100);
    expect(tile.top + tile.height).toBeLessThanOrEqual(100);
  });
});

describe("chairPositions", () => {
  it("returns one deterministic point per seat around a round table", () => {
    const placement: FloorTablePlacement = {
      ...basePlacement,
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      seats: 4,
      rotation: 0,
    };
    const points = chairPositions(placement);
    expect(points).toHaveLength(4);
    expect(points).toEqual(chairPositions(placement));
    expect(points[0].x).toBeCloseTo(150, 6);
    expect(points[0].y).toBeCloseTo(100, 6);
    expect(points[1].x).toBeCloseTo(200, 6);
    expect(points[2].y).toBeCloseTo(200, 6);
  });

  it("distributes chairs on the perimeter of a rectangle", () => {
    const placement: FloorTablePlacement = {
      ...basePlacement,
      x: 200,
      y: 100,
      width: 100,
      height: 60,
      seats: 6,
      shape: "rectangle",
    };
    const points = chairPositions(placement);
    expect(points).toHaveLength(6);
    expect(new Set(points.map((point) => `${point.x}:${point.y}`)).size).toBe(6);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(placement.x);
      expect(point.x).toBeLessThanOrEqual(placement.x + placement.width);
      expect(point.y).toBeGreaterThanOrEqual(placement.y);
      expect(point.y).toBeLessThanOrEqual(placement.y + placement.height);
    }
  });

  it("returns no points for zero or negative seats and one for a single seat", () => {
    expect(chairPositions({ ...basePlacement, seats: 0 })).toEqual([]);
    expect(chairPositions({ ...basePlacement, seats: -2 })).toEqual([]);
    expect(chairPositions({ ...basePlacement, seats: 1 })).toHaveLength(1);
  });
});

describe("floorPlanSchema", () => {
  it("accepts a plan with valid dimensions and grid", () => {
    const parsed = floorPlanSchema.parse({
      name: "  Main dining room  ",
      width: 800,
      height: 600,
      gridSize: 10,
    });
    expect(parsed).toEqual({
      name: "Main dining room",
      width: 800,
      height: 600,
      gridSize: 10,
    });
  });

  it("rejects missing names and out-of-range dimensions or grids", () => {
    const valid = { name: "Main", width: 800, height: 600, gridSize: 10 };
    expect(floorPlanSchema.safeParse({ ...valid, name: "   " }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, width: 399 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, width: 5001 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, height: 299 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, height: 4001 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, gridSize: 9 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, gridSize: 101 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, gridSize: 12.5 }).success).toBe(false);
  });
});
